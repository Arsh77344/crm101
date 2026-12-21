'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { decorate, sortLooks, filterLooks, categoriesOf, usageLine, SORTS, NO_CATEGORY }
  from '@/lib/looks';

// The look picker, shared by the product launch and the gallery itself.
//
// It replaced a <select> of names. A name alone does not tell you whether a
// look is a ghat at dusk or a gilded alcove, so with a hundred of them the
// list becomes unreadable and the same two get picked every time. A thumbnail
// answers that in the time it takes to glance.
//
// `pick` makes it a chooser; without it, it is a browser with the same filters,
// which is the point of sharing it: the controls behave identically wherever
// looks are looked at.
export default function LookPicker({
  looks, usage, value, pick, disabled, compact = false, gallery = true,
}) {
  const [text, setText] = useState('');
  const [category, setCategory] = useState('');
  const [used, setUsed] = useState('');
  const [by, setBy] = useState('fresh');

  const all = useMemo(() => decorate(looks, usage), [looks, usage]);
  const cats = useMemo(() => categoriesOf(all), [all]);
  const shown = useMemo(
    () => sortLooks(filterLooks(all, { text, category, used }), by),
    [all, text, category, used, by]);

  const unused = all.filter((l) => !l.used).length;

  return (
    <div>
      <LookFilters state={{ text, category, used, by }}
        set={{ setText, setCategory, setUsed, setBy }}
        cats={cats} total={all.length} unused={unused}
        disabled={disabled} gallery={gallery} />

      {category === NO_CATEGORY && (
        // Said where it is noticed rather than buried in a help page: the
        // category filter is only as useful as the tagging behind it, and most
        // of the gallery has none.
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
          These have no category yet. Setting one in the gallery is what makes
          “looks that suit this kind of piece” possible.
        </p>
      )}

      {shown.length === 0 ? (
        <p className="muted" style={{ marginTop: 12 }}>
          No look matches that. {all.length} in the gallery.
        </p>
      ) : (
        <div className="look-grid" style={{ marginTop: 10 }}>
          {shown.map((l) => {
            const on = value === l.look_id;
            const Tag = pick ? 'button' : 'div';
            return (
              <Tag key={l.look_id} type={pick ? 'button' : undefined}
                className={`look-card ${on ? 'on' : ''}`}
                disabled={pick ? disabled : undefined}
                onClick={pick ? () => pick(on ? '' : l.look_id) : undefined}
                title={l.on?.length ? `Used on ${l.on.join(', ')}` : 'Never used'}>
                {l.reference_url
                  ? <img className="look-thumb" src={l.reference_url} alt="" loading="lazy" />
                  : <span className="look-thumb look-thumb-none" aria-hidden="true" />}
                <span className="look-meta">
                  <span className="look-name">
                    {l.look_no != null ? `${l.look_no}. ` : ''}{l.name}
                  </span>
                  {!compact && l.summary && (
                    <span className="muted look-sum">{l.summary}</span>
                  )}
                  <span className={`muted look-use ${l.used ? '' : 'fresh'}`}>
                    {usageLine(l)}
                    {l.category ? ` · ${l.category}` : ''}
                  </span>
                </span>
              </Tag>
            );
          })}
        </div>
      )}
    </div>
  );
}

// The controls, as one thing. The gallery and the launch page both need them,
// and two copies of a filter bar drift apart the first time one is touched.
export function LookFilters({ state, set, cats, total, unused, disabled, gallery = true }) {
  const { text, category, used, by } = state;
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <input type="search" value={text} disabled={disabled}
        placeholder="Find a look…" aria-label="Find a look"
        onChange={(e) => set.setText(e.target.value)}
        style={{ flex: '1 1 180px', minWidth: 140 }} />
      <select value={by} disabled={disabled} aria-label="Sort looks"
        onChange={(e) => set.setBy(e.target.value)}>
        {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
      <select value={used} disabled={disabled} aria-label="Filter by use"
        onChange={(e) => set.setUsed(e.target.value)}>
        <option value="">Used and unused</option>
        <option value="unused">Unused only ({unused})</option>
        <option value="used">Used only ({total - unused})</option>
      </select>
      {cats.length > 1 && (
        <select value={category} disabled={disabled} aria-label="Filter by category"
          onChange={(e) => set.setCategory(e.target.value)}>
          <option value="">Every category</option>
          {cats.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.count})</option>)}
        </select>
      )}
      {gallery && <Link className="btn btn-sm" href="/looks">Open the gallery</Link>}
    </div>
  );
}
