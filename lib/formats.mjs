// The shapes a post can take, in one place. The planner, the image maker, the
// gallery and the download all read from here, so they cannot disagree about
// what a story is.
//
// `aspect` is what the image is made at, and must be one the model accepts.
// `w` and `h` are the pixels the platform wants, which the download is cut to.
export const FORMATS = {
  feed: { label: 'Feed post', aspect: '4:5', w: 1080, h: 1350, use: 'Instagram and Facebook feed' },
  carousel: { label: 'Carousel', aspect: '4:5', w: 1080, h: 1350, use: 'Swipe post, several images' },
  story: { label: 'Story', aspect: '9:16', w: 1080, h: 1920, use: 'Stories and WhatsApp Status' },
  // The image made for a reel is its cover. The video is filmed, or made elsewhere.
  reel: { label: 'Reel', aspect: '9:16', w: 1080, h: 1920, use: 'Short video. The cover image and shot list are made here' },
  square: { label: 'Square', aspect: '1:1', w: 1080, h: 1080, use: 'Ads and WhatsApp messages' },
  banner: { label: 'Website banner', aspect: '16:9', w: 1920, h: 1080, use: 'Top of a web page' },
  wide: { label: 'Email banner', aspect: '16:9', w: 1200, h: 628, use: 'Email header and link preview' },
};
export const FORMAT_KEYS = Object.keys(FORMATS);
export const SHOTS = ['Model', 'Detail', 'Fabric', 'Mannequin'];
export const MAX_SLIDES = 6;

export const sizeOf = (key) => `${FORMATS[key].w} × ${FORMATS[key].h}`;

// The planner names a format. Plans written before it did, and posts typed in
// by hand, only say where the post goes, so that is read instead.
export function formatOf(post = {}) {
  if (FORMATS[post.format]) return post.format;
  const said = `${post.placement || ''} ${post.channel || ''}`.toLowerCase();
  if (/carousel|swipe/.test(said)) return 'carousel';
  if (/reel|short video/.test(said)) return 'reel';
  if (/stor(y|ies)|status/.test(said)) return 'story';
  if (/e-?mail|newsletter/.test(said)) return 'wide';
  if (/website|banner|landing|home ?page/.test(said)) return 'banner';
  if (/whats ?app|\bad\b|\bads\b/.test(said)) return 'square';
  return 'feed';
}

export function formatsOf(post = {}) {
  // An empty list is a choice: the owner turned every size off.
  if (Array.isArray(post.formats)) return post.formats.filter((k) => FORMATS[k]);
  return post.format === 'text' ? [] : [formatOf(post)];
}

const clean = (v) => String(v ?? '').trim();
const shotOf = (v, fallback = 'Model') => (SHOTS.includes(v) ? v : fallback);

// Every image one post needs in one format. A carousel is several; the rest are
// one each.
export function framesFor(post, key) {
  const words = { headline: clean(post.headline) || clean(post.title), line: '' };
  if (key !== 'carousel') {
    return [{ format: key, slide_no: 1, ...words,
      line: ['banner', 'wide', 'story'].includes(key) ? clean(post.cta) : '',
      shot: shotOf(post.shot), art_direction: clean(post.art_direction) }];
  }
  const slides = (Array.isArray(post.slides) ? post.slides : []).slice(0, MAX_SLIDES);
  const use = slides.length >= 2 ? slides : [
    { ...words, shot: 'Model' }, { headline: '', shot: 'Detail' }, { headline: '', line: post.cta, shot: 'Fabric' }];
  return use.map((s, i) => ({ format: key, slide_no: i + 1, headline: clean(s.headline),
    line: clean(s.line), shot: shotOf(s.shot, i ? 'Detail' : 'Model'),
    art_direction: clean(s.art_direction) || clean(post.art_direction) }));
}

export const planFor = (post) => formatsOf(post).flatMap((k) => framesFor(post, k));

// What is still to make, given what already exists.
export function missingFor(post, assets = []) {
  const have = new Set(assets.map((a) => `${a.format}-${a.slide_no || 1}`));
  return planFor(post).filter((f) => !have.has(`${f.format}-${f.slide_no}`));
}

export function countImages(posts = []) {
  const frames = posts.filter((p) => p.product_id).flatMap(planFor);
  return { images: frames.length, shapes: new Set(frames.map((f) => f.format)).size };
}

// The largest centred piece of a picture with the shape asked for. The model
// lands close to a ratio, not on it, and an email banner is wider than any ratio
// it offers.
export function cropBox(sw, sh, w, h) {
  const scale = Math.min(sw / w, sh / h);
  const cw = w * scale, ch = h * scale;
  return { x: (sw - cw) / 2, y: (sh - ch) / 2, w: cw, h: ch };
}

export function fileName(post, asset) {
  const f = FORMATS[asset.format] || FORMATS.feed;
  const base = clean(post?.title || 'post').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'post';
  const slide = asset.format === 'carousel' ? `-${asset.slide_no || 1}` : '';
  return `${base}-${asset.format || 'feed'}${slide}-${f.w}x${f.h}.jpg`;
}
