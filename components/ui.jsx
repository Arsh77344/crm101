'use client';
import Link from 'next/link';
import Search from './Search';
export function money(n, currency = 'INR') {
  if (n === null || n === undefined || n === '') return '—';
  const v = Number(n);
  if (Number.isNaN(v)) return '—';
  const sym = { INR: '₹', USD: '$', GBP: '£', EUR: '€' }[currency] || '';
  return sym + v.toLocaleString('en-IN', { maximumFractionDigits: 0 });
}
export function when(d, withTime = false) {
  if (!d) return '—';
  const dt = new Date(typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d + 'T00:00:00' : d);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}
const TONE = {
  Published: 'b-green', Fulfilled: 'b-green', Won: 'b-green', Connected: 'b-green', Delivered: 'b-green',
  OptedIn: 'b-green', Allowed: 'b-green', Approved: 'b-green', Done: 'b-green',
  Customer: 'b-green', Paid: 'b-green', Settled: 'b-green', Active: 'b-green', Received: 'b-green',
  Review: 'b-amber', Processing: 'b-amber', Negotiation: 'b-amber', Scheduled: 'b-amber', Doing: 'b-amber',
  'Pending Payment': 'b-amber', 'In review': 'b-amber', 'Changes asked': 'b-red', Blocked: 'b-amber', 'Link sent': 'b-amber',
  'In transit': 'b-amber', 'Out for delivery': 'b-amber', 'On loom': 'b-amber', Finishing: 'b-amber', Exchange: 'b-amber',
  Draft: '', Idea: '', Unknown: '', 'To do': '', 'Not booked': '', Pending: '', Normal: '', Low: '',
  Lead: 'b-blue', Qualified: 'b-blue', Proposal: 'b-blue', Opportunity: 'b-blue',
  Configured: 'b-blue', Completed: 'b-blue', Booked: 'b-blue', 'Picked up': 'b-blue', Created: 'b-blue',
  Commissioned: 'b-blue', High: 'b-amber', Urgent: 'b-red',
  // A conversation, and one message in it. 'Ready to send' is amber on purpose:
  // it means written but not actually sent, and reading it as done is the one
  // misunderstanding this feature cannot afford.
  Open: '', Closed: '', 'Needs you': 'b-amber', 'Waiting on customer': 'b-blue',
  'Ready to send': 'b-amber', Sent: 'b-green', Held: 'b-red',
  // A competitor, and a thing observed about one. Amber is 'wants your
  // attention' everywhere else in this map, so a rival is amber and a brand
  // studied rather than answered is blue. None of THESE is green -- green means
  // done here, and watching a competitor is never done.
  Rival: 'b-amber', Reference: 'b-blue', Volume: '',

  // The time-on-air ladder, which is a different kind of thing and does reach
  // green. It is not a status of our work: it is a measurement of how long one
  // of their ads has been paid for. Nobody keeps an ad up for ninety days by
  // accident, so Evergreen means 'this is working for them', and that is worth
  // the strongest colour on the page. Five steps, five distinguishable tones.
  New: '', Testing: 'b-blue', Winner: 'b-accent', Gold: 'b-amber', Evergreen: 'b-green',
  Ad: 'b-amber', Press: 'b-blue', Stockist: 'b-blue',
  Launch: '', Price: '', Social: '', Other: '',
  // A batch, and a job inside one. Queued and Running are plain and blue:
  // neither is a problem, and neither is finished.
  Queued: 'b-amber', Running: 'b-blue', Paused: 'b-amber',
  Lost: 'b-red', Failed: 'b-red', Error: 'b-red', OptedOut: 'b-red', DoNotContact: 'b-red',
  Cancelled: 'b-red', RTO: 'b-red', Refunded: 'b-red', Rejected: 'b-red', Archived: '', Disconnected: '',
};
export function Badge({ children }) {
  if (children === null || children === undefined || children === '') return <span className="faint">—</span>;
  return <span className={`badge ${TONE[children] ?? ''}`}>{children}</span>;
}
export function Stat({ label, value, delta, tone, spark, href }) {
  const Tile = href ? Link : 'div';
  return (
    <Tile href={href} className={href ? 'stat stat-link' : 'card stat'}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {delta && <div className={`delta ${tone || ''}`}>{delta}</div>}
      {spark && <Spark values={spark} />}
      {href && <svg className="stat-arrow" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>}
    </Tile>
  );
}

export function Spark({ values = [] }) {
  const max = Math.max(1, ...values);
  return (
    <div className="spark" style={{ marginTop: 8 }}>
      {values.map((v, i) => (
        <i key={i} className={i === values.length - 1 ? 'hi' : ''}
           style={{ height: `${Math.max(4, (v / max) * 100)}%` }} />
      ))}
    </div>
  );
}

export function pct(now, before) {
  if (!before) return null;
  const change = Math.round(((now - before) / before) * 100);
  return { text: `${change >= 0 ? '+' : ''}${change}% vs previous`, tone: change >= 0 ? 'up' : 'down' };
}
export function Empty({ title, hint, children }) {
  return (
    <div className="empty">
      <div className="big">{title}</div>
      {hint && <div className="small">{hint}</div>}
      {children && <div style={{ marginTop: 14 }}>{children}</div>}
    </div>
  );
}
export function Page({ title, sub, actions, children }) {
  return (
    <>
      <div className="topbar">
        <div className="topbar-head">
          <h1 className="page-title">{title}</h1>
          {sub && <div className="page-sub">{sub}</div>}
        </div>
        <div className="row wrap topbar-acts">{actions}<Search /></div>
      </div>
      <div className="content">{children}</div>
    </>
  );
}
export function initials(name = '') {
  return (name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
}
export function Loading() { return <div className="loading">Loading…</div>; }
export function ErrorNote({ error }) {
  if (!error) return null;
  return <div className="note warn" style={{ marginBottom: 14 }}>{error}</div>;
}
