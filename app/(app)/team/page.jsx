'use client';
import { Fragment, useState } from 'react';
import { useQuery, updateRow, sb } from '@/lib/db';
import { useSession, canManage } from '@/lib/session';
import { Page, Badge, Loading, ErrorNote, when, initials } from '@/components/ui';
import Icon from '@/components/Icon';

// Roles a person can hold. 'pending' is not offered: it is where an invited
// person lands before anyone decides, not something to assign. 'sales' used to
// be here and no longer exists -- leaving it in the dropdown meant offering a
// value the database now refuses.
const ROLES = ['owner', 'admin', 'manager', 'marketing', 'fulfilment', 'finance'];
const INVITABLE = ['manager', 'marketing', 'fulfilment', 'finance', 'admin'];

const WHAT = {
  owner: 'Everything, the money included, plus roles, settings and deleting records.',
  admin: 'Everything day to day, plus settings and deleting records.',
  manager: 'Catalogue, sales, fulfilment, marketing and messaging. Cannot see the money.',
  marketing: 'Campaigns, content and competitors. Reads the catalogue; no customers, no money.',
  fulfilment: 'Shipping and returns, and reads orders. Cannot change prices or campaigns.',
  finance: 'Expenses, payables and payments. Reads what it is accounting for, changes none of it.',
  pending: 'Invited, but nothing granted yet. Can sign in and see nothing until given a role.',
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
  const [link, setLink] = useState(null);
  const [open, setOpen] = useState(null);

  const q = useQuery(async (c) => {
    const [people, invited, defaults, overrides] = await Promise.all([
      c.from('profiles').select('*').order('created_at'),
      owner ? c.from('invites').select('*').order('created_at', { ascending: false }) : { data: [] },
      c.from('role_defaults').select('role,area,level'),
      c.from('member_overrides').select('user_id,area,level'),
    ]);
    for (const r of [people, invited, defaults, overrides]) if (r.error) throw r.error;
    return {
      people: people.data || [],
      invites: invited.data || [],
      defaults: defaults.data || [],
      overrides: overrides.data || [],
    };
  }, [owner]);

  async function changeRole(id, next) {
    setErr(''); setOk('');
    try { await updateRow('profiles', 'id', id, { role: next }); q.reload(); }
    catch (e) { setErr(e.message); }
  }

  async function invite(e) {
    e.preventDefault();
    setErr(''); setOk(''); setLink(null); setBusy(true);
    try {
      // The token is made inside Postgres and handed back once. It is not
      // stored anywhere in the browser.
      const { data, error } = await sb().rpc('new_invite', { p_email: email.trim(), p_role: role });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.token) throw new Error('No invitation came back.');
      const base = window.location.origin + (process.env.NEXT_PUBLIC_BASE_PATH || '');
      setLink({
        email: email.trim(),
        url: `${base}/login/?invite=${row.token}&email=${encodeURIComponent(email.trim())}`,
      });
      setEmail('');
      q.reload();
    } catch (e2) { setErr(e2.message || String(e2)); }
    setBusy(false);
  }

  async function revoke(id) {
    setErr(''); setOk('');
    try { await updateRow('invites', 'invite_id', id, { revoked_at: new Date().toISOString() }); q.reload(); }
    catch (e) { setErr(e.message); }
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
  const invites = (q.data?.invites || []).filter((i) => !i.accepted_at && !i.revoked_at
    && new Date(i.expires_at) > new Date());
  const defaultFor = (r, a) => (q.data?.defaults || []).find((d) => d.role === r && d.area === a)?.level || 'none';
  const overrideFor = (id, a) => (q.data?.overrides || []).find((o) => o.user_id === id && o.area === a)?.level || '';

  return (
    <Page title="Team &amp; roles"
      sub={`${people.length} ${people.length === 1 ? 'person' : 'people'}${invites.length ? `, ${invites.length} invited` : ''}`}>
      <ErrorNote error={q.error || err} />
      {ok && <div className="ok" style={{ marginBottom: 12 }}>{ok}</div>}

      {link && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-head"><h3>Invitation for {link.email}</h3></div>
          <div className="card-body stack">
            <p className="small muted">
              Send this link to them. It works once, for this address only, and expires in 14 days.
              Anyone who opens it can set up that account, so send it directly to the person.
            </p>
            <div className="row" style={{ gap: 8 }}>
              <input readOnly value={link.url} onFocus={(e) => e.target.select()} style={{ flex: 1 }} />
              <button className="btn btn-sm" type="button"
                onClick={() => { navigator.clipboard?.writeText(link.url); setOk('Link copied.'); }}>
                <Icon name="copy" /> Copy
              </button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setLink(null)}>Done</button>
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
                      <td>{manager && p.id !== user?.id ? (
                        <select value={p.role} onChange={(e) => changeRole(p.id, e.target.value)}
                          style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 12.5 }}>
                          {ROLES.concat(p.role === 'pending' ? ['pending'] : []).map((r) => <option key={r}>{r}</option>)}
                        </select>
                      ) : <Badge>{p.role}</Badge>}</td>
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

          {owner && invites.length > 0 && (
            <div className="card">
              <div className="card-head"><h3>Invited, not joined yet</h3></div>
              <div className="t-wrap"><table className="table">
                <thead><tr><th>Email</th><th>Role</th><th>Sent</th><th>Expires</th><th /></tr></thead>
                <tbody>{invites.map((i) => (
                  <tr key={i.invite_id}>
                    <td className="small">{i.email}</td>
                    <td><Badge>{i.role}</Badge></td>
                    <td className="small faint">{when(i.created_at)}</td>
                    <td className="small faint">{when(i.expires_at)}</td>
                    <td><button className="btn btn-ghost btn-sm" type="button"
                      onClick={() => revoke(i.invite_id)}>Revoke</button></td>
                  </tr>))}</tbody></table></div>
            </div>
          )}
        </div>

        <div className="stack">
          {owner && (
            <div className="card">
              <div className="card-head"><h3>Invite someone</h3></div>
              <form className="card-body stack" onSubmit={invite}>
                <div className="field"><label>Their email</label>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com" required />
                  <span className="hint">Only this address can use the invitation.</span></div>
                <div className="field"><label>Role</label>
                  <select value={role} onChange={(e) => setRole(e.target.value)}>
                    {INVITABLE.map((r) => <option key={r}>{r}</option>)}
                  </select>
                  <span className="hint">{WHAT[role]}</span></div>
                <button className="btn btn-primary" disabled={busy || !email.trim()}>
                  {busy ? 'Making the invitation…' : 'Create invitation'}
                </button>
              </form>
            </div>
          )}

          <div className="card">
            <div className="card-head"><h3>What each role can do</h3></div>
            <div className="card-body stack">
              {ROLES.map((r) => (
                <div key={r}><Badge>{r}</Badge>
                  <div className="small muted" style={{ marginTop: 4 }}>{WHAT[r]}</div></div>))}
              <div className="note small" style={{ marginTop: 6 }}>
                Nobody can create an account here without an invitation. An address that was
                never invited is refused by the database, not just by the sign-in page.
              </div>
            </div>
          </div>
        </div>
      </div>
    </Page>
  );
}
