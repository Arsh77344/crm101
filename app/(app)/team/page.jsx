'use client';
import { Fragment, useState } from 'react';
import { useQuery, updateRow, sb } from '@/lib/db';
import { useSession, canManage } from '@/lib/session';
import { Page, Badge, Loading, ErrorNote, when, initials } from '@/components/ui';
import Icon from '@/components/Icon';

// Roles a person can hold. 'pending' reaches nothing, so it is also how you
// take somebody's access away without deleting them.
const ROLES = ['owner', 'admin', 'manager', 'marketing', 'fulfilment', 'finance', 'pending'];
const INVITABLE = ['manager', 'marketing', 'fulfilment', 'finance'];
const nameOf = (r) => (r === 'pending' ? 'no access' : r);

const WHAT = {
  owner: 'Everything, the money included, plus roles, settings and deleting records.',
  admin: 'Everything day to day, plus settings and deleting records.',
  manager: 'Catalogue, sales, fulfilment, marketing and messaging. Cannot see the money.',
  marketing: 'Campaigns, content and competitors. Reads the catalogue; no customers, no money.',
  fulfilment: 'Shipping and returns, and reads orders. Cannot change prices or campaigns.',
  finance: 'Expenses, payables and payments. Reads what it is accounting for, changes none of it.',
  pending: 'Can sign in but reaches nothing. Use it to switch somebody off.',
};

// The eight areas, in the order the menu uses them.
const AREAS = [
  ['catalogue', 'Catalogue'], ['sales', 'Sales'], ['fulfilment', 'Fulfilment'],
  ['marketing', 'Marketing'], ['measurement', 'Measurement'], ['messaging', 'Messaging'],
  ['money', 'Money'], ['workspace', 'Workspace'],
];
const LEVELS = [['', 'Role default'], ['none', 'No access'], ['read', 'Read only'], ['write', 'Can change']];

