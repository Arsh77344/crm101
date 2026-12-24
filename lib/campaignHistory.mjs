import { CLEARED } from './postReview.mjs';

export const PHASES = [['now', 'Running now'], ['next', 'Coming up'], ['past', 'Past']];
const day = (v) => (v ? String(v).slice(0, 10) : null);

// Where a campaign sits in time. Its dates decide, because a status is only as
// current as the last person who remembered to change it.
export function phaseOf(c, today) {
  if (['Completed', 'Archived'].includes(c.status)) return 'past';
  const from = day(c.start_date), to = day(c.end_date);
  if (to && to < today) return 'past';
  if (from && from > today) return 'next';
  if (!from && ['Draft', 'Scheduled'].includes(c.status)) return 'next';
  return 'now';
}

const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const days = (n) => `${n} day${n === 1 ? '' : 's'}`;

export function timing(c, today) {
  const p = phaseOf(c, today), from = day(c.start_date), to = day(c.end_date);
  if (p === 'past') return c.status === 'Draft' ? 'Its dates passed and it was never started' : to && to <= today ? `Ended ${days(gap(to, today))} ago` : 'Finished';
  if (p === 'next') return from ? `Starts in ${days(gap(today, from))}` : 'No start date yet';
  if (c.status === 'Draft') return 'Its dates have begun but it is still a draft';
  if (!to) return 'Running with no end date';
  return to === today ? 'Last day' : `${days(gap(today, to))} left`;
}

export function progress(posts = []) {
  return { total: posts.length,
    out: posts.filter((p) => p.status === 'Published').length,
    ready: posts.filter((p) => CLEARED.includes(p.status)).length,
    waiting: posts.filter((p) => p.status === 'In review').length };
}

// What it earned against what it cost. Unknown stays unknown: a campaign with
// no tracked link and no order has not failed, it was not measured.
export function outcome(c, r = {}) {
  const spend = Number(c.spend || 0), revenue = Number(r.revenue || 0), orders = Number(r.orders || 0);
  const measured = Boolean(r.links || r.orders || r.first_orders);
  return { spend, revenue, orders, clicks: Number(r.clicks || 0), first: Number(r.first_orders || 0), measured,
    back: measured && spend > 0 ? revenue / spend : null,
    perOrder: orders > 0 && spend > 0 ? spend / orders : null };
}

export function planAgain(c, r) {
  const o = outcome(c, r);
  return [`Plan a new campaign that builds on "${c.campaign_name}".`,
    c.spine && `Its idea was: ${c.spine}`,
    o.measured && `It brought ${o.orders} orders and ${o.revenue} in revenue on ${o.spend} spent.`,
    c.learned && `What we learned: ${c.learned}`, 'Keep what worked and change what did not.'].filter(Boolean).join(' ');
}
