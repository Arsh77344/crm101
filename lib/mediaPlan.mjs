import { FORMATS, formatOf } from './formats.mjs';
import { familyOf } from './postReview.mjs';

// Which shapes belong on which platform. The studio offers only these, so a
// plan cannot ask for an email banner on WhatsApp.
const FITS = {
  instagram: ['feed', 'carousel', 'reel', 'story', 'square'],
  facebook: ['feed', 'carousel', 'reel', 'story', 'square'],
  whatsapp: ['square', 'story', 'text'], email: ['wide', 'text'], website: ['banner', 'text'],
  ads: ['square', 'feed', 'wide', 'story'],
};
export const PLATFORMS = ['Instagram', 'Facebook', 'WhatsApp', 'Email', 'Website', 'Google Ads', 'SMS', 'Offline'];
export const MAX_POSTS = 20;
export const fitsFor = (channel) => FITS[familyOf(channel)] || ['text'];
export const kindName = (f) => (f === 'text' ? 'Words only' : FORMATS[f]?.label || 'Feed post');
const plural = (f, n) => {
  const w = { carousel: 'carousel', story: 'story', reel: 'reel', text: 'message' }[f] || kindName(f).toLowerCase();
  return `${n} ${n === 1 ? w : w.endsWith('y') ? `${w.slice(0, -1)}ies` : `${w}s`}`;
};

// One row for each platform and format, with a count somebody can act on.
export function cleanMedia(rows) {
  const seen = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const channel = String(r?.channel || '').trim();
    const count = Math.max(0, Math.min(MAX_POSTS, Math.round(Number(r?.count) || 0)));
    if (!channel || !count) continue;
    const ok = fitsFor(channel);
    const format = ok.includes(r.format) ? r.format : ok[0];
    const key = `${channel.toLowerCase()}/${format}`;
    if (seen.has(key)) seen.get(key).count += count;
    else seen.set(key, { channel, format, count, why: String(r.why || '').trim() });
  }
  return [...seen.values()];
}

const kindOf = (post) => (post.format === 'text' || (Array.isArray(post.formats) && !post.formats.length)
  ? 'text' : formatOf(post));
export function mediaFromPosts(posts = []) {
  return cleanMedia(posts.map((p) => ({ channel: p.channel, format: kindOf(p), count: 1 })));
}
export const totalPosts = (rows) => rows.reduce((n, r) => n + r.count, 0);

export function mediaSummary(rows) {
  const n = totalPosts(rows), places = new Set(rows.map((r) => familyOf(r.channel))).size;
  return `${n} post${n === 1 ? '' : 's'} on ${places} platform${places === 1 ? '' : 's'}`;
}

// Where the posts written differ from the plan that was approved.
export function mediaGaps(rows, posts = []) {
  const count = (list, keyOf, n) => list.reduce((m, x) => {
    const k = keyOf(x); return { ...m, [k]: (m[k] || 0) + n(x) }; }, {});
  const want = count(rows, (r) => `${familyOf(r.channel)}/${r.format}`, (r) => r.count);
  const have = count(posts, (p) => `${familyOf(p.channel)}/${kindOf(p)}`, () => 1);
  const name = (k) => rows.find((r) => familyOf(r.channel) === k.split('/')[0])?.channel || k.split('/')[0];
  return [...new Set([...Object.keys(want), ...Object.keys(have)])]
    .filter((k) => (want[k] || 0) !== (have[k] || 0))
    .map((k) => `${name(k)}: the plan has ${plural(k.split('/')[1], want[k] || 0)}, ${have[k] || 0} written.`);
}

export const stageOf = (thread) => (!thread?.proposal ? 'brief'
  : thread.status === 'Approved' ? 'built' : thread.proposal.posts?.length ? 'posts' : 'plan');

export const planApproved = (rows) => 'I approve this plan. Write exactly these posts: '
  + rows.map((r) => `${r.channel}, ${plural(r.format, r.count)}`).join('; ') + '. Keep everything else as it is.';

export function scriptSeconds(script) {
  return (script?.scenes || []).reduce((n, s) => n + (Number(s.seconds) || 0), 0);
}
