'use client';
import { useState } from 'react';
import { useQuery, insertRow } from '@/lib/db';
import { runCompetitorScan } from '@/lib/assist';
import { Page, Badge, Empty, Loading, ErrorNote, when } from '@/components/ui';

const TIERS = ['Rival', 'Reference', 'Volume'];
const KINDS = ['Ad', 'Press', 'Stockist', 'Launch', 'Price', 'Social', 'Other'];
const SEGMENTS = ['Textile', 'Jewellery', 'Multi-category'];

// What each tier means, written out, because the word on its own invites the
// wrong reading -- 'Reference' looks like a lesser rival rather than a
// different relationship.
const TIER_MEANS = {
  Rival: 'Same claim, same buyer. Their moves are yours to answer.',
  Reference: 'Further up the market. Studied, not answered.',
  Volume: 'Below you on price, far above you on reach. They own the search terms.',
};

export default function Competitors() {
  const [sel, setSel] = useState(null);
  const [tier, setTier] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [said, setSaid] = useState(null);
  const [note, setNote] = useState({ kind: 'Ad', body: '', source_url: '' });
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: '', site: '', segment: 'Textile', tier: 'Rival' });

  const q = useQuery(async (c) => {
    const { data } = await c.from('competitors').select('*')
      .eq('active', true).order('tier').order('name');
    return { rows: data || [] };
  }, [said]);

  const rows = q.data?.rows || [];
  const shown = tier ? rows.filter((r) => r.tier === tier) : rows;
  const who = rows.find((r) => r.competitor_id === sel) || null;

  const d = useQuery(async (c) => {
    if (!sel) return null;
    const [scans, notes] = await Promise.all([
      c.from('competitor_scans').select('*').eq('competitor_id', sel)
        .order('fetched_at', { ascending: false }).limit(10),
      c.from('competitor_notes').select('*').eq('competitor_id', sel)
        .order('observed_on', { ascending: false }).limit(30),
    ]);
    const last = (scans.data || []).find((s) => !s.error) || null;
    let terms = [];
    if (last) {
      const { data } = await c.from('competitor_terms').select('*')
        .eq('scan_id', last.scan_id).order('craft', { ascending: false }).order('hits', { ascending: false });
      terms = data || [];
    }
    return { scans: scans.data || [], notes: notes.data || [], terms, last };
  }, [sel, said]);

  const scans = d.data?.scans || [];
  const notes = d.data?.notes || [];
  const terms = d.data?.terms || [];
  const last = d.data?.last || null;

  // Every control that fires a scan or depends on one goes dark together. The
  // launch page taught this the expensive way: disabling only the button that
  // starts the work leaves every other control live while it runs.
  const working = busy !== '';

  async function scan(c) {
    setErr(''); setBusy(c.competitor_id);
    try {
      const r = await runCompetitorScan({ competitor_id: c.competitor_id });
      if (r?.error) setErr(r.error);
      setSaid(Date.now());
    } catch (e) {
      setErr(e?.message || 'The scan could not be run.');
    } finally { setBusy(''); }
  }

  async function addNote() {
    if (!note.body.trim() || !sel) return;
    setErr(''); setBusy('note');
    try {
      await insertRow('competitor_notes', { competitor_id: sel, ...note });
      setNote({ kind: note.kind, body: '', source_url: '' });
      setSaid(Date.now());
    } catch (e) { setErr(e?.message || 'The note could not be saved.'); }
    finally { setBusy(''); }
  }

  async function add() {
    if (!draft.name.trim()) return;
    setErr(''); setBusy('add');
    try {
      await insertRow('competitors', draft);
      setDraft({ name: '', site: '', segment: 'Textile', tier: 'Rival' });
      setAdding(false); setSaid(Date.now());
    } catch (e) { setErr(e?.message || 'That competitor could not be added.'); }
    finally { setBusy(''); }
  }

  const craft = terms.filter((t) => t.craft);
  const targets = terms.filter((t) => t.placement === 'title' || t.placement === 'meta' || t.placement === 'h1');

  return (
    <Page
      title="Competitors"
      sub={`${rows.length} watched · ${rows.filter((r) => r.tier === 'Rival').length} answering the same claim as you`}
      actions={
        <button className="btn" onClick={() => setAdding((v) => !v)} disabled={working}>
          {adding ? 'Cancel' : 'Add a competitor'}
        </button>
      }
    >
      <ErrorNote error={err || q.error || d.error} />

      {adding && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr 160px 160px', gap: 10 }}>
            <label>Name<input value={draft.name} disabled={working}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label>Website<input value={draft.site} placeholder="https://" disabled={working}
              onChange={(e) => setDraft({ ...draft, site: e.target.value })} /></label>
            <label>Sells<select value={draft.segment} disabled={working}
              onChange={(e) => setDraft({ ...draft, segment: e.target.value })}>
              {SEGMENTS.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label>Tier<select value={draft.tier} disabled={working}
              onChange={(e) => setDraft({ ...draft, tier: e.target.value })}>
              {TIERS.map((s) => <option key={s}>{s}</option>)}</select></label>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn primary" onClick={add} disabled={working || !draft.name.trim()}>
              {busy === 'add' ? 'Adding…' : 'Add'}
            </button>
          </div>
        </div>
      )}

      {q.loading ? <Loading /> : (
        <div className="grid" style={{ gridTemplateColumns: '320px 1fr', gap: 14 }}>
          {/* who is on the list */}
          <div className="card" style={{ padding: 0 }}>
            <div className="row" style={{ gap: 6, padding: '10px 12px', flexWrap: 'wrap' }}>
              <button className={`chip ${tier === '' ? 'on' : ''}`} onClick={() => setTier('')}>All</button>
              {TIERS.map((t) => (
                <button key={t} className={`chip ${tier === t ? 'on' : ''}`} onClick={() => setTier(t)}>{t}</button>
              ))}
            </div>
            {shown.length === 0 ? (
              <Empty title="Nobody on the list yet" hint="Add a competitor to start." />
            ) : shown.map((c) => (
              <button key={c.competitor_id} onClick={() => setSel(c.competitor_id)}
                className={`thread-row ${sel === c.competitor_id ? 'on' : ''}`}>
                <div className="thread-name">{c.name}</div>
                <div className="row" style={{ gap: 6, marginTop: 4 }}>
                  <Badge>{c.tier}</Badge>
                  <span className="muted" style={{ fontSize: 11 }}>{c.segment}</span>
                </div>
              </button>
            ))}
          </div>

          {/* what is known about the one selected */}
          <div>
            {!who ? (
              <Empty title="Pick a competitor"
                hint="Each one holds what was read off their site and what you have observed by hand." />
            ) : (
              <>
                <div className="card">
                  <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <h3 style={{ margin: 0 }}>{who.name}</h3>
                      <div className="row" style={{ gap: 6, marginTop: 6 }}>
                        <Badge>{who.tier}</Badge>
                        <span className="muted" style={{ fontSize: 12 }}>{who.segment}</span>
                      </div>
                      <p className="muted" style={{ marginTop: 8, fontSize: 12 }}>{TIER_MEANS[who.tier]}</p>
                    </div>
                    <button className="btn primary" onClick={() => scan(who)} disabled={working || !who.site}>
                      {busy === who.competitor_id ? 'Reading…' : 'Read their site'}
                    </button>
                  </div>

                  {who.positioning && <p style={{ marginTop: 10 }}>{who.positioning}</p>}
                  {who.why_watch && <p className="muted" style={{ fontSize: 13 }}>{who.why_watch}</p>}
                  <div className="row" style={{ gap: 12, marginTop: 8, fontSize: 12 }}>
                    {who.site
                      ? <a className="muted" href={who.site} target="_blank" rel="noreferrer noopener">{who.site}</a>
                      : <span className="muted">No website recorded — add one before scanning.</span>}
                    {who.source_url && (
                      <a className="muted" href={who.source_url} target="_blank" rel="noreferrer noopener">
                        where this came from
                      </a>
                    )}
                  </div>
                </div>

                {d.loading ? <Loading /> : (
                  <>
                    {/* the teardown */}
                    <div className="card" style={{ marginTop: 14 }}>
                      <h4 style={{ marginTop: 0 }}>What their page says</h4>
                      {scans.length === 0 ? (
                        <Empty title="Not read yet"
                          hint="Reading their home page records the title, the headings and the words they use." />
                      ) : scans[0].error ? (
                        // A failed read and a page with nothing on it look identical
                        // in a term count, and they are opposite findings.
                        <>
                          <Badge>Failed</Badge>
                          <p style={{ marginTop: 8 }}>{scans[0].error}</p>
                          <p className="muted" style={{ fontSize: 12 }}>
                            Tried {scans[0].url} · {when(scans[0].fetched_at, true)}
                          </p>
                        </>
                      ) : (
                        <>
                          <div className="muted" style={{ fontSize: 12 }}>
                            {when(last?.fetched_at, true)} · {last?.word_count || 0} words
                            {last?.schema_types?.length
                              ? ` · structured data: ${last.schema_types.join(', ')}`
                              : ' · no structured data'}
                          </div>
                          <table className="t" style={{ marginTop: 10 }}>
                            <tbody>
                              <tr><td className="muted" style={{ width: 120 }}>Title</td><td>{last?.title || '—'}</td></tr>
                              <tr><td className="muted">Description</td><td>{last?.meta_description || '—'}</td></tr>
                              <tr><td className="muted">H1</td><td>{last?.h1?.join(' · ') || '—'}</td></tr>
                              <tr><td className="muted">H2</td><td>{last?.h2?.slice(0, 8).join(' · ') || '—'}</td></tr>
                            </tbody>
                          </table>
                        </>
                      )}
                    </div>

                    {/* the words, split by what they are for */}
                    {terms.length > 0 && (
                      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 14, marginTop: 14 }}>
                        <div className="card">
                          <h4 style={{ marginTop: 0 }}>What they are targeting</h4>
                          <p className="muted" style={{ fontSize: 12 }}>
                            Words in the title, the description and the H1 — the places a brand puts
                            a term on purpose.
                          </p>
                          {targets.length === 0 ? <p className="muted">Nothing in those places.</p> : (
                            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                              {targets.map((t) => (
                                <span key={t.term_id} className="chip">{t.term}
                                  <span className="muted" style={{ marginLeft: 5, fontSize: 10 }}>{t.placement}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="card">
                          <h4 style={{ marginTop: 0 }}>Craft vocabulary</h4>
                          <p className="muted" style={{ fontSize: 12 }}>
                            The weave, technique and stone words they use. These are the ones worth
                            taking into how we write our own pieces.
                          </p>
                          {craft.length === 0 ? (
                            <p className="muted">No craft words on that page — they are selling on something else.</p>
                          ) : (
                            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                              {[...new Set(craft.map((t) => t.term))].map((t) => (
                                <span key={t} className="chip on">{t}</span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* what a person saw, which no scan can produce */}
                    <div className="card" style={{ marginTop: 14 }}>
                      <h4 style={{ marginTop: 0 }}>What you have observed</h4>
                      <p className="muted" style={{ fontSize: 12 }}>
                        Ads, press, stockists, launches, price moves. The Meta Ad Library will not
                        return Indian commercial ads through its API, so an ad observation is always
                        somebody looking at a public page on a date — which is why these carry one.
                      </p>
                      <div className="grid" style={{ gridTemplateColumns: '140px 1fr', gap: 10, marginTop: 10 }}>
                        <label>Kind<select value={note.kind} disabled={working}
                          onChange={(e) => setNote({ ...note, kind: e.target.value })}>
                          {KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
                        <label>What you saw<input value={note.body} disabled={working}
                          onChange={(e) => setNote({ ...note, body: e.target.value })} /></label>
                      </div>
                      <div className="grid" style={{ gridTemplateColumns: '1fr 140px', gap: 10, marginTop: 10 }}>
                        <label>Link (optional)<input value={note.source_url} placeholder="https://" disabled={working}
                          onChange={(e) => setNote({ ...note, source_url: e.target.value })} /></label>
                        <button className="btn" style={{ alignSelf: 'end' }}
                          onClick={addNote} disabled={working || !note.body.trim()}>
                          {busy === 'note' ? 'Saving…' : 'Record it'}
                        </button>
                      </div>

                      {notes.length === 0 ? (
                        <Empty title="Nothing recorded yet" hint="The first observation goes above." />
                      ) : (
                        <table className="t" style={{ marginTop: 12 }}>
                          <thead><tr><th>Kind</th><th>Seen</th><th>What</th></tr></thead>
                          <tbody>
                            {notes.map((n) => (
                              <tr key={n.note_id}>
                                <td><Badge>{n.kind}</Badge></td>
                                <td className="muted">{when(n.observed_on)}</td>
                                <td>{n.body}{' '}
                                  {n.source_url && (
                                    <a className="muted" href={n.source_url} target="_blank" rel="noreferrer noopener">link</a>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </Page>
  );
}
