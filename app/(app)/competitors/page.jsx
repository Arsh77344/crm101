'use client';
import { MarketView, BrandView } from '@/components/CompetitorMetrics';
import { destination, link, localDay, requireData, summarize, website } from '@/lib/competitorReview.mjs';
import { useState, useRef } from 'react';
import { useQuery, insertRow, updateRow, removeWhere } from '@/lib/db';
import { runCompetitorScan } from '@/lib/assist';
import { Page, Badge, Empty, Loading, ErrorNote, when } from '@/components/ui';

const TIERS = ['Rival', 'Reference', 'Volume'];
const NOTE_KINDS = ['Ad', 'Press', 'Stockist', 'Launch', 'Price', 'Social', 'Other'];

// The hook taxonomy, from the competitor-ad-intelligence skill (MIT). Counting
// ads per hook across a category is what turns a pile of screenshots into a
// messaging strategy: the crowded hooks are the ones to avoid or sharpen, and
// the empty ones are the white space.
const HOOKS = ['Fear/Loss', 'Outcome', 'Question', 'Social proof',
               'Contrarian', 'Empathy', 'Product-led'];

const FORMATS = ['IMAGE', 'VIDEO', 'CAROUSEL', 'DCO', 'DPA', 'SEARCH', 'DISPLAY'];

const SECTIONS = ['Overview', 'Their page', 'Their ads', 'Catalogue', 'Observations'];

// What each tier means, written out. The word alone invites the wrong reading:
// 'Reference' looks like a lesser rival rather than a different relationship.
const TIER_MEANS = {
  Rival: 'Direct competitor for the same customers. Compare offers and messaging.',
  Reference: 'Higher-priced brand. Look for ideas in presentation and positioning.',
  Volume: 'Mass-market brand. Compare pricing, distribution and reach.',
};