export default function Team() {
  const { user, profile } = useSession();
  const manager = canManage(profile?.role);
  const owner = profile?.role === 'owner' || profile?.role === 'admin';
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('manager');
  const [made, setMade] = useState(null);
  const [open, setOpen] = useState(null);
  const [ask, setAsk] = useState(null);

  const q = useQuery(async (c) => {
    const [people, defaults, overrides] = await Promise.all([
      c.from('profiles').select('*').order('created_at'),
      c.from('role_defaults').select('role,area,level'),
      c.from('member_overrides').select('user_id,area,level'),
    ]);
    for (const r of [people, defaults, overrides]) if (r.error) throw r.error;
    return {
      people: people.data || [],
      defaults: defaults.data || [],
      overrides: overrides.data || [],
    };
  }, []);

  async function changeRole(id, next) {
    setErr(''); setOk('');
    try { await updateRow('profiles', 'id', id, { role: next }); q.reload(); }
    catch (e) { setErr(e.message); }
  }

  // The account is made on the server, which hands the password back once.
  async function access(body) {
    setErr(''); setOk(''); setMade(null); setBusy(true);
    try {
      const { data, error } = await sb().functions.invoke('team-access', { body });
      if (error) {
        const said = await error.context?.json?.().catch(() => null);
        throw new Error(said?.error || error.message);
      }
      if (!data?.password) throw new Error(data?.error || 'No password came back.');
      setMade({ ...data, fresh: body.action === 'create' });
      setAsk(null);
      if (body.action === 'create') setEmail('');
      q.reload();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e2) { setErr(e2.message || String(e2)); }
    setBusy(false);
  }

  const signInUrl = () => `${window.location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/login/`;
  const message = (m) => `Your workspace account is ready.\n\nSign in: ${signInUrl()}\nEmail: ${m.email}\nTemporary password: ${m.password}\n\nPlease choose your own password in Settings after you sign in.`;

  async function copy(text, said) {
    try { await navigator.clipboard.writeText(text); setErr(''); setOk(said); }
    catch { setErr('Copying was blocked. Select the text and copy it by hand.'); }
  }

  async function setOverride(userId, area, level) {
    setErr(''); setOk('');
    try {
      const c = sb();
      if (!level) {
        const { error } = await c.from('member_overrides').delete().eq('user_id', userId).eq('area', area);
        if (error) throw error;
      } else {
        const { error } = await c.from('member_overrides')
          .upsert({ user_id: userId, area, level, set_by: user?.id }, { onConflict: 'user_id,area' });
        if (error) throw error;
      }
      q.reload();
    } catch (e2) { setErr(e2.message || String(e2)); }
  }

  const people = q.data?.people || [];
  const defaultFor = (r, a) => (q.data?.defaults || []).find((d) => d.role === r && d.area === a)?.level || 'none';
  const overrideFor = (id, a) => (q.data?.overrides || []).find((o) => o.user_id === id && o.area === a)?.level || '';

  return (
    <Page title="Team &amp; roles"
      sub={`${people.length} ${people.length === 1 ? 'person' : 'people'} in this workspace`}>
      <ErrorNote error={q.error || err} />
      {ok && <div className="ok" style={{ marginBottom: 12 }}>{ok}</div>}

      {made && (
        <div className="card" style={{ marginBottom: 14 }} data-made>
          <div className="card-head"><h3>{made.fresh ? 'Account ready' : 'New password'} for {made.email}</h3></div>
          <div className="card-body stack">
            <div className="field" style={{ margin: 0 }}><label>Temporary password</label>
              <input readOnly aria-label="Temporary password" value={made.password} onFocus={(e) => e.target.select()} />
              <span className="hint">Shown once. If it is lost, open Access beside their name and choose New password.</span></div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary btn-sm" type="button"
                onClick={() => copy(message(made), 'Message copied. Paste it to them directly.')}>
                <Icon name="copy" /> Copy message to send
              </button>
              <button className="btn btn-sm" type="button"
                onClick={() => copy(made.password, 'Password copied.')}>Copy password only</button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setMade(null)}>Done</button>
            </div>
          </div>
        </div>
      )}

      <div className="grid" style={{ gridTemplateColumns: '1fr 320px' }}>
        <div className="stack">
          <div className="card">
            <div className="card-head"><h3>People</h3></div>
            {q.loading ? <Loading /> : (
              <div className="t-wrap"><table className="table">
                <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th><th /></tr></thead>
                <tbody>{people.map((p) => (
                  // Fragment carries the key: a person is two rows when their
                  // access panel is open, and a keyless wrapper is what React
                  // warns about in the console rather than at build time.
                  <Fragment key={p.id}>
                    <tr>
                      <td><div className="row" style={{ gap: 8 }}>
                        <div className="avatar">{initials(p.full_name || p.email)}</div>
                        <div>
                          <div>{p.full_name || '—'}{p.id === user?.id && <span className="small faint"> · you</span>}</div>
                          {p.phone && <div className="small faint">{p.phone}</div>}
                        </div></div></td>
                      <td className="small">{p.email}</td>
                      <td>{manager && p.id !== user?.id && (p.role !== 'owner' || profile?.role === 'owner') ? (
                        <select value={p.role} onChange={(e) => changeRole(p.id, e.target.value)}
                          style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 12.5 }}>
                          {ROLES.filter((r) => r !== 'owner' || profile?.role === 'owner').map((r) => <option key={r} value={r}>{nameOf(r)}</option>)}
                        </select>
                      ) : <Badge>{nameOf(p.role)}</Badge>}</td>
                      <td className="small faint">{when(p.created_at)}</td>
                      <td>{owner && (
                        <button className="btn btn-ghost btn-sm" type="button"
                          onClick={() => setOpen(open === p.id ? null : p.id)}>
                          {open === p.id ? 'Hide' : 'Access'}
                        </button>)}</td>
                    </tr>
                    {open === p.id && (
                      <tr>
                        <td colSpan={5} style={{ background: 'var(--bg)' }}>
                          <div className="stack" style={{ padding: '10px 2px' }}>
                            {p.id !== user?.id && p.role !== 'owner'
                              && (p.role !== 'admin' || profile?.role === 'owner') && (
                              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                                {ask === p.id ? (<>
                                  <span className="small">Their current password will stop working.</span>
                                  <button className="btn btn-sm" type="button" disabled={busy}
                                    onClick={() => access({ action: 'reset', user_id: p.id })}>
                                    {busy ? 'Working…' : 'Make a new password'}</button>
                                  <button className="btn btn-ghost btn-sm" type="button"
                                    onClick={() => setAsk(null)}>Cancel</button>
                                </>) : (
                                  <button className="btn btn-sm" type="button"
                                    onClick={() => setAsk(p.id)}>New password</button>)}
                              </div>)}
                            <p className="small muted" style={{ margin: 0 }}>
                              {p.role === 'owner' || p.role === 'admin'
                                ? 'Owners and admins reach everything whatever is set here. This is deliberate, so nobody can be locked out of their own workspace.'
                                : `What ${p.full_name || p.email} can reach. Leave an area on the role default unless there is a reason not to.`}
                            </p>
                            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 8 }}>
                              {AREAS.map(([area, label]) => {
                                const def = defaultFor(p.role, area);
                                const ov = overrideFor(p.id, area);
                                return (
                                  <div key={area} className="field" style={{ margin: 0 }}>
                                    <label>{label}</label>
                                    <select value={ov}
                                      disabled={p.role === 'owner' || p.role === 'admin'}
                                      onChange={(e) => setOverride(p.id, area, e.target.value)}>
                                      {LEVELS.map(([v, l]) => (
                                        <option key={v} value={v}>{v === '' ? `${l} (${def})` : l}</option>
                                      ))}
                                    </select>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}</tbody></table></div>
            )}
          </div>
        </div>

        <div className="stack">
          {owner && (
            <div className="card">
              <div className="card-head"><h3>Add someone</h3></div>
              <form className="card-body stack" onSubmit={(e) => { e.preventDefault(); access({ action: 'create', email: email.trim(), role }); }}>
                <div className="field"><label>Their email</label>
                  <input type="email" aria-label="Their email" value={email} onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com" required />
                  <span className="hint">This becomes their sign-in.</span></div>
                <div className="field"><label>Role</label>
                  <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
                    {(profile?.role === 'owner' ? [...INVITABLE, 'admin'] : INVITABLE).map((r) => <option key={r}>{r}</option>)}
                  </select>
                  <span className="hint">{WHAT[role]}</span></div>
                <button className="btn btn-primary" disabled={busy || !email.trim()}>
                  {busy ? 'Creating…' : 'Create account'}
                </button>
              </form>
            </div>
          )}

          <div className="card">
            <div className="card-head"><h3>What each role can do</h3></div>
            <div className="card-body stack">
              {ROLES.map((r) => (
                <div key={r}><Badge>{nameOf(r)}</Badge>
                  <div className="small muted" style={{ marginTop: 4 }}>{WHAT[r]}</div></div>))}
              <div className="note small" style={{ marginTop: 6 }}>
                Only people you add here can have an account.
              </div>
            </div>
          </div>
        </div>
      </div>
    </Page>
  );
}
