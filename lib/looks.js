// Choosing a look, on the two pages that need to.
//
// The picker was a <select> of names. That is workable for six looks and
// hopeless for a hundred: a name alone does not tell you whether a look is a
// ghat at dusk or a gilded alcove, and nothing showed which ones had already
// been used, so the same look kept being picked and the rest never were.
//
// Pure on purpose. Both pages share it, and the sorting rule in particular is
// the kind of thing that is easy to get subtly wrong and impossible to see.

// A look counts as USED when it has actually produced images -- not when the
// counter says so. The two disagree in the live data: one look has
// times_used = 1 and no images at all, because the counter increments when a
// look is picked and a run can still fail. Counting the images is counting
// what happened.
export function decorate(looks, usage = {}) {
  return (looks || []).map((l) => {
    const u = usage[l.look_id] || {};
    const images = Number(u.images_made || 0);
    return {
      ...l,
      images,
      pieces: Number(u.products_used_on || 0),
      used: images > 0,
      // The products it has been used on, for the hover and for searching.
      on: (u.products || []).map((x) => x?.name).filter(Boolean),
    };
  });
}

export const SORTS = [
  ['fresh', 'Unused first'],
  ['number', 'Look number'],
  ['name', 'Name'],
  ['most', 'Most used'],
];

export function sortLooks(looks, by = 'fresh') {
  const list = [...(looks || [])];
  const no = (l) => (l.look_no == null ? Number.MAX_SAFE_INTEGER : l.look_no);
  const name = (l) => String(l.name || '').toLowerCase();
  if (by === 'number') return list.sort((a, b) => no(a) - no(b));
  if (by === 'name') return list.sort((a, b) => name(a).localeCompare(name(b)));
  if (by === 'most') return list.sort((a, b) => b.images - a.images || no(a) - no(b));
  // 'fresh': never used first, then least used, then by number. This is the
  // default because the thing you almost always want is a look this piece will
  // not share with three others.
  return list.sort((a, b) =>
    Number(a.used) - Number(b.used) || a.images - b.images || no(a) - no(b));
}

// Null and empty are the same thing to a person looking at a filter, and most
// of the gallery has no category set, so they get a name rather than vanishing.
export const NO_CATEGORY = 'Uncategorised';

// What a look can be said to suit. A fixed list rather than free text: a filter
// built on typed-in strings fills up with near misses -- "Bridal", "bridal",
// "Bridal wear" -- and then filters nothing.
export const LOOK_CATEGORIES = [
  'Saree', 'Pashmina & shawls', 'Jewellery', 'Fine jewellery & stones',
  'Bridal', 'Festive', 'Everyday', 'Editorial',
];

export function categoriesOf(looks) {
  const seen = new Map();
  for (const l of looks || []) {
    const c = (l.category || '').trim() || NO_CATEGORY;
    seen.set(c, (seen.get(c) || 0) + 1);
  }
  // Real categories first, alphabetically; the unset ones last, where they read
  // as work to do rather than as a category.
  return [...seen.entries()]
    .sort((a, b) => (a[0] === NO_CATEGORY) - (b[0] === NO_CATEGORY) || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count }));
}

export function filterLooks(looks, { text = '', category = '', use = '', used = '' } = {}) {
  const q = text.trim().toLowerCase();
  return (looks || []).filter((l) => {
    if (category) {
      const c = (l.category || '').trim() || NO_CATEGORY;
      if (c !== category) return false;
    }
    // 'Both' answers to either, which is what it means.
    if (use && l.use_for !== use && l.use_for !== 'Both') return false;
    if (used === 'unused' && l.used) return false;
    if (used === 'used' && !l.used) return false;
    if (!q) return true;
    const hay = [l.name, l.summary, l.category, l.source, String(l.look_no),
                 ...(l.tags || []), ...(l.on || [])].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });
}

// One line saying what a look has done, for under its name.
export function usageLine(l) {
  if (!l.used) return 'Never used';
  const pieces = l.pieces || 0;
  return `${l.images} image${l.images === 1 ? '' : 's'}`
       + (pieces ? ` on ${pieces} piece${pieces === 1 ? '' : 's'}` : '');
}
