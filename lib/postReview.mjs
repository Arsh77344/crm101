import { FORMATS, missingFor } from './formats.mjs';

export const REVIEW_STATUS = ['In review', 'Changes asked', 'Approved', 'Scheduled', 'Published'];
export const CLEARED = ['Approved', 'Scheduled', 'Published'];
const said = (v) => String(v ?? '').trim();

// A piece a customer can actually buy today.
export function sellable(p) {
  return Boolean(p) && p.status === 'Published' && !['Unavailable', 'Reserved'].includes(p.availability);
}

// What stands between a post and going out, in words somebody can act on.
export function postGaps(post, assets = [], product = post.products) {
  const gaps = [];
  if (!said(post.body)) gaps.push('Write the caption.');
  if (!said(post.cta)) gaps.push('Say what the reader should do next.');
  if (!post.scheduled_for) gaps.push('Choose a date.');
  if (post.product_id && !sellable(product)) {
    gaps.push(product?.status === 'Published'
      ? `This piece is marked ${String(product.availability).toLowerCase()}. Choose one that can be bought.`
      : 'This piece is not published yet, so a buyer could not get it.');
  }
  const wants = (Array.isArray(post.formats) ? post.formats : ['any']).length > 0;
  if (wants && !post.product_id) gaps.push('Choose the piece this post shows, or turn its image sizes off.');
  if (post.product_id) {
    const left = missingFor(post, assets).length;
    if (left) gaps.push(`${left} image${left === 1 ? ' is' : 's are'} still to be made.`);
  }
  if ((post.formats || []).includes('reel')) {
    if (!post.script?.scenes?.length) gaps.push('The reel has no shot list.');
    if (!said(post.video_url)) gaps.push('Add the link to the finished video.');
  }
  const wrong = assets.filter((a) => a.check_result?.match === false).length;
  if (wrong) gaps.push(`${wrong} image${wrong === 1 ? ' does' : 's do'} not match the real piece. Delete and make again.`);
  return gaps;
}

const word = (v) => said(v).toLowerCase();
// Places a plan may name that never carry a post of their own.
const OFFLINE = /showroom|in-person|parcel|insert|offline|dm\b/;
const FAMILY = [['instagram', /instagram|reel|stor/], ['facebook', /facebook/], ['whatsapp', /whats/],
  ['email', /mail|newsletter/], ['website', /web|site|landing/], ['ads', /\bads?\b/]];
export const familyOf = (v) => FAMILY.find(([, re]) => re.test(word(v)))?.[0] || word(v);

// One campaign, one message, every place. Counted from the plan itself instead
// of taken from the agent's own marking of its work.
export function campaignGaps(draft, products = []) {
  if (!draft) return { stop: [], fix: [] };
  const byId = Object.fromEntries(products.map((p) => [p.product_id, p]));
  const posts = draft.posts || [];
  const stop = [], fix = [];
  const gone = [...new Set(posts.filter((p) => p.product_id && !sellable(byId[p.product_id])).map((p) => p.title))];
  if (gone.length) stop.push(`These posts show a piece that is not on sale: ${gone.join(', ')}.`);
  if (posts.length && !posts.some((p) => p.product_id)) fix.push('No post shows a piece you are selling, so no images can be made.');

  const shown = new Set(posts.map((p) => p.product_id).filter(Boolean));
  const left = (draft.pieces || []).filter((x) => x.product_id && !shown.has(x.product_id))
    .map((x) => byId[x.product_id]?.public_product_name).filter(Boolean);
  if (left.length) fix.push(`Chosen to sell but not in any post: ${left.join(', ')}.`);

  const covered = new Set(posts.map((p) => familyOf(p.channel)));
  const bare = [...new Set((draft.channel_plan || []).map((c) => c.channel)
    .filter((c) => c && !OFFLINE.test(word(c)) && !covered.has(familyOf(c))))]
    .filter((c) => !(familyOf(c) === 'ads' && draft.ad_plan?.ad_sets?.length));
  if (bare.length) fix.push(`In the plan but given no post: ${bare.join(', ')}.`);

  if (!said(draft.key_line)) fix.push('There is no key line to repeat across every platform.');
  const mute = posts.filter((p) => !said(p.body) || !said(p.cta)).map((p) => p.title);
  if (mute.length) fix.push(`Missing a caption or a next step: ${mute.join(', ')}.`);
  const bodies = posts.map((p) => word(p.body)).filter(Boolean);
  if (new Set(bodies).size < bodies.length) fix.push('Two posts use the same caption. Each platform should say it its own way.');
  return { stop, fix };
}

// Everything an image needs to know about the campaign it belongs to.
export function campaignBrief(c = {}) {
  return { name: c.campaign_name || null, idea: c.spine || null, art_direction: c.art_direction || null,
    casting: c.casting || null, market: c.market || null,
    occasion: c.occasion_name || c.occasion?.name || null };
}
export const formatWords = (k) => FORMATS[k]?.label || k;
