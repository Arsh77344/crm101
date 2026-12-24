'use client';
import { useEffect, useState } from 'react';
import { cleanMedia, fitsFor, kindName, mediaSummary, totalPosts, MAX_POSTS, PLATFORMS } from '@/lib/mediaPlan.mjs';
import { FORMATS, sizeOf } from '@/lib/formats.mjs';

// The first thing the owner approves: where the campaign goes, in what shapes
// and how many of each. No post is written until this is agreed.
export default function MediaPlan({ rows, onApprove, onCancel, disabled, writing, again }) {
  const key = JSON.stringify(rows);
  const [list, setList] = useState(rows);
  useEffect(() => { setList(JSON.parse(key)); }, [key]);
  const clean = cleanMedia(list), n = totalPosts(clean);
  const set = (i, patch) => setList((l) => l.map((r, j) => {
    if (j !== i) return r;
    const next = { ...r, ...patch };
    const fits = fitsFor(next.channel);
    return { ...next, format: fits.includes(next.format) ? next.format : fits[0] };
  }));
  return (
    <div className="stack" style={{ gap: 12 }} data-media-plan>
      {list.map((r, i) => (
        <div key={i} className="media-row" role="group" aria-label={`${r.channel}, ${kindName(r.format)}`}>
          <select aria-label="Platform" value={r.channel} disabled={disabled} onChange={(e) => set(i, { channel: e.target.value })}>
            {[...new Set([r.channel, ...PLATFORMS])].map((c) => <option key={c}>{c}</option>)}</select>
          <select aria-label="Format" value={r.format} disabled={disabled} onChange={(e) => set(i, { format: e.target.value })}>
            {fitsFor(r.channel).map((f) => <option key={f} value={f}>{kindName(f)}</option>)}</select>
          <input aria-label="How many" type="number" min="1" max={MAX_POSTS} value={r.count} disabled={disabled}
            onChange={(e) => set(i, { count: e.target.value })} />
          <button type="button" className="btn btn-sm" disabled={disabled} aria-label={`Remove ${r.channel} ${kindName(r.format)}`}
            onClick={() => setList((l) => l.filter((_, j) => j !== i))}>Remove</button>
          <div className="small faint">
            {FORMATS[r.format] ? `${sizeOf(r.format)}. ` : ''}{r.why}
            {r.format === 'reel' ? ' You get a cover, a script and a shot list. Video making comes later.' : ''}</div>
        </div>))}
      {list.length === 0 && <div className="small muted">Nothing in the plan. Add a platform to start.</div>}
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn btn-sm" disabled={disabled}
          onClick={() => setList((l) => [...l, { channel: 'Instagram', format: 'feed', count: 1, why: '' }])}>Add a format</button>
        <span className="small muted">{mediaSummary(clean)}</span>
      </div>
      {n > MAX_POSTS && <div className="note warn small">Keep it to {MAX_POSTS} posts or fewer, so each one gets proper attention.</div>}
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn btn-primary btn-sm" disabled={disabled || !n || n > MAX_POSTS}
          onClick={() => onApprove(clean)}
          >{writing ? 'Writing the posts…' : again ? 'Approve and write the posts again' : 'Approve this plan and write the posts'}</button>
        {onCancel && <button type="button" className="btn btn-sm" onClick={onCancel}>Cancel</button>}
      </div>
      {writing && <div className="small muted" role="status">This usually takes about a minute. Keep this tab open.</div>}
      {again && <div className="small faint">The posts below are replaced.</div>}
    </div>
  );
}

const STEPS = [['brief', 'Brief'], ['plan', 'Platforms and formats'], ['posts', 'Posts'], ['built', 'Images and review']];
export function Steps({ stage }) {
  const at = STEPS.findIndex(([k]) => k === stage);
  return (
    <ol className="camp-steps" aria-label="Where this campaign is">
      {STEPS.map(([k, label], i) => (
        <li key={k} className={i < at ? 'done' : i === at ? 'on' : ''} aria-current={i === at ? 'step' : undefined}>
          <span aria-hidden="true">{i < at ? '✓' : i + 1}</span>{label}</li>))}
    </ol>
  );
}
