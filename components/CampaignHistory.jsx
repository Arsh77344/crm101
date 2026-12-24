'use client';
import { useState } from 'react';
import Link from 'next/link';
import { updateRow } from '@/lib/db';
import { PHASES, outcome, phaseOf, planAgain, progress, timing } from '@/lib/campaignHistory.mjs';
import { mediaFromPosts, cleanMedia, kindName } from '@/lib/mediaPlan.mjs';
import { localDate } from '@/lib/reliability.mjs';
import { Badge, Empty, ErrorNote, money, when } from './ui';

const s = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const WHY_EMPTY = {
  now: ['Nothing is running today', 'A campaign shows here from its start date to its end date.'],
  next: ['Nothing is coming up', 'Plan one in Campaign studio.'],
  past: ['No past campaigns yet', 'A campaign moves here once its end date has passed.'],
};

// What the owner took from a campaign. The planning agent reads this before it
// suggests the next one, so it is worth a line.
function Learned({ c, onSaved, onError }) {
  const [v, setV] = useState(c.learned || '');
  return (
    <form className="field" style={{ marginBottom: 0 }} onSubmit={async (e) => {
      e.preventDefault();
      try { await updateRow('campaigns', 'campaign_id', c.campaign_id, { learned: v.trim() || null }); onSaved(); }
      catch (x) { onError(x.message || String(x)); }
    }}>
      <label htmlFor={`learned-${c.campaign_id}`}>What did you learn?</label>
      <textarea id={`learned-${c.campaign_id}`} rows={2} value={v} onChange={(e) => setV(e.target.value)}
        placeholder="The border close-ups sold. The website banner did nothing." />
      {v.trim() !== (c.learned || '') && <div><button className="btn btn-sm">Save</button></div>}
    </form>
  );
}

function Numbers({ rows }) {
  return <dl className="camp-nums">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

function One({ c, phase, today, posts, result, onOpen, onSaved, onError }) {
  const p = progress(posts), o = outcome(c, result);
  const media = cleanMedia(c.media_plan?.length ? c.media_plan : mediaFromPosts(posts));
  const spent = c.budget ? `${money(o.spend)} of ${money(c.budget)}` : money(o.spend);
  return (
    <article className="camp" aria-label={c.campaign_name}>
      <div className="row wrap" style={{ gap: 8 }}>
        <strong>{c.campaign_name}</strong>{(phase !== 'past' || ['Completed', 'Archived'].includes(c.status)) && <Badge>{c.status}</Badge>}
        <span className="small muted">{timing(c, today)}</span>
        <span className="spacer" />
        {phase === 'past' && <Link className="btn btn-sm" href={`/studio?say=${encodeURIComponent(planAgain(c, result))}`}>
          Plan one from this</Link>}
        <button className="btn btn-sm" onClick={() => onOpen(c.campaign_id)}>Open</button>
      </div>
      <div className="small muted">
        {[c.objective, c.market, c.occasion_name, c.start_date && `${when(c.start_date)} to ${c.end_date ? when(c.end_date) : 'no end date'}`]
          .filter(Boolean).join(', ')}</div>
      {c.key_line && <div className="small">{c.key_line}</div>}
      {media.length > 0 && (
        <div className="small muted">{media.map((r) => `${r.count} × ${kindName(r.format)} on ${r.channel}`).join(', ')}</div>)}
      {phase === 'next' ? <Numbers rows={[['Budget', c.budget ? money(c.budget) : 'Not set'], ['Posts written', p.total],
        ['Waiting for review', p.waiting], ['Approved', p.ready]]} />
        : <Numbers rows={[['Revenue', o.measured ? money(o.revenue) : 'Not tracked'], ['Orders', o.measured ? o.orders : 'Not tracked'],
          ['Link clicks', result?.links ? o.clicks : 'Not tracked'], ['Spent', spent],
          ['Earned per ₹1', o.back == null ? 'Unknown' : money(Math.round(o.back * 100) / 100)], ['Posts out', `${p.out} of ${p.total}`]]} />}
      {phase === 'now' && p.waiting > 0 && (
        <div className="small"><Link className="link" href="/review">{s(p.waiting, 'post')} waiting for review</Link></div>)}
      {phase !== 'next' && !o.measured && (
        <div className="small faint">No tracked link or order points to this campaign, so its sales are unknown.
          Use its <Link className="link" href="/links">tracked links</Link> in every post.</div>)}
      {phase !== 'next' && o.first > o.orders && (
        <div className="small faint">{s(o.first, 'order')} came from people who first found you through this campaign and bought later.</div>)}
      {phase === 'past' && c.test_plan && <div className="small"><strong>What it tested:</strong> {c.test_plan}</div>}
      {phase === 'past' && <Learned c={c} onSaved={onSaved} onError={onError} />}
    </article>
  );
}

export default function CampaignHistory({ camps, posts, results, drafts, onOpen, onSaved }) {
  const today = localDate();
  const [err, setErr] = useState('');
  const groups = Object.fromEntries(PHASES.map(([k]) => [k, camps.filter((c) => phaseOf(c, today) === k)]));
  const first = groups.now.length ? 'now' : groups.next.length || drafts.length ? 'next' : 'past';
  const [tab, setTab] = useState(first);
  const at = (c) => c.start_date || '9999';
  const list = [...groups[tab]].sort((a, b) => (tab === 'past'
    ? (b.end_date || b.start_date || '').localeCompare(a.end_date || a.start_date || '') : at(a).localeCompare(at(b))));
  const planning = tab === 'next' ? drafts : [];
  const size = (k) => groups[k].length + (k === 'next' ? drafts.length : 0);
  return (
    <div className="card" data-history>
      <div className="card-head"><h3>{PHASES.find(([k]) => k === tab)[1]}</h3></div>
      <div className="card-body">
        <div className="pill-row" role="group" aria-label="Show campaigns">
          {PHASES.map(([k, label]) => (
            <button key={k} type="button" className={`chip ${tab === k ? 'on' : ''}`} aria-pressed={tab === k}
              onClick={() => setTab(k)}>{label} {size(k)}</button>))}
        </div>
        <ErrorNote error={err} />
        {planning.map((t) => (
          <article key={t.thread_id} className="camp" aria-label={t.title}>
            <div className="row wrap" style={{ gap: 8 }}>
              <strong>{t.title}</strong><span className="badge">Being planned</span><span className="spacer" />
              <Link className="btn btn-sm" href={`/studio?thread=${t.thread_id}`}>Carry on in the studio</Link></div>
            <div className="small muted">{t.proposal?.posts?.length
              ? `${s(t.proposal.posts.length, 'post')} written, waiting for you to approve them.`
              : t.proposal ? 'The plan is waiting for you to approve it.' : 'Only the brief so far.'}</div>
          </article>))}
        {list.map((c) => (
          <One key={c.campaign_id} c={c} phase={tab} today={today} onOpen={onOpen} onSaved={onSaved} onError={setErr}
            posts={posts.filter((p) => p.campaign_id === c.campaign_id)}
            result={results.find((r) => r.campaign_id === c.campaign_id)} />))}
        {!list.length && !planning.length && <Empty title={WHY_EMPTY[tab][0]} hint={WHY_EMPTY[tab][1]} />}
      </div>
    </div>
  );
}
