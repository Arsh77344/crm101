// The arithmetic behind the Facebook & Instagram page, kept apart from it so it
// can be tested. Rates are worked out from totals, never averaged from daily
// rates, which would let one tiny day count as much as a busy one.
const DAY = 864e5;
const key = (ms) => new Date(ms).toISOString().slice(0, 10);

export function windowOf(days, now = Date.now()) {
  return { from: key(now - (days - 1) * DAY), to: key(now), before: key(now - (2 * days - 1) * DAY) };
}

const ZERO = { spend: 0, impressions: 0, clicks: 0, purchases: 0, purchase_value: 0 };
export function rates(t) {
  return { ...t,
    cpc: t.clicks ? t.spend / t.clicks : null,
    ctr: t.impressions ? (t.clicks / t.impressions) * 100 : null,
    roas: t.spend && t.purchase_value ? t.purchase_value / t.spend : null,
    per_sale: t.purchases ? t.spend / t.purchases : null };
}
export function total(rows) {
  const t = { ...ZERO };
  rows.forEach((r) => Object.keys(ZERO).forEach((k) => { t[k] += Number(r[k] || 0); }));
  return rates(t);
}

export function adView(rows, accountId, days, now) {
  const w = windowOf(days, now);
  const mine = rows.filter((r) => r.account_id === accountId);
  const cur = mine.filter((r) => r.day >= w.from && r.day <= w.to);
  const old = mine.filter((r) => r.day >= w.before && r.day < w.from);
  // A comparison needs the whole earlier period, not the end of the history.
  const first = mine.reduce((a, r) => (!a || r.day < a ? r.day : a), '');
  const by = {};
  cur.forEach((r) => { (by[r.campaign_id] ||= { id: r.campaign_id, name: r.campaign_name, rows: [] }).rows.push(r); });
  return {
    now: total(cur),
    before: first && first <= w.before ? total(old) : null,
    trend: fill(cur, w, (list) => list.reduce((s, r) => s + Number(r.spend || 0), 0)),
    campaigns: Object.values(by).map((c) => ({ id: c.id, name: c.name, ...total(c.rows) })).sort((a, b) => b.spend - a.spend),
  };
}

// Days with no ads running are real zeros, so the line should fall to them.
function fill(rows, w, value) {
  const out = [];
  for (let d = Date.parse(w.from); d <= Date.parse(w.to); d += DAY) {
    out.push({ label: key(d).slice(5), value: value(rows.filter((r) => r.day === key(d))) });
  }
  return out;
}

export function igView(rows, igId, days, now) {
  const w = windowOf(days, now);
  const cur = rows.filter((r) => r.ig_id === igId && r.day >= w.from && r.day <= w.to).sort((a, b) => (a.day < b.day ? -1 : 1));
  const known = (k) => cur.filter((r) => r[k] !== null && r[k] !== undefined);
  const sum = (k) => (known(k).length ? known(k).reduce((s, r) => s + Number(r[k]), 0) : null);
  const f = known('followers');
  return {
    // Reach counts each person once a day, so days cannot be added together.
    reach: known('reach').length ? Math.round(sum('reach') / known('reach').length) : null,
    views: sum('views'), profile_views: sum('profile_views'), interactions: sum('interactions'),
    growth: f.length > 1 ? Number(f[f.length - 1].followers) - Number(f[0].followers) : null,
    since: f.length > 1 ? f[0].day : null,
    trend: known('reach').map((r) => ({ label: r.day.slice(5), value: Number(r.reach) })),
  };
}
