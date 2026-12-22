'use client';
import { useEffect, useRef, useState } from 'react';
import { useQuery, sb } from '@/lib/db';
import { useSession, canManage } from '@/lib/session';
import { Page, Loading, ErrorNote, when, initials } from '@/components/ui';
import Icon from '@/components/Icon';

const STALE_MS = 6 * 3600 * 1000;

async function call(body) {
  const { data, error } = await sb().functions.invoke('connections', { body });
  if (error) {
    const said = await error.context?.json?.().catch(() => null);
    throw new Error(said?.error || error.message);
  }
  return data;
}

export default function Integrations() {
  const { profile } = useSession();
  const manager = canManage(profile?.role);
  const [about, setAbout] = useState(null);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [open, setOpen] = useState(null);
  const [ask, setAsk] = useState(null);
  const [busy, setBusy] = useState({});
  const [problem, setProblem] = useState({});
  const tested = useRef(false);

  const q = useQuery(async (c) => {
    const { data, error } = await c.from('integrations')
      .select('provider,slug,category,status,account_label,last_error,last_checked_at,expires_at').order('provider');
    if (error) throw error;
    return data || [];
  }, []);
  const rows = q.data || [];
  const working = (slug, v) => setBusy((b) => ({ ...b, [slug]: v }));

  async function loadAbout() {
    const d = await call({ action: 'list' });
    setAbout(d?.providers ? d : null);
    return d;
  }

  useEffect(() => {
    if (!manager) return;
    loadAbout().catch((e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manager]);

  // What a service said when it sent the owner back here.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.has('connected')) setOk('Signed in and working.');
    else if (p.has('failed')) setErr('The sign-in did not finish. The reason is shown on the service below, or try again.');
    if (p.has('connected') || p.has('failed')) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  // A green light should mean it works now, so anything not tested lately is
  // tested again when the page opens.
  useEffect(() => {
    if (tested.current || !about || !q.data) return;
    tested.current = true;
    const due = about.providers.filter((p) => {
      const r = q.data.find((x) => x.slug === p.slug);
      return p.configured && r && (r.status !== 'Connected' || !r.last_checked_at
        || Date.now() - new Date(r.last_checked_at) > STALE_MS);
    });
    if (due.length) Promise.all(due.map((p) => run(p.slug, { action: 'test' }, true))).then(() => q.reload());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [about, q.data]);

  async function run(slug, body, quiet = false) {
    working(slug, body.action);
    setProblem((x) => ({ ...x, [slug]: '' }));
    if (!quiet) { setErr(''); setOk(''); }
    let done = null;
    try {
      const d = await call({ slug, ...body });
      if (d?.url) { window.location.assign(d.url); return d; }
      if (d?.error) setProblem((x) => ({ ...x, [slug]: d.error }));
      done = d;
    } catch (e) { setProblem((x) => ({ ...x, [slug]: e.message })); }
    working(slug, '');
    if (!quiet) { q.reload(); loadAbout().catch(() => {}); }
    return done;
  }

  async function save(e, p) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(p.fields.map((f) => [f.name, new FormData(form).get(f.name)]));
    const d = await run(p.slug, { action: 'save', values });
    if (d?.ok && !d.url) { setOpen(null); setOk(`${p.name} is connected and working.`); }
  }

  // Split by whether the CRM relies on a service, so a missing one that matters
  // is not lost among those that do not yet.
  const usable = (r) => about?.providers.find((p) => p.slug === r.slug)?.ready;
  const groups = (about
    ? [['Used by the CRM', rows.filter(usable)], ['Ready to connect, not used yet', rows.filter((r) => !usable(r))]]
    : [['Services', rows]]).filter(([, l]) => l.length);
  const on = rows.filter((r) => r.status === 'Connected').length;
  const bad = rows.filter((r) => r.status === 'Error').length;

  return (
    <Page title="Integrations"
      sub={q.data ? `${on} connected${bad ? `, ${bad} need${bad === 1 ? 's' : ''} attention` : ''}` : 'The outside services this workspace talks to.'}>
      <ErrorNote error={q.error || err} />
      {ok && <div className="ok">{ok}</div>}
      {profile && !manager && <div className="note" style={{ marginBottom: 16 }}>Only an owner can connect a service.</div>}
      {q.loading && !q.data ? <Loading /> : (
        <div className="stack">
          {groups.map(([cat, list]) => (
            <section key={cat} aria-label={cat}>
              <h3 style={{ margin: '6px 0 10px' }}>{cat}</h3>
              <div className="conn-grid">
                {list.map((r) => (
                  <Tile key={r.slug || r.provider} r={r} p={about?.providers.find((x) => x.slug === r.slug)}
                    editable={Boolean(about?.can_edit)} back={about?.return_address}
                    busy={busy[r.slug]} problem={problem[r.slug]}
                    open={open === r.slug} setOpen={(v) => setOpen(v ? r.slug : null)}
                    ask={ask === r.slug} setAsk={(v) => setAsk(v ? r.slug : null)}
                    run={run} save={save} />))}
              </div>
            </section>))}
        </div>
      )}
    </Page>
  );
}

function Tile({ r, p, editable, back, busy, problem, open, setOpen, ask, setAsk, run, save }) {
  const [copied, setCopied] = useState(false);
  const on = r.status === 'Connected';
  const bad = r.status === 'Error';
  const testing = busy === 'test';
  const state = testing ? ['Testing…', 'b-blue'] : on ? ['Connected', 'b-green']
    : bad ? ['Not working', 'b-red'] : ['Not connected', ''];
  const service = p?.sign_in;
  const said = problem || (bad ? r.last_error : '');

  return (
    <div className={`conn ${on ? 'is-on' : ''} ${bad ? 'is-bad' : ''} ${open ? 'is-open' : ''}`} data-conn={r.slug}>
      <div className="conn-top">
        <div className="avatar" aria-hidden="true">{initials(r.provider)}</div>
        <div className="conn-name">{r.provider}<div className="small faint">{r.category}</div></div>
        <span className={`badge conn-state ${state[1]}`} role="status">{state[0]}</span>
      </div>
      {p && <div className="small muted">{p.used}</div>}
      {on && <div className="small">
        {r.account_label}
        <span className="faint"> · tested {when(r.last_checked_at, true)}</span>
        {r.expires_at && <div className="faint">Sign in again before {when(r.expires_at)}</div>}
        {p?.from_dashboard && <div className="faint">Using the key from your Supabase dashboard</div>}
      </div>}
      {said && !open && <div className="small" style={{ color: 'var(--neg)' }} role="alert">{said}</div>}

      {p && !open && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {ask ? (<>
            <span className="small">The CRM will stop using {r.provider}.</span>
            <button className="btn btn-danger btn-sm" type="button" disabled={Boolean(busy)}
              onClick={() => { setAsk(false); run(p.slug, { action: 'disconnect' }); }}>Yes, disconnect</button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAsk(false)}>Cancel</button>
          </>) : (<>
            {editable && service && p.set_up && (
              <button className={`btn btn-sm ${on ? '' : 'btn-primary'}`} type="button" disabled={Boolean(busy)}
                onClick={() => run(p.slug, { action: 'start' })}>
                {busy === 'start' ? 'Opening…' : on ? 'Sign in again' : `Sign in with ${service}`}</button>)}
            {editable && (!service || !p.set_up) && (
              <button className={`btn btn-sm ${on ? '' : 'btn-primary'}`} type="button" disabled={Boolean(busy)}
                onClick={() => {
                  // One click: the service's own page opens, and the box to
                  // paste into is waiting here when they come back.
                  window.open(p.link, '_blank', 'noopener,noreferrer');
                  setOpen(true);
                }}>{on || p.configured ? 'Replace key' : 'Connect'} <span aria-hidden="true">↗</span></button>)}
            {p.configured && <button className="btn btn-sm" type="button" disabled={Boolean(busy)}
              onClick={() => run(p.slug, { action: 'test' })}>Test</button>}
            {editable && service && p.set_up && (
              <button className="btn btn-ghost btn-sm" type="button" disabled={Boolean(busy)}
                onClick={() => setOpen(true)}>App details</button>)}
            {editable && (p.configured || (service && p.set_up)) && !p.from_dashboard && (
              <button className="btn btn-ghost btn-sm" type="button" disabled={Boolean(busy)}
                onClick={() => setAsk(true)}>Disconnect</button>)}
          </>)}
        </div>)}

      {p && open && (
        <form className="stack conn-form" onSubmit={(e) => save(e, p)} autoComplete="off">
          {service && <strong className="small">One-time setup, then you just sign in</strong>}
          <ol className="conn-steps">{p.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <div><a className="btn btn-sm" href={p.link} target="_blank" rel="noopener noreferrer">{p.link_label} <span aria-hidden="true">↗</span></a></div>
          {service && (
            <div className="field"><label>Return address</label>
              <div className="row" style={{ gap: 8 }}>
                <input readOnly aria-label="Return address" value={back || ''} onFocus={(e) => e.target.select()} style={{ flex: 1 }} />
                <button className="btn btn-sm" type="button" onClick={async () => {
                  try { await navigator.clipboard.writeText(back); setCopied(true); } catch { setCopied(false); }
                }}><Icon name="copy" /> {copied ? 'Copied' : 'Copy'}</button>
              </div></div>)}
          {p.fields.map((f, i) => (
            <div className="field" key={f.name}><label htmlFor={f.name}>{f.label}</label>
              <input id={f.name} name={f.name} type={f.secret ? 'password' : 'text'} required autoFocus={i === 0}
                autoComplete={f.secret ? 'new-password' : 'off'} spellCheck={false} />
              {f.hint && <span className="hint">{f.hint}</span>}</div>))}
          {said && <div className="err" role="alert" style={{ marginBottom: 0 }}>{said}</div>}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-primary btn-sm" disabled={Boolean(busy)}>
              {busy ? (service ? 'Opening…' : 'Testing…') : service ? `Save and sign in with ${service}` : 'Connect'}</button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setOpen(false)}>Cancel</button>
          </div>
          <span className="hint">{service ? '' : 'Tested before it is saved. '}Stored encrypted, and never shown again.</span>
        </form>)}
    </div>
  );
}
