'use client';
import { sb } from './db';
import { assist } from './assist';
import { FORMATS, missingFor, cropBox, fileName } from './formats.mjs';
import { campaignBrief } from './postReview.mjs';

// Creatives are made from the piece's own photographs, so a campaign image is
// still the garment the customer receives.
async function pieceFor(productId) {
  const [piece, photos] = await Promise.all([
    sb().from('products').select('public_product_name,category,fabric,colour,weave_or_motif')
      .eq('product_id', productId).maybeSingle(),
    sb().from('product_images').select('public_url,part').eq('product_id', productId)
      .eq('generated', false).order('is_primary', { ascending: false }).limit(4),
  ]);
  if (piece.error) throw piece.error;
  if (photos.error) throw photos.error;
  if (!photos.data?.length) throw new Error('that piece has no photographs to work from. Add some on Products.');
  return { piece: piece.data || {}, photos: photos.data };
}

// A look that has not been read yet has nothing to follow, and asking for it
// would fail every image in the campaign.
async function readyLook(lookId) {
  if (!lookId) return null;
  const { data, error } = await sb().from('looks').select('look_id,summary,setting').eq('look_id', lookId).maybeSingle();
  if (error) throw error;
  return data && (data.summary || data.setting) ? data.look_id : null;
}

async function makeFrame({ post, frame, source, lookId, campaign, threadId, anchor }) {
  const editorial = Boolean(lookId) && frame.shot === 'Model';
  const out = await assist({
    action: 'images', provider: 'gemini', check: true, count: 1,
    mode: editorial ? 'Editorial' : frame.shot, aspect: FORMATS[frame.format].aspect,
    look_id: lookId || null, set_id: lookId && !editorial ? 'look' : null, cutout_on_white: false,
    tweak: frame.art_direction || null,
    // The same brief goes with every image, so posts for different platforms
    // still look like one campaign.
    campaign: campaign ? campaignBrief(campaign) : null,
    // The first image of a piece leads the rest, so every size, slide and
    // platform looks like one shoot with one woman in one place.
    anchor_url: anchor || null,
    piece: source.piece,
    images: source.photos.map((x) => x.public_url),
    parts: source.photos.map((x) => x.part || 'Unlabelled'),
  });
  const im = out.images?.[0];
  if (!im) throw new Error(out.failed?.[0] || 'no image came back.');
  const { data, error } = await sb().from('campaign_assets').insert({
    post_id: post.post_id, thread_id: threadId || null, product_id: post.product_id,
    look_id: lookId || null, storage_path: im.path, public_url: im.url,
    alt_text: [source.piece.public_product_name, post.title].filter(Boolean).join(', '),
    shot_angle: im.shot_angle || null, check_result: im.check || null, chosen: true,
    format: frame.format, slide_no: frame.slide_no,
    headline: frame.headline || null, line: frame.line || null,
  }).select().single();
  if (error) throw error;
  return data;
}

// Make what these posts still need. Each finished image is saved on its own, so
// closing the tab halfway loses only the ones not yet made.
export async function makeCreatives({ posts, assets = [], campaign, onStep, onMade }) {
  const todo = posts.filter((p) => p.post_id && p.product_id)
    .map((post) => ({ post, frames: missingFor(post, assets.filter((a) => a.post_id === post.post_id)) }))
    .filter((x) => x.frames.length);
  const total = todo.reduce((n, x) => n + x.frames.length, 0);
  const trouble = [];
  const anchors = {};
  let made = 0, tried = 0;
  const say = () => onStep?.(`Making image ${Math.min(tried + 1, total)} of ${total}. Keep this tab open.`);

  const looks = {};
  for (const id of new Set(todo.map((x) => (campaign || x.post.campaigns)?.look_id).filter(Boolean))) {
    looks[id] = await readyLook(id);
    if (!looks[id]) trouble.push('The look this campaign names has not been read yet, so its images were made without it.');
  }
  for (const { post, frames } of todo) {
    let source;
    try { source = await pieceFor(post.product_id); }
    catch (e) { trouble.push(`"${post.title}": ${e.message || e}`); tried += frames.length; continue; }
    const camp = campaign || post.campaigns || null;
    const lead = `${post.campaign_id || post.post_id}/${post.product_id}`;
    let anchor = assets.find((a) => a.post_id === post.post_id)?.public_url || anchors[lead]
      || assets.find((a) => a.thread_id && a.thread_id === camp?.thread_id && a.product_id === post.product_id)?.public_url || null;
    const one = async (frame) => {
      say();
      try {
        const row = await makeFrame({ post, frame, source, lookId: looks[camp?.look_id] || null,
          campaign: camp, threadId: camp?.thread_id, anchor });
        made += 1; onMade?.(row);
        return row;
      } catch (e) {
        trouble.push(`"${post.title}", ${FORMATS[frame.format].label.toLowerCase()}`
          + `${frame.format === 'carousel' ? ` slide ${frame.slide_no}` : ''}: ${e.message || e}`);
        return null;
      } finally { tried += 1; }
    };
    const rest = [...frames];
    while (!anchor && rest.length) anchor = (await one(rest.shift()))?.public_url || null;
    anchors[lead] = anchors[lead] || anchor;
    // Three at a time: quicker than one by one, gentle enough for the key's limit.
    await Promise.all(Array.from({ length: Math.min(3, rest.length) }, async () => {
      while (rest.length) await one(rest.shift());
    }));
  }
  return { made, total, trouble };
}

