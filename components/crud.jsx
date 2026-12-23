'use client';
import { recordPath } from '@/lib/reliability.mjs';
import { useState, useRef, useEffect } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { useQuery, insertRow, updateRow, removeRow, formValues } from '@/lib/db';
import Sheet from './Sheet';
import { useSession, canManage } from '@/lib/session';
import { Page, Badge, Empty, Loading, ErrorNote, Stat, money, when } from './ui';
import { SpokenArea } from './Dictate';

function cell(row, col) {
  const raw = col.key.split('.').reduce((o, k) => (o ? o[k] : undefined), row);
  if (col.render) return col.render(row);
  if (col.fmt === 'money') return money(raw, row.currency);
  if (col.fmt === 'date') return when(raw);
  if (col.fmt === 'datetime') return when(raw, true);
  if (col.fmt === 'badge') return <Badge>{raw}</Badge>;
  return raw === null || raw === undefined || raw === '' ? <span className="faint">—</span> : String(raw);
}

// Fields in the order given, cut into groups wherever one names a new section.
// A form with no sections comes out as a single unnamed group, so nothing
// changes for the pages that do not use this.
function grouped(fields) {
  const out = [];
  for (const f of fields) {
    if (!out.length || (f.section && f.section !== out[out.length - 1].name)) {
      out.push({ name: f.section ?? null, fields: [] });
    }
    out[out.length - 1].fields.push(f);
  }
  return out;
}

