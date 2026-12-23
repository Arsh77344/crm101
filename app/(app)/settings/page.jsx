'use client';
import { allRows, localDate } from '@/lib/reliability.mjs';
import { useState } from 'react';
import * as XLSX from 'xlsx';
import { useQuery, updateRow, sb } from '@/lib/db';
import { useSession, canManage } from '@/lib/session';
import TwoFactor from '@/components/TwoFactor';
import { Page, Loading, ErrorNote } from '@/components/ui';

const LABELS = {
  brand_name: ['Brand name', 'The name everything is written in the voice of.'],
  brand_sells: ['What it sells', 'One line. The AI never invents beyond this.'],
  brand_audience: ['Who buys it', 'Who you are writing to.'],
  brand_voice: ['How it writes', 'The rules every description and caption follows.'],
  brand_tagline: ['Tagline', ''],
  storefront_url: ['Storefront address', ''],
  default_currency: ['Default currency', ''],
  whatsapp_number: ['WhatsApp number', 'With country code, digits only. Used for click-to-WhatsApp links.'],
  ga4_property_id: ['GA4 property ID', 'Numbers only, from GA4 Admin → Property settings.'],
  looker_embed_url: ['Looker Studio embed link', 'Optional. A report built on GA4 can be shown inside this site.'],
  guard_quiet_start: ['Quiet hours start', 'No marketing messages after this hour (24h clock).'],
  guard_quiet_end: ['Quiet hours end', 'Messages may resume from this hour.'],
  guard_max_marketing_per_week: ['Marketing messages per person per week', 'A hard cap.'],
  guard_min_hours_between: ['Minimum hours between messages', ''],
};

const GROUPS = [
  ['The brand', ['brand_name', 'brand_sells', 'brand_audience', 'brand_voice', 'brand_tagline',
    'storefront_url', 'default_currency']],
  ['Messaging', ['whatsapp_number', 'guard_quiet_start', 'guard_quiet_end',
    'guard_max_marketing_per_week', 'guard_min_hours_between']],
  ['Analytics', ['ga4_property_id', 'looker_embed_url']],
];