function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// The words are set here rather than by the image model, which misspells, and so
// they can be changed without paying for the picture again.
function setWords(ctx, asset, w, h, brand) {
  const side = w > h;
  const pad = Math.round(w * (side ? 0.055 : 0.075));
  const width = side ? w * 0.4 : w - pad * 2;
  const big = Math.round(side ? h * 0.095 : w * 0.074);
  const small = Math.round(big * 0.46);
  const serif = (px) => `500 ${px}px Georgia, "Times New Roman", serif`;
  const sans = (px) => `400 ${px}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.font = serif(big);
  const head = asset.headline ? wrap(ctx, asset.headline, width) : [];
  ctx.font = sans(small);
  const line = asset.line ? wrap(ctx, asset.line, width) : [];
  if (!head.length && !line.length && !brand) return;
  // The house name sits in the same place, in the same letters, on every image.
  const tag = brand ? Math.round(small * 0.72) : 0;
  const tall = (tag ? tag * 2.3 : 0) + head.length * big * 1.14 + (line.length ? small * 0.7 + line.length * small * 1.35 : 0);
  const shade = side ? ctx.createLinearGradient(0, 0, w * 0.62, 0) : ctx.createLinearGradient(0, h, 0, h - tall - h * 0.3);
  shade.addColorStop(0, 'rgba(12,10,8,.72)'); shade.addColorStop(1, 'rgba(12,10,8,0)');
  ctx.fillStyle = shade; ctx.fillRect(0, 0, w, h);
  // On a story the app covers the last fifth, so the words sit above it.
  const foot = asset.format === 'story' ? h * 0.2 : pad;
  let y = side ? (h - tall) / 2 : h - foot - tall;
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'top';
  if (tag) {
    ctx.font = `600 ${tag}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${Math.round(tag * 0.22)}px`;
    ctx.fillText(brand.toUpperCase(), pad, y); y += tag * 2.3;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }
  ctx.font = serif(big);
  for (const t of head) { ctx.fillText(t, pad, y); y += big * 1.14; }
  if (line.length) y += small * 0.7;
  ctx.font = sans(small); ctx.globalAlpha = 0.92;
  for (const t of line) { ctx.fillText(t, pad, y); y += small * 1.35; }
  ctx.globalAlpha = 1;
}

// Draws a creative at `scale` of its real size. The preview and the download
// both use this, so what is downloaded is what was shown.
export async function drawCreative(canvas, asset, words, scale = 1) {
  const f = FORMATS[asset.format] || FORMATS.feed;
  const res = await fetch(asset.public_url);
  if (!res.ok) throw new Error(`The image could not be read (${res.status}).`);
  const img = await createImageBitmap(await res.blob());
  const w = Math.round(f.w * scale), h = Math.round(f.h * scale);
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const b = cropBox(img.width, img.height, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, b.x, b.y, b.w, b.h, 0, 0, w, h);
  img.close?.();
  if (words) setWords(ctx, asset, w, h, words.brand);
}

export async function downloadCreative(post, asset, words) {
  const canvas = document.createElement('canvas');
  await drawCreative(canvas, asset, words);
  const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92));
  if (!blob) throw new Error('The image could not be prepared.');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = fileName(post, asset);
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