export default function Crud({ cfg }) {
  const router = useRouter();
  const sp = useSearchParams();
  const here = usePathname();
  const { profile } = useSession();
  const manager = canManage(profile?.role);
  const id = sp.get('id');
  const filterValue = sp.get('f') || '';
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);

  const main = useQuery(async (c) => {
    let query = c.from(cfg.table).select(cfg.select || '*');
    if (cfg.order) query = query.order(cfg.order[0], { ascending: cfg.order[1] ?? false });
    if (cfg.filter && filterValue) query = query.eq(cfg.filter.col, filterValue);
    const { data, error } = await query.limit(500);
    if (error) throw error;
    return data || [];
    // A page can ask for a refetch without remounting: remounting would also
    // tear down whatever the page put in the banner, losing what it was saying.
  }, [filterValue, cfg.refreshToken]);

  const lookupDefs = (cfg.fields || []).filter((f) => f.lookup);
  const lookups = useQuery(async (c) => {
    const out = {};
    for (const f of lookupDefs) {
      const { data, error } = await c.from(f.lookup.table).select(`${f.lookup.pk},${f.lookup.label}`).order(f.lookup.label);
      if (error) throw error;
      out[f.name] = data || [];
    }
    return out;
  }, [lookupDefs.length]);

  const all = main.data || [];
  const term = q.trim().toLowerCase();
  const list = !term ? all : all.filter((r) =>
    (cfg.search || []).some((k) => String(k.split('.').reduce((o, kk) => (o ? o[kk] : ''), r) ?? '').toLowerCase().includes(term)));

  const selected = all.find(r => String(r[cfg.pk]) === id);
  // A search link can point beyond the list's 500-row preview.
  const extra = useQuery(async c => {
    if (!id || id === 'new' || selected || main.loading || main.error) return null;
    const { data, error } = await c.from(cfg.table).select(cfg.select || '*').eq(cfg.pk,id).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('This record is unavailable or has been removed.');
    return data;
  }, [id, Boolean(selected), main.loading, main.error]);
  const found = selected || (String(extra.data?.[cfg.pk]) === id ? extra.data : null);
  const editing = !id || main.error || lookups.loading || lookups.error ? null : id === 'new' ? {} : found;

  const panel = useRef(null);
  const editingId = editing ? id : null;
  useEffect(() => {
    if (!editingId || !panel.current) return;
    panel.current.focus({ preventScroll: true });
    panel.current.scrollIntoView({ block: 'start' });
  }, [editingId]);

  function go(nextId) {
    if (busy && nextId) return;
    setErr('');
    router.replace(recordPath(here, nextId, filterValue), { scroll: false });
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (!editing || busy) return;
    setBusy(true); setErr('');
    try {
      const values = formValues(e.target);
      if (id === 'new') await insertRow(cfg.table, values);
      else await updateRow(cfg.table, cfg.pk, id, values);
      main.reload(); go(null);
    } catch (e2) { setErr(e2.message || String(e2)); }
    setBusy(false);
  }

  async function onDelete() {
    if (busy || !editing || !window.confirm(`Delete this ${cfg.singular}? This cannot be undone.`)) return;
    setBusy(true); setErr('');
    try { await removeRow(cfg.table, cfg.pk, id); main.reload(); go(null); }
    catch (e2) { setErr(e2.message || String(e2)); }
    setBusy(false);
  }

  const kpis = cfg.kpis ? cfg.kpis(all) : null;

  return (
    <Page title={cfg.title} sub={cfg.sub ? cfg.sub(all) : `${all.length} records`}
      actions={<>
        {cfg.sheet && (
          <button className="btn" onClick={() => setSheetOpen((v) => !v)}>
            {sheetOpen ? 'Hide import' : 'Import / export'}
          </button>)}
        <button className="btn btn-primary" onClick={() => go('new')}>New {cfg.singular}</button>
      </>}>
      <ErrorNote error={main.error || lookups.error || extra.error || err} />
      {(main.error || lookups.error || extra.error) && <button className="btn" onClick={()=>{main.reload();lookups.reload();extra.reload();}}>Retry</button>}
      {id && !editing && !main.error && !lookups.error && !extra.error && <Loading />}
      {/* A page may put something of its own above the table — a courier panel,
          a connection warning — without leaving the shared layout. */}
      {cfg.banner}

      {cfg.sheet && sheetOpen && (
        <div style={{ marginBottom: 16 }}>
          <Sheet cfg={{ table: cfg.table, singular: cfg.singular, columns: cfg.sheet,
                        pk: cfg.pk, matchOn: cfg.matchOn }}
            onDone={() => { main.reload(); setSheetOpen(false); }} />
        </div>)}

      {kpis && <div className="kpi-row" style={{ marginBottom: 16 }}>
        {kpis.map((k) => <Stat key={k.label} {...k} />)}
      </div>}

      <div className="toolbar">
        {cfg.search && (
          <div className="search"><span className="mag">⌕</span>
            <input type="search" aria-label={`Search ${cfg.title}`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={cfg.searchHint || 'Search…'} /></div>
        )}
        <span className="spacer" />
        {cfg.filter && (
          <div className="pill-row">
            <button aria-pressed={!filterValue} className={`chip ${!filterValue ? 'on' : ''}`} onClick={() => router.replace(here)}>All</button>
            {cfg.filter.values.map((v) => (
              <button key={v} aria-pressed={filterValue === v} className={`chip ${filterValue === v ? 'on' : ''}`}
                onClick={() => router.replace(`${here}?f=${encodeURIComponent(v)}`)}>{v}</button>
            ))}
          </div>
        )}
      </div>

      <div className="grid" style={{ gridTemplateColumns: editing ? '1fr 360px' : '1fr' }}>
        <div className="card">
          {main.error ? null : main.loading ? <Loading /> : list.length === 0 ? (
            <Empty title={term || filterValue ? 'No matching records' : cfg.emptyTitle || 'Nothing here yet'} hint={term || filterValue ? 'Try another search or remove the filters.' : cfg.emptyHint}>
              {(term || filterValue) && <button className="btn" onClick={() => {
                setQ('');
                if (filterValue) router.replace(recordPath(here, id, ''), {scroll:false});
              }}>Clear search and filters</button>}
              <button className="btn btn-primary" onClick={() => go('new')}>New {cfg.singular}</button>
            </Empty>
          ) : (
            <div className="t-wrap"><table className="table">
              <thead><tr>{cfg.columns.map((c) => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}<th></th></tr></thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r[cfg.pk]}>
                    {cfg.columns.map((c) => <td key={c.key} className={c.num ? 'num' : ''}>{cell(r, c)}</td>)}
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn btn-sm" onClick={() => go(r[cfg.pk])}>Open</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>

        {editing && (
          <div key={id} className="panel" ref={panel} role="region" tabIndex={-1} aria-labelledby="record-heading" style={{scrollMarginTop:'var(--header-offset, 114px)'}}>
            <form className="card" onSubmit={onSubmit}>
              <div className="card-head"><h3 id="record-heading">{id === 'new' ? `New ${cfg.singular}` : `Edit ${cfg.singular}`}</h3>
                <button type="button" disabled={busy} className="btn btn-ghost btn-sm" onClick={() => go(null)}>Close</button></div>
              <div className="card-body">
                {grouped(cfg.fields).map((g, gi) => (
                <fieldset className="fields" key={g.name ?? gi}>
                  {g.name && <legend>{g.name}</legend>}
                  {g.fields.map((f) => (
                  <div className="field" key={f.name}>
                    <label htmlFor={`record-${f.name}`}>{f.label}</label>
                    {f.type === 'textarea' ? (
                      <SpokenArea id={`record-${f.name}`} required={f.required} name={f.name} defaultValue={editing[f.name] ?? ''}
                        placeholder={f.placeholder} />
                    ) : f.lookup ? (
                      <select id={`record-${f.name}`} name={f.name} required={f.required} defaultValue={editing[f.name] ?? ''}>
                        <option value="">—</option>
                        {editing[f.name] != null && !(lookups.data?.[f.name] || []).some(o=>String(o[f.lookup.pk])===String(editing[f.name])) &&
                          <option value={editing[f.name]}>Current selection · {editing[f.name]}</option>}
                        {(lookups.data?.[f.name] || []).map((o) => (
                          <option key={o[f.lookup.pk]} value={o[f.lookup.pk]}>{o[f.lookup.label]}</option>
                        ))}
                      </select>
                    ) : f.options ? (
                      <select id={`record-${f.name}`} name={f.name} defaultValue={editing[f.name] ?? f.options[0]}>
                        {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : (
                      <input id={`record-${f.name}`} name={f.name} type={f.type || 'text'} step={f.step}
                        defaultValue={f.type === 'date' ? (editing[f.name] || '').slice(0, 10) : editing[f.name] ?? ''}
                        placeholder={f.placeholder} required={f.required} />
                    )}
                    {f.hint && <span className="hint">{f.hint}</span>}
                  </div>
                  ))}
                </fieldset>
                ))}
              </div>
              <div className="card-foot row">
                <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
                <button type="button" disabled={busy} className="btn btn-ghost" onClick={() => go(null)}>Cancel</button>
                <span className="spacer" />
                {id !== 'new' && manager && (
                  <button type="button" className="btn btn-danger btn-sm" onClick={onDelete} disabled={busy}>Delete</button>
                )}
              </div>
            </form>
            {cfg.sidePanel && editing[cfg.pk] && <div style={{ marginTop: 14 }}>{cfg.sidePanel(editing)}</div>}
          </div>
        )}
      </div>
    </Page>
  );
}