export default function Settings() {
  const { user, profile } = useSession();
  const manager = canManage(profile?.role);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [meMsg, setMeMsg] = useState('');
  const [dumping, setDumping] = useState('');

  const TABLES = ['products', 'product_images', 'contacts', 'companies', 'contact_companies',
    'orders', 'order_items', 'payments', 'shipments', 'returns', 'opportunities', 'activities',
    'campaigns', 'campaign_members', 'campaign_posts', 'marketing_permissions',
    'suppliers', 'supplier_orders', 'expenses', 'stock_moves', 'tasks', 'automations',
    'showrooms', 'showroom_products', 'launch_jobs', 'settings'];

  async function exportEverything() {
    setDumping('Working…'); setErr('');
    try {
      const wb = XLSX.utils.book_new();
      for (const t of TABLES) {
        setDumping(`Reading ${t}…`);
        let data;
        try {
          const sample = await sb().from(t).select('*').limit(1);
          if (sample.error) throw sample.error;
          const columns = Object.keys(sample.data?.[0] || {});
          const order = columns.filter(k => k === 'id' || k.endsWith('_id') || k === 'setting_key');
          data = await allRows(() => {
            let query = sb().from(t).select('*',{count:'exact'});
            for (const key of order.length ? order : columns.slice(0,1)) query = query.order(key);
            return query;
          });
        }
        catch (e) { throw new Error('Export stopped at ' + t + '. ' + e.message); }
        const ws = XLSX.utils.json_to_sheet(data || []);
        XLSX.utils.book_append_sheet(wb, ws, t.slice(0, 31));
      }
      XLSX.writeFile(wb, `commerce-os-backup-${localDate()}.xlsx`);
      setDumping('');
    } catch (e2) { setErr(e2.message || String(e2)); setDumping(''); }
  }
  const q = useQuery(async (c) => {
    const { data, error } = await c.from('settings').select('*').order('setting_key');
    if (error) throw error;
    return data || [];
  }, []);

  async function save(e, key) {
    e.preventDefault();
    const value = new FormData(e.target).get('setting_value');
    try { await updateRow('settings', 'setting_key', key, { setting_value: value }); setSaved(key); q.reload(); }
    catch (e2) { setErr(e2.message); }
  }

  async function changePassword(e) {
    e.preventDefault();
    setPwMsg('');
    const form = new FormData(e.target);
    const next = form.get('password');
    if (String(next).length < 8) { setPwMsg('Use at least 8 characters.'); return; }
    if (next !== form.get('confirm')) { setPwMsg('The two passwords do not match.'); return; }
    const { error } = await sb().auth.updateUser({ password: next, data: { temp_password: false } });
    setPwMsg(error ? error.message : 'Password changed. It applies from your next sign-in.');
    if (!error) e.target.reset();
  }

  async function saveMe(e) {
    e.preventDefault();
    setMeMsg('');
    const form = new FormData(e.target);
    try {
      await updateRow('profiles', 'id', user.id, { full_name: form.get('full_name'), phone: form.get('phone') });
      setMeMsg('Saved.');
    } catch (e2) { setMeMsg(e2.message); }
  }

  return (
    <Page title="Settings" sub="Brand details used across listings, showrooms and campaigns.">
      <ErrorNote error={q.error || err} />
      {!manager && <div className="note warn" style={{ marginBottom: 16 }}>Only an Owner or Admin can change settings.</div>}
      <div className="note" style={{ marginBottom: 16 }}>
        The brand fields below are what the AI writes from. Nothing is hard coded, and it is told never to
        invent a fact that is not here or in the photos. Fill these in before generating anything.
      </div>

      <div className="grid g2">
        <div className="stack">
          {q.loading ? <Loading /> : GROUPS.map(([group, keys]) => (
            <div className="card" key={group}>
              <div className="card-head"><h3>{group}</h3></div>
              <div className="card-body stack">
                {keys.map((key) => {
                  const row = (q.data || []).find((x) => x.setting_key === key);
                  if (!row) return null;
                  const [label, hint] = LABELS[key] || [key, ''];
                  const long = ['brand_voice', 'brand_sells', 'brand_audience'].includes(key);
                  return (
                    <form key={key} className="field" style={{ marginBottom: 0 }} onSubmit={(e) => save(e, key)}>
                      <label htmlFor={`setting-${key}`}>{label}</label>
                      {long ? (
                        <>
                          <textarea id={`setting-${key}`} name="setting_value" defaultValue={row.setting_value || ''} disabled={!manager}
                            style={{ minHeight: key === 'brand_voice' ? 92 : 56 }} />
                          {manager && <button className="btn btn-sm" style={{ alignSelf: 'flex-start', marginTop: 5 }}>
                            {saved === key ? 'Saved' : 'Save'}</button>}
                        </>
                      ) : (
                        <div className="row" style={{ gap: 8 }}>
                          <input id={`setting-${key}`} name="setting_value" defaultValue={row.setting_value || ''} disabled={!manager} />
                          {manager && <button className="btn btn-sm">{saved === key ? 'Saved' : 'Save'}</button>}
                        </div>)}
                      {hint && <span className="hint">{hint}</span>}
                    </form>);
                })}
              </div>
            </div>))}
        </div>
        <div className="stack">
        <TwoFactor />
        <div className="card">
          <div className="card-head"><h3>Your account</h3></div>
          <div className="card-body stack" style={{ gap: 8 }}>
            <div className="row"><span className="muted small">Signed in as</span><span className="spacer" />{user?.email}</div>
            <div className="row"><span className="muted small">Role</span><span className="spacer" />
              <span style={{ textTransform: 'capitalize' }}>{profile?.role}</span></div>
            <div className="small faint" style={{ marginTop: 6 }}>
              Switch between light and dark from the top of the sidebar.
            </div>
          </div>
          <div className="card-foot">
            <div className="small muted" style={{ marginBottom: 7 }}>
              Download an Excel workbook of core records visible to your role. The export stops if a table cannot be read.
            </div>
            <button className="btn btn-sm" onClick={exportEverything} disabled={Boolean(dumping)}>
              {dumping || 'Export 26 core tables'}
            </button>
          </div>
          <form className="card-foot" onSubmit={saveMe}>
            <div className="field"><label htmlFor="profile-full_name">Your name</label>
              <input id="profile-full_name" name="full_name" defaultValue={profile?.full_name || ''} autoComplete="name" required /></div>
            <div className="field"><label htmlFor="profile-phone">Phone</label>
              <input id="profile-phone" name="phone" type="tel" defaultValue={profile?.phone || ''} autoComplete="tel" /></div>
            <button className="btn btn-sm">Save details</button>
            {meMsg && <div className="small" style={{ marginTop: 8 }}>{meMsg}</div>}
          </form>
          <form id="password" className="card-foot" onSubmit={changePassword}>
            <div className="field"><label htmlFor="profile-password">New password</label>
              <input id="profile-password" name="password" type="password" minLength={8} autoComplete="new-password" required /></div>
            <div className="field"><label htmlFor="profile-confirm">Confirm new password</label>
              <input id="profile-confirm" name="confirm" type="password" minLength={8} autoComplete="new-password" required /></div>
            <button className="btn btn-primary btn-sm">Change password</button>
            {pwMsg && <div className="small" style={{ marginTop: 8 }}>{pwMsg}</div>}
          </form>
        </div>
        </div>
      </div>
    </Page>
  );
}