export default function Competitors() {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('');          // '' is All
  const [sel, setSel] = useState(null);
  const [section, setSection] = useState('Overview');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [said, setSaid] = useState(null);
  const [adding, setAdding] = useState(false);
  const [edit, setEdit] = useState(null);     // the competitor being edited
  const [pick, setPick] = useState([]);       // category ids for the one being added
  const [note, setNote] = useState({ kind: 'Ad', body: '', source_url: '' });
  const [draft, setDraft] = useState({ name: '', site: '', tier: 'Rival' });
  const [ad, setAd] = useState({ headline: '', body: '', cta: '', hook: 'Outcome',
                                 display_format: 'IMAGE', landing_url: '', first_seen: '' });

  const [reports, setReports] = useState({});
  const [saved, setSaved] = useState({});
  const [limit, setLimit] = useState(40);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const selection = useRef(null);
  function choose(id) {
    setDirectoryOpen(false);
    selection.current = id;
    setSel(id); setSection('Overview'); setEdit(null); setErr(''); setLimit(40);
    setNote({kind:'Ad', body:'', source_url:''});
    setAd({headline:'',body:'',cta:'',hook:'Outcome',display_format:'IMAGE',landing_url:'',first_seen:''});
  }
  const working = busy !== '';

  // Who is being watched, and in which categories.
  const q = useQuery(async (c) => {
    const [who, cats, links] = await Promise.all([
      c.from('competitors').select('*').eq('active', true).order('tier').order('name'),
      c.from('categories').select('*').eq('active', true).order('sort_order'),
      c.from('competitor_categories').select('*'),
    ]);
    requireData(who, cats, links);
    return { who: who.data || [], cats: cats.data || [], links: links.data || [] };
  }, [said]);

  const all = q.data?.who || [];
  const cats = q.data?.cats || [];
  const links = q.data?.links || [];

  const catId = cats.find((k) => k.slug === cat)?.category_id || null;
  const inCat = (id) => !catId || links.some((l) => l.competitor_id === id && l.category_id === catId);
  const shown = all.filter((c) => inCat(c.competitor_id));
  const results = shown.filter(c => c.name.toLowerCase().includes(query.trim().toLowerCase()));
  const activity = useQuery(async c => {
    const rows = [];
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    for (let offset=0; ; offset+=500) {
      const part = await c.from('competitor_scans').select('competitor_id,fetched_at')
        .is('error',null).gte('fetched_at',since).order('fetched_at',{ascending:false})
        .order('scan_id').range(offset,offset+499);
      requireData(part);
      rows.push(...part.data);
      if (part.data.length < 500) return rows;
    }
  }, [said]);
  const who = shown.find((c) => c.competitor_id === sel) || null;

  // The category roll-up: what is working across everyone in this category.
  // This is the view the whole tab exists for -- a per-competitor page tells you
  // about one brand, and the question is what the category rewards.
  const roll = useQuery(async (c) => {
    const ids = shown.map((x) => x.competitor_id);
    if (!ids.length) return { ads: [], offers: [] };
    const { data, error } = await c.from('ad_performance').select('*')
      .in('competitor_id', ids).order('first_seen');
    if (error) throw error;
    const ads = data || [];
    const offers = Object.create(null);
    ads.forEach((a) => {
      if (!a.landing_canonical) return;
      offers[a.landing_canonical] = (offers[a.landing_canonical] || 0) + 1;
    });
    return { ads, offers: Object.entries(offers).sort((x, y) => y[1] - x[1]).slice(0, 8) };
  }, [cat, said, shown.map(x => x.competitor_id).join('|')]);

  const catAds = roll.data?.ads || [];
  const offers = roll.data?.offers || [];
  const longest = [...catAds].sort((a, b) => b.duration_days - a.duration_days).slice(0, 8);
  const hookCount = HOOKS.map((h) => ({ hook: h, n: catAds.filter((a) => a.hook === h).length }));
  const mostHooks = Math.max(1, ...hookCount.map((h) => h.n));

  // Everything known about the one selected.
  const d = useQuery(async (c) => {
    if (!sel) return null;
    const [scans, notes, ads, cat] = await Promise.all([
      c.from('competitor_scans').select('*').eq('competitor_id', sel)
        .order('fetched_at', { ascending: false }).limit(10),
      c.from('competitor_notes').select('*').eq('competitor_id', sel)
        .order('observed_on', { ascending: false }).limit(30),
      c.from('ad_performance').select('*').eq('competitor_id', sel)
        .order('first_seen'),
      c.from('competitor_catalogue').select('*').eq('competitor_id', sel)
        .order('lastmod', { ascending: false }).limit(200),
    ]);
    requireData(scans, notes, ads, cat);
    let last = (scans.data || []).find((s) => !s.error) || null;
    if (!last && scans.data?.length === 10) {
      const prior = await c.from('competitor_scans').select('*').eq('competitor_id', sel)
        .is('error', null).order('fetched_at', {ascending:false}).limit(1);
      requireData(prior);
      last = prior.data?.[0] || null;
      if (last) scans.data.push(last);
    }
    let terms = [];
    if (last) {
      const { data, error } = await c.from('competitor_terms').select('*')
        .eq('scan_id', last.scan_id).order('craft', { ascending: false }).order('hits', { ascending: false });
      if (error) throw error;
      terms = data || [];
    }
    return { id: sel, scans: scans.data || [], notes: notes.data || [], ads: ads.data || [],
             cat: cat.data || [], terms, last };
  }, [sel, said]);

  const detail = d.data?.id === sel ? d.data : null;
  const scans = detail?.scans || [];
  const notes = detail?.notes || [];
  const theirAds = detail?.ads || [];
  const catalogue = detail?.cat || [];
  const terms = detail?.terms || [];
  const last = detail?.last || null;
  const craft = terms.filter((t) => t.craft);
  const targets = terms.filter((t) => ['title', 'meta', 'h1'].includes(t.placement));

  const report = reports[last?.scan_id];
  const summary = summarize(scans, theirAds, terms, catalogue);

  async function analyze() {
    if (!last || working) return;
    setBusy('analysis'); setErr('');
    try {
      const result = await runCompetitorScan({action:'insights', analysis_competitor_id:sel, scan_id:last.scan_id});
      if (result?.error) throw new Error(result.error);
      if (result?.scan_id !== last.scan_id || !result?.items?.length)
        throw new Error('Deploy the updated competitor-scan function to enable insights.');
      setReports(prev => ({...prev, [last.scan_id]:result}));
      setSaved(prev => ({...prev, [last.scan_id]:false}));
    } catch (e) { if (selection.current === sel) setErr(/Which competitor/.test(e.message) ? 'Deploy the updated competitor-scan function to enable AI insights.' : e.message); }
    finally { setBusy(''); }
  }

  async function saveReport() {
    setBusy('save-report'); setErr('');
    try {
      const body = ['AI analysis · ' + last.fetched_at + ' · ' + report.model,
        ...report.items.map(x => [x.finding, x.evidence, x.test, x.metric].join('\n'))].join('\n\n');
      await insertRow('competitor_notes', {competitor_id:sel, kind:'Other', body, source_url:website(last.url)});
      setSaved(prev => ({...prev, [last.scan_id]:true}));
      setSaid(Date.now());
    } catch (e) { if (selection.current === sel) setErr(e.message); }
    finally { setBusy(''); }
  }

  async function scan(c) {
    setErr(''); setBusy(c.competitor_id);
    try {
      const r = await runCompetitorScan({ action:'scan', competitor_id: c.competitor_id });
      if (selection.current === c.competitor_id) {
        setSection('Their page');
        if (r?.error) setErr(r.error);
      }
    } catch (e) { if (selection.current === c.competitor_id) setErr(e?.message || 'The scan could not be run.'); }
    finally { setBusy(''); setSaid(Date.now()); }
  }

  async function addCompetitor() {
    if (!draft.name.trim()) return;
    setErr(''); setBusy('add');
    let created = false;
    try {
      const made = await insertRow('competitors', {...draft, name:draft.name.trim(), site:website(draft.site)});
      const id = made?.competitor_id;
      // Filed under every category ticked. Without this a competitor added from
      // All belongs to no category, so it disappears the moment you filter --
      // which looks exactly like the save having failed.
      if (!id) throw new Error('No competitor ID returned. Refresh before retrying.');
      created = true;
      setAdding(false);
      setDraft({ name:'', site:'', tier:'Rival' });
      if (!pick.includes(catId)) setCat('');
      setQuery(''); choose(id);
      for (const cid of pick) {
        await insertRow('competitor_categories', { competitor_id: id, category_id: cid });
      }
      setPick(catId ? [catId] : []);
      setSaid(Date.now());
    } catch (e) { if (created) { setCat(''); setSaid(Date.now()); setErr('Competitor saved. Open Edit to finish assigning categories. ' + e.message); }
      else setErr(e?.message || 'That competitor could not be added.'); }
    finally { setBusy(''); }
  }

  // Change a competitor: its details, and which categories it sells in.
  async function saveEdit() {
    if (!edit?.name?.trim()) return;
    setErr(''); setBusy('edit');
    try {
      await updateRow('competitors', 'competitor_id', edit.competitor_id, {
        name: edit.name.trim(),
        site: website(edit.site),
        tier: edit.tier,
        positioning: edit.positioning || null,
        why_watch: edit.why_watch || null,
      });
      const had = links.filter((l) => l.competitor_id === edit.competitor_id).map((l) => l.category_id);
      const want = edit.cats || [];
      for (const cid of want.filter((c) => !had.includes(c))) {
        await insertRow('competitor_categories', { competitor_id: edit.competitor_id, category_id: cid });
      }
      for (const cid of had.filter((c) => !want.includes(c))) {
        await removeWhere('competitor_categories', { competitor_id: edit.competitor_id, category_id: cid });
      }
      if (catId && !want.includes(catId)) setCat('');
      setEdit(null); setSaid(Date.now());
    } catch (e) { setSaid(Date.now()); setErr('Check saved details and categories before retrying. ' + e.message); }
    finally { setBusy(''); }
  }

  function startEdit(c) {
    setEdit({ ...c, cats: links.filter((l) => l.competitor_id === c.competitor_id).map((l) => l.category_id) });
  }

  async function addNote() {
    if (!note.body.trim() || !sel) return;
    setErr(''); setBusy('note');
    try {
      await insertRow('competitor_notes', { competitor_id: sel, ...note, body:note.body.trim(), source_url:website(note.source_url) });
      setNote({ kind: note.kind, body: '', source_url: '' });
      setSaid(Date.now());
    } catch (e) { setErr(e?.message || 'The note could not be saved.'); }
    finally { setBusy(''); }
  }

  async function addAd() {
    if (!ad.headline.trim() || !sel) return;
    setErr(''); setBusy('ad');
    try {
      // The canonical destination is the grouping key: ads pointing at the same
      // place are one offer, however differently they are written. utm, fbclid
      // and the fragment all have to come off or the same offer splits into one
      // row per ad.
      const canon = destination(ad.landing_url);
      const first = ad.first_seen || localDay();
      if (first > localDay()) throw new Error('First seen cannot be in the future.');
      const made = await insertRow('competitor_ads', {
        competitor_id: sel, ...ad,
        first_seen:first, last_seen:first,
        landing_url: website(ad.landing_url),
        landing_canonical: canon,
      });
      const id = made?.ad_id;
      // The ad and its first appearance are one event. Recording the ad without
      // one leaves a row that claims to be running with nothing behind it.
      if (id) {
        try { await insertRow('ad_appearances', { ad_id:id, seen_on:first }); }
        catch (e) {
          if (e.code !== '23505') setErr('Ad saved, but its first observation failed. ' + e.message);
        }
      }
      setAd({ headline: '', body: '', cta: '', hook: ad.hook,
              display_format: ad.display_format, landing_url: '', first_seen: '' });
      setSaid(Date.now());
    } catch (e) { setErr(e?.message || 'That ad could not be saved.'); }
    finally { setBusy(''); }
  }

  // Still up today. This is the whole workflow: an ad's value as a signal comes
  // from being seen again and again, and a tier that nobody refreshes decays
  // into a date from whenever somebody last looked.
  async function seenToday(a) {
    setErr(''); setBusy(a.ad_id);
    try {
      const today = localDay();
      if (a.last_seen === today && a.still_running && a.times_seen > 0) return;
      try { await insertRow('ad_appearances', { ad_id: a.ad_id, seen_on: today }); }
      catch (e) { if (e.code !== '23505') throw e; }
      await updateRow('competitor_ads', 'ad_id', a.ad_id, { last_seen: today, still_running: true });
      setSaid(Date.now());
    } catch (e) { setErr(e?.message || 'Could not record that.'); }
    finally { setBusy(''); }
  }

  async function stopped(a) {
    setErr(''); setBusy(a.ad_id);
    try {
      await updateRow('competitor_ads', 'ad_id', a.ad_id, { still_running: false });
      setSaid(Date.now());
    } catch (e) { setErr(e?.message || 'Could not record that.'); }
    finally { setBusy(''); }
  }

  const evergreens = catAds.filter((a) => a.still_running && a.duration_days >= 90).length;

  return (
    <Page
      title="Competitors"
      sub={`${shown.length} watched${cat ? ` in ${cat}` : ''} · ${catAds.length} ads recorded · ${evergreens} running 90 days or more`}
      actions={
        <button className="btn btn-primary" onClick={() => { setPick(catId ? [catId] : []); setAdding((v) => !v); }} disabled={working}>
          {adding ? 'Cancel' : 'Add a competitor'}
        </button>
      }
    >
      <ErrorNote error={err || q.error || d.error || roll.error} />

      {/* The category switcher. Different categories reward completely different
          things, so this drives the whole page rather than filtering a table. */}
      <div className="row category-filter" role="group" aria-label="Filter competitors by category">
        <button aria-pressed={cat === ''} className={`chip ${cat === '' ? 'on' : ''}`}
          onClick={() => { setCat(''); choose(null); setAdding(false); setQuery(''); }}>All</button>
        {cats.map((k) => (
          <button key={k.category_id} aria-pressed={cat === k.slug} className={`chip ${cat === k.slug ? 'on' : ''}`}
            onClick={() => { setCat(k.slug); choose(null); setAdding(false); setQuery(''); }}>
            {k.name}
            <span className="muted" style={{ marginLeft: 6, fontSize: 12, color: 'inherit' }}>
              {all.filter((c) => links.some((l) =>
                l.competitor_id === c.competitor_id && l.category_id === k.category_id)).length}
            </span>
          </button>
        ))}
      </div>

      {adding && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="form-grid">
            <label className="field">Name
              <input value={draft.name} disabled={working}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label className="field">Website
              <input value={draft.site} placeholder="https://" disabled={working}
                onChange={(e) => setDraft({ ...draft, site: e.target.value })} /></label>
            <label className="field">Tier
              <select value={draft.tier} disabled={working}
                onChange={(e) => setDraft({ ...draft, tier: e.target.value })}>
                {TIERS.map((t) => <option key={t}>{t}</option>)}
              </select></label>
          </div>
          {/* Ticked here, not inferred from whatever filter happens to be open.
              A competitor filed under no category vanishes the moment you pick
              one, which looks exactly like the save having failed. */}
          <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
            <span className="muted" style={{ fontSize: 12, alignSelf: 'center' }}>Sells in</span>
            {cats.map((k) => (
              <button key={k.category_id} type="button" disabled={working}
                className={`chip ${pick.includes(k.category_id) ? 'on' : ''}`}
                onClick={() => setPick((v) => v.includes(k.category_id)
                  ? v.filter((x) => x !== k.category_id) : [...v, k.category_id])}>
                {k.name}
              </button>
            ))}
          </div>
          <div className="row" style={{ marginTop: 10, gap: 10, alignItems: 'center' }}>
            <button className="btn btn-primary" onClick={addCompetitor}
              disabled={working || !draft.name.trim()}>
              {busy === 'add' ? 'Adding…' : 'Add'}
            </button>
            {pick.length === 0 && (
              <span className="muted" style={{ fontSize: 12 }}>
                No category ticked — they will only show under All.
              </span>
            )}
          </div>
        </div>
      )}

      {q.loading ? <Loading /> : q.error ? <button className="btn" onClick={q.reload}>Retry competitors</button> : (
        <div className="grid competitor-grid" style={{ gap:14 }}>
          {/* alignSelf keeps the list the height of its own contents. Left to
              stretch, a grid item matches the tallest column, so three brands
              produced a half-empty card the height of the whole roll-up. */}
          <div className="card brand-directory" data-expanded={directoryOpen}>
            <div className="brand-picker">
              <label>View competitor
              <select value={who?.competitor_id ?? ''} onChange={e => {
                setQuery('');
                choose(shown.find(c => String(c.competitor_id) === e.target.value)?.competitor_id ?? null);
              }}>
                <option value="">Category overview ({shown.length})</option>
                {shown.map(c => <option key={c.competitor_id} value={c.competitor_id}>{c.name} · {c.tier}</option>)}
              </select>
              </label>
              <button className="btn" aria-expanded={directoryOpen} onClick={() => setDirectoryOpen(v => !v)}>{directoryOpen ? 'Close' : 'Find'}</button>
            </div>
            <div className="stack" style={{padding:12,gap:9}}>
              <input aria-label="Find a competitor" type="search" placeholder="Find a competitor" value={query} onChange={e=>setQuery(e.target.value)} />
              <button type="button" className={`chip ${!who?'on':''}`} aria-pressed={!who} onClick={()=>{setQuery('');choose(null);}}>Category overview</button>
            </div>
            <div className="brand-list">
            {shown.length === 0 ? (
              <Empty title="Nobody here yet"
                hint={cat ? `No competitor is filed under ${cat}.` : 'Add a competitor to start.'} />
            ) : !results.length ? <div className="card-body">No matching brands. Clear the search or change category.</div> : results.map((c) => (
              <button key={c.competitor_id}
                aria-pressed={sel === c.competitor_id}
                onClick={() => { choose(c.competitor_id); }}
                className={`thread-row ${sel === c.competitor_id ? 'on' : ''}`}>
                <div className="thread-name">{c.name}</div>
                <div className="row" style={{ gap: 6, marginTop: 4 }}>
                  <Badge>{c.tier}</Badge>
                  {!c.site && <span className="muted" style={{ fontSize: 10 }}>no site</span>}
                </div>
              </button>
            ))}
            </div>
          </div>

          <div aria-label="Competitor details" role="region" style={{minWidth:0, overflowWrap:'anywhere'}}>
            {!who ? (
              /* Nothing selected: the category itself is the subject. */
              roll.loading ? <Loading /> : roll.error ? <button className="btn" onClick={roll.reload}>Retry ad summary</button> : (
                <>
                  {activity.error && <ErrorNote error={'Scan history unavailable. ' + activity.error} />}
                  <MarketView brands={shown} categories={cats} links={links} ads={catAds}
                    records={activity.data} select={choose}/>
                  {catAds.length === 0 && <div className="card signal-block" style={{marginTop:14}}>
                    <h3>Ad tracking</h3>
                    <div className="muted">Choose a brand and open Their ads to record an ad. Repeat observations reveal how long it stays visible.</div>
                  </div>}
                  {catAds.length > 0 && (
                    <>
                      <div className="card" style={{ marginTop: 14 }}>
                        <div className="card-head"><h3>Lasting the longest</h3></div>
                        <div className="card-body muted">An ad may run for ninety days by accident or by design. Compare how long it stays visible, then test the idea with your own audience.</div>
                        <div className="t-wrap">
                          <table className="table">
                            <thead><tr>
                              <th>Brand</th><th>Hook</th><th>Headline</th>
                              <th>Format</th><th className="num">Days</th><th>Tier</th>
                            </tr></thead>
                            <tbody>
                              {longest.map((a) => (
                                <tr key={a.ad_id}>
                                  <td>{all.find((c) => c.competitor_id === a.competitor_id)?.name ?? '—'}</td>
                                  <td className="muted">{a.hook || '—'}</td>
                                  <td>{a.headline}</td>
                                  <td className="muted">{a.display_format || '—'}</td>
                                  <td className="num">{a.duration_days}</td>
                                  <td><Badge>{a.tier}</Badge></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="grid g2" style={{ marginTop: 14 }}>
                        <div className="card">
                          <div className="card-head"><h3>Which hooks are crowded</h3></div>
                          <div className="card-body">
                            <p className="muted">
                              Each bar counts recorded ads by opening message. A low count suggests an angle to test.
                            </p>
                            {hookCount.map((h,i) => (
                              <div key={h.hook} className="row"
                                style={{ gap: 10, alignItems: 'center', marginTop: 6 }}>
                                <span style={{ width: 96, fontSize: 12 }}>{h.hook}</span>
                                <div className="bar" style={{ flex: 1 }}>
                                  <span style={{ background:'var(--plot-'+(i+1)+')', width: `${(h.n / mostHooks) * 100}%` }} />
                                </div>
                                <span className="num mono" style={{ width: 24, fontSize: 12 }}>{h.n}</span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="card">
                          <div className="card-head"><h3>Where the ads point</h3></div>
                          <div className="card-body">
                            <p className="muted">
                              Ads grouped by destination, with tracking parameters stripped. The
                              counts reflect recorded ads, not spend or sales.
                            </p>
                            {offers.length === 0 ? (
                              <p className="muted">No landing pages recorded yet.</p>
                            ) : offers.map(([url, n]) => (
                              <div key={url} className="row"
                                style={{ justifyContent: 'space-between', gap: 10, marginTop: 6 }}>
                                <a className="link" href={link(url)} target="_blank" rel="noreferrer noopener"
                                  style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis',
                                           whiteSpace: 'nowrap' }}>{url}</a>
                                <span className="mono" style={{ fontSize: 12 }}>{n}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </>
              )
            ) : (
              <>
                <div className="card">
                  <div className="card-head">
                    <div>
                      <h3>{who.name}</h3>
                      <div className="row" style={{ gap: 8, marginTop: 4 }}>
                        <Badge>{who.tier}</Badge>
                        <span className="muted" style={{ fontSize: 12 }}>{TIER_MEANS[who.tier]}</span>
                      </div>
                    </div>
                    <button className="btn btn-primary" onClick={() => scan(who)}
                      disabled={working || !who.site} title={!who.site ? 'Add a website in Edit to scan this competitor' : undefined}>
                      {busy === who.competitor_id ? 'Reading…' : 'Read their site'}
                    </button>
                    {!who.site && <span className="small muted">Add a website in Edit to enable scanning.</span>}
                  </div>
                  <div className="card-body">
                    <div className="row detail-switch" role="group" aria-label="Competitor views">
                      {SECTIONS.map((s) => (
                        <button key={s} className={`chip ${section === s ? 'on' : ''}`}
                          aria-pressed={section === s} onClick={() => setSection(s)}>{s}</button>
                      ))}
                    </div>
                  </div>
                </div>

                {d.error ? <button className="btn" onClick={d.reload}>Retry details</button> : d.loading || !detail ? <Loading /> : (
                  <div className="card" style={{ marginTop: 14 }}>
                    {section === 'Overview' && (
                      <div className="card-body">
                        {edit && edit.competitor_id === who.competitor_id ? (
                          <>
                            <div className="form-grid">
                              <label className="field">Name
                                <input value={edit.name || ''} disabled={working}
                                  onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
                              <label className="field">Website
                                <input value={edit.site || ''} placeholder="https://" disabled={working}
                                  onChange={(e) => setEdit({ ...edit, site: e.target.value })} /></label>
                              <label className="field">Tier
                                <select value={edit.tier} disabled={working}
                                  onChange={(e) => setEdit({ ...edit, tier: e.target.value })}>
                                  {TIERS.map((t) => <option key={t}>{t}</option>)}
                                </select></label>
                            </div>
                            <label className="field" style={{ marginTop: 10 }}>What they claim
                              <input value={edit.positioning || ''} disabled={working}
                                onChange={(e) => setEdit({ ...edit, positioning: e.target.value })} /></label>
                            <label className="field" style={{ marginTop: 10 }}>Why you are watching them
                              <input value={edit.why_watch || ''} disabled={working}
                                onChange={(e) => setEdit({ ...edit, why_watch: e.target.value })} /></label>
                            <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                              <span className="muted" style={{ fontSize: 12, alignSelf: 'center' }}>Sells in</span>
                              {cats.map((k) => (
                                <button key={k.category_id} type="button" disabled={working}
                                  className={`chip ${(edit.cats || []).includes(k.category_id) ? 'on' : ''}`}
                                  onClick={() => setEdit({ ...edit, cats: (edit.cats || []).includes(k.category_id)
                                    ? edit.cats.filter((x) => x !== k.category_id)
                                    : [...(edit.cats || []), k.category_id] })}>
                                  {k.name}
                                </button>
                              ))}
                            </div>
                            <div className="row" style={{ gap: 8, marginTop: 12 }}>
                              <button className="btn btn-primary" onClick={saveEdit}
                                disabled={working || !edit.name?.trim()}>
                                {busy === 'edit' ? 'Saving…' : 'Save'}
                              </button>
                              <button className="btn btn-ghost" onClick={() => setEdit(null)}
                                disabled={working}>Cancel</button>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="signal-pair">
                              <div><h4>Brand positioning</h4><p>{who.positioning || 'Add what this brand promises buyers.'}</p></div>
                              <div><h4>Why we watch them</h4><p>{who.why_watch || 'Add what you want to learn from this brand.'}</p></div>
                            </div>
                            <div className="row" style={{ gap: 12, marginTop: 8, fontSize: 12,
                                                          alignItems: 'center', flexWrap: 'wrap' }}>
                              {who.site
                                ? <a className="link" href={link(who.site)} target="_blank" rel="noreferrer noopener">{who.site}</a>
                                : <span className="muted">No website recorded — add one before scanning.</span>}
                              {who.source_url && (
                                <a className="link" href={link(who.source_url)} target="_blank" rel="noreferrer noopener">
                                  View source
                                </a>
                              )}
                              <span className="muted">
                                {cats.filter((k) => links.some((l) => l.competitor_id === who.competitor_id
                                  && l.category_id === k.category_id)).map((k) => k.name).join(', ') || 'no category'}
                              </span>
                            </div>
                            <div className="row" style={{ marginTop: 12 }}>
                              <button className="btn" onClick={() => startEdit(who)} disabled={working}>
                                Edit
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {['Overview','Their page'].includes(section) && (
                      <BrandView scans={scans} last={last} ads={theirAds} terms={terms} craft={craft} catalogue={catalogue}/>
                    )}
                    {['Overview','Their page'].includes(section) && (
                      <div className="card-body stack" style={{gap:10,borderBottom:'1px solid var(--line)'}}>
                        <div className="row wrap" style={{justifyContent:'space-between',gap:10}}>
                          <h3>AI insights</h3>
                          <button className="btn btn-primary btn-sm" onClick={analyze} disabled={working || !last}>
                            {busy === 'analysis' ? 'Analysing…' : report ? 'Regenerate insights' : 'Generate insights'}
                          </button>
                        </div>
                        {summary.map(line => <div className="small" key={line} style={{maxWidth:'75ch'}}>{line}</div>)}
                        {last ? <div className="muted small">
                          Based on the last successful scan · {when(last.fetched_at,true)} ·{' '}
                          <a className="link" href={link(last.url)} rel="noreferrer noopener" target="_blank">{last.url}</a>
                          <p>Generation sends page excerpts, terms and up to five recorded ad headlines to your configured AI provider. Usage charges may apply.</p>
                        </div> : <p>{who.site ? 'Read their site successfully to unlock recommendations.' : 'Add a website in Edit to start.'}</p>}
                        {report && <>
                          {report.items.map((x,i) => (
                            <article key={i} className="note plain stack" style={{gap:6}}>
                              <strong>{i+1}. {x.finding}</strong>
                              <div className="small muted">Evidence · {x.evidence}</div>
                              <div><strong>Test</strong> · {x.test}</div>
                              <div><strong>Measure</strong> · {x.metric}</div>
                            </article>
                          ))}
                          <div className="row wrap" style={{gap:8}}>
                            <button className="btn btn-sm" disabled={working || saved[last.scan_id]} onClick={saveReport}>
                              {saved[last.scan_id] ? 'Saved in Observations' : 'Save to Observations'}
                            </button>
                            <span className="small muted">{report.model} · Review before acting. Unsaved reports clear on refresh.</span>
                          </div>
                        </>}
                      </div>
                    )}
                    {section === 'Their page' && (
                      <div className="card-body">
                        {scans.length === 0 ? (
                          <Empty title="Not read yet"
                            hint="Reading their home page records the title, the headings and the words they use." />
                        ) : scans[0].error && !last ? (
                          /* A failed read and a page with nothing on it look identical in a
                             term count, and they are opposite findings. */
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
                            <div className="t-wrap" style={{ marginTop: 10 }}>
                              <table className="table">
                                <tbody>
                                  <tr><td className="muted" style={{ width: 130 }}>Title</td><td>{last?.title || '—'}</td></tr>
                                  <tr><td className="muted">Description</td><td>{last?.meta_description || '—'}</td></tr>
                                  <tr><td className="muted">H1</td><td>{last?.h1?.join(' · ') || '—'}</td></tr>
                                  <tr><td className="muted">H2</td><td>{last?.h2?.slice(0, 8).join(' · ') || '—'}</td></tr>
                                </tbody>
                              </table>
                            </div>
                            <div className="grid g2" style={{ marginTop: 14 }}>
                              <div>
                                <h4>What they are targeting</h4>
                                <p className="muted" style={{ fontSize: 12 }}>
                                  Words in the title, description and H1 — where a term is put on purpose.
                                </p>
                                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                                  {targets.length === 0
                                    ? <span className="muted">Nothing in those places.</span>
                                    : targets.map((t) => (
                                      <span key={t.term_id} className="chip">{t.term}
                                        <span className="muted" style={{ marginLeft: 5, fontSize: 10 }}>{t.placement}</span>
                                      </span>))}
                                </div>
                              </div>
                              <div>
                                <h4>Craft vocabulary</h4>
                                <p className="muted" style={{ fontSize: 12 }}>
                                  The weave, technique and stone words they use.
                                </p>
                                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                                  {craft.length === 0
                                    ? <span className="muted">No matching craft terms in this scan.</span>
                                    : [...new Set(craft.map((t) => t.term))].map((t) => (
                                      <span key={t} className="chip on">{t}</span>))}
                                </div>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {section === 'Their ads' && (
                      <div className="card-body">
                        <p className="muted">
                          The Ad Library only shows what is live today: the moment they switch an ad
                          off it leaves the library and its images expire. An ad not recorded while
                          it is up is gone, so this is a ledger rather than a view — and marking one
                          seen again is what builds the duration everything else rests on.
                        </p>

                        <div className="form-grid" style={{ marginTop: 10 }}>
                          <label className="field">Headline
                            <input value={ad.headline} disabled={working}
                              onChange={(e) => setAd({ ...ad, headline: e.target.value })} /></label>
                          <label className="field">Hook
                            <select value={ad.hook} disabled={working}
                              onChange={(e) => setAd({ ...ad, hook: e.target.value })}>
                              {HOOKS.map((h) => <option key={h}>{h}</option>)}
                            </select></label>
                          <label className="field">Format
                            <select value={ad.display_format} disabled={working}
                              onChange={(e) => setAd({ ...ad, display_format: e.target.value })}>
                              {FORMATS.map((f) => <option key={f}>{f}</option>)}
                            </select></label>
                          <label className="field">First seen
                            <input type="date" max={localDay()} value={ad.first_seen} disabled={working}
                              onChange={(e) => setAd({ ...ad, first_seen: e.target.value })} /></label>
                          <label className="field">Where it goes
                            <input value={ad.landing_url} placeholder="https://" disabled={working}
                              onChange={(e) => setAd({ ...ad, landing_url: e.target.value })} /></label>
                          <label className="field">Call to action
                            <input value={ad.cta} disabled={working}
                              onChange={(e) => setAd({ ...ad, cta: e.target.value })} /></label>
                        </div>
                        <div className="row" style={{ marginTop: 10 }}>
                          <button className="btn" onClick={addAd}
                            disabled={working || !ad.headline.trim()}>
                            {busy === 'ad' ? 'Saving…' : 'Record this ad'}
                          </button>
                        </div>

                        {theirAds.length === 0 ? (
                          <Empty title="No ads recorded for them yet"
                            hint="The library shows only what is live, so start with whatever is up now." />
                        ) : (
                          <div className="t-wrap" style={{ marginTop: 14 }}>
                            <table className="table">
                              <thead><tr>
                                <th>Hook</th><th>Headline</th><th>Format</th>
                                <th className="num">Days</th><th>Tier</th><th>Seen</th><th></th>
                              </tr></thead>
                              <tbody>
                                {theirAds.map((a) => (
                                  <tr key={a.ad_id}>
                                    <td className="muted">{a.hook || '—'}</td>
                                    <td>{a.headline}
                                      {a.landing_canonical && (
                                        <a className="link" href={link(a.landing_canonical)}
                                          target="_blank" rel="noreferrer noopener"
                                          style={{ marginLeft: 6, fontSize: 11 }}>offer</a>
                                      )}
                                    </td>
                                    <td className="muted">{a.display_format || '—'}</td>
                                    <td className="num">{a.duration_days}</td>
                                    <td><Badge>{a.tier}</Badge></td>
                                    <td className="muted" style={{ fontSize: 11 }}>
                                      {a.times_seen}× · {when(a.last_seen)}
                                    </td>
                                    <td>
                                      {a.still_running ? (
                                        <div className="row" style={{ gap: 4 }}>
                                          <button className="btn btn-sm" onClick={() => seenToday(a)}
                                            disabled={working || (a.last_seen === localDay() && a.times_seen > 0)}>Still up</button>
                                          <button className="btn btn-sm btn-ghost" onClick={() => stopped(a)}
                                            disabled={working}>Gone</button>
                                        </div>
                                      ) : <span className="muted" style={{ fontSize: 11 }}>stopped</span>}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}

                    {section === 'Catalogue' && (
                      <div className="card-body">
                        <p className="muted">
                          Up to 200 saved sitemap entries. A modification date may differ from a launch date.
                        </p>
                        {catalogue.length === 0 ? (
                          <Empty title="Catalogue not read yet"
                            hint="The page scanner reads one page. Catalogue entries require a separate sitemap import." />
                        ) : (
                          <>
                            {catalogue.length > limit && <button className="btn btn-sm" disabled={working} onClick={() => setLimit(limit+40)}>Show 40 more</button>}
                            <div className="row wrap" style={{ gap: 16, marginTop: 10 }}>
                              {['product', 'collection', 'journal', 'page'].map((k) => (
                                <div key={k} className="stat">
                                  <span className="label">{k}</span>
                                  <span className="value">{catalogue.filter((x) => x.kind === k).length}</span>
                                </div>
                              ))}
                            </div>
                            <div className="t-wrap" style={{ marginTop: 12 }}>
                              <table className="table">
                                <thead><tr><th>Kind</th><th>Title</th><th>Last modified</th></tr></thead>
                                <tbody>
                                  {catalogue.slice(0, limit).map((x) => (
                                    <tr key={x.entry_id}>
                                      <td className="muted">{x.kind}</td>
                                      <td><a className="link" href={link(x.url)} target="_blank"
                                        rel="noreferrer noopener">{x.title || x.url}</a></td>
                                      <td className="muted">{x.lastmod ? when(x.lastmod) : '—'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {section === 'Observations' && (
                      <div className="card-body">
                        <p className="muted">
                          Press, stockists, launches, price moves — and anything about their ads that
                          a column cannot hold. These carry the date you saw them, because nobody can
                          re-run an observation.
                        </p>
                        <div className="form-grid" style={{ marginTop: 10 }}>
                          <label className="field">Kind
                            <select value={note.kind} disabled={working}
                              onChange={(e) => setNote({ ...note, kind: e.target.value })}>
                              {NOTE_KINDS.map((k) => <option key={k}>{k}</option>)}
                            </select></label>
                          <label className="field">What you saw
                            <textarea rows={3} value={note.body} disabled={working}
                              onChange={(e) => setNote({ ...note, body: e.target.value })} /></label>
                          <label className="field">Link
                            <input value={note.source_url} placeholder="https://" disabled={working}
                              onChange={(e) => setNote({ ...note, source_url: e.target.value })} /></label>
                        </div>
                        <div className="row" style={{ marginTop: 10 }}>
                          <button className="btn" onClick={addNote}
                            disabled={working || !note.body.trim()}>
                            {busy === 'note' ? 'Saving…' : 'Record it'}
                          </button>
                        </div>
                        {notes.length === 0 ? (
                          <Empty title="Nothing recorded yet" hint="The first observation goes above." />
                        ) : (
                          <div className="t-wrap" style={{ marginTop: 12 }}>
                            <table className="table">
                              <thead><tr><th>Kind</th><th>Seen</th><th>What</th></tr></thead>
                              <tbody>
                                {notes.map((n) => (
                                  <tr key={n.note_id}>
                                    <td><Badge>{n.kind}</Badge></td>
                                    <td className="muted">{when(n.observed_on)}</td>
                                    <td style={{whiteSpace:'pre-wrap',lineHeight:1.65}}>{n.body}{' '}
                                      {n.source_url && (
                                        <a className="link" href={link(n.source_url)} target="_blank"
                                          rel="noreferrer noopener">link</a>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </Page>
  );
}
