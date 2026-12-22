'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, sb } from '@/lib/db';
import { useSession, canManage } from '@/lib/session';
import { Page, Stat, Empty, Loading, ErrorNote, when, pct } from '@/components/ui';
import { Trend } from '@/components/Charts';
import { adView, igView } from '@/lib/metaStats.mjs';

const n = (v) => (v === null || v === undefined ? '—' : Math.round(Number(v)).toLocaleString('en-IN'));
const cash = (v, cur, dp = 0) => (v === null || v === undefined ? '—'
  : new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur || 'INR', maximumFractionDigits: dp, minimumFractionDigits: dp }).format(v));
const times = (v) => (v === null ? '—' : `${v.toFixed(1)}×`);
const POST_SORT = [['reach', 'Reach'], ['views', 'Views'], ['likes', 'Likes'], ['saves', 'Saves'], ['shares', 'Shares'], ['posted_at', 'Newest']];

export default function Meta() {
  const { profile } = useSession();
  const manager = canManage(profile?.role);
  const [days, setDays] = useState(30);
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const tried = useRef(false);

  const q = useQuery(async (c) => {
    // Supabase returns at most 1,000 rows a time, and ninety days of campaigns
    // is easily more. Reading one page would understate the spend.
    const all = [];
    const from = new Date(Date.now() - 181 * 864e5).toISOString().slice(0, 10);
    for (let i = 0; ; i += 1000) {
      const { data, error } = await c.from('meta_ad_days').select('*').gte('day', from)
        .order('day').order('campaign_id').range(i, i + 999);
      if (error) throw error;
      all.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    const [ig, posts, snaps, conn] = await Promise.all([
      c.from('meta_ig_days').select('*').gte('day', from).order('day'),
      c.from('meta_posts').select('*').order('posted_at', { ascending: false }).limit(100),
      c.from('meta_snapshots').select('key,data,taken_at'),
      c.from('integrations').select('slug,status').eq('slug', 'meta'),
    ]);
    for (const r of [ig, posts, snaps, conn]) if (r.error) throw r.error;
    const s = Object.fromEntries((snaps.data || []).map((x) => [x.key, x]));
    return { ads: all, ig: ig.data || [], posts: posts.data || [], snaps: s, status: conn.data?.[0]?.status };
  }, []);

  async function refresh() {
    setBusy(true); setErr('');
    try {
      const { data, error } = await sb().functions.invoke('meta-sync', { body: {} });
      if (error) {
        const said = await error.context?.json?.().catch(() => null);
        throw new Error(said?.error || error.message);
      }
      if (data?.error) throw new Error(data.error);
      q.reload();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }

  const synced = q.data?.snaps.sync?.taken_at;
  const connected = q.data?.status === 'Connected';
  // First visit after connecting: fetch at once instead of waiting for morning.
  useEffect(() => {
    if (!q.data || !manager || tried.current || !connected || synced) return;
    tried.current = true;
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data, manager]);

  if (q.loading && !q.data) return <Page title="Facebook & Instagram"><Loading /></Page>;
  if (q.error) return <Page title="Facebook & Instagram"><ErrorNote error={q.error} /><button className="btn" onClick={q.reload}>Retry</button></Page>;

  const { snaps, status } = q.data;
  if (!synced) {
    return (
      <Page title="Facebook & Instagram" sub="Your ads and your Instagram account, side by side.">
        <ErrorNote error={err} />
        {connected ? <Empty title={busy ? 'Fetching your numbers…' : 'No numbers yet'} hint={busy
          ? 'The first time reads up to 90 days, so it can take a minute or two.' : 'They arrive every morning.'}>
          {!busy && manager && <button className="btn btn-primary" onClick={refresh}>Fetch them now</button>}</Empty>
          : <Empty title="Connect Facebook first" hint="Sign in once and your ad and Instagram numbers appear here every morning. This page only reads; it cannot post or spend.">
            {manager ? <Link className="btn btn-primary" href="/integrations">Go to Integrations</Link> : 'Ask an owner to connect it.'}</Empty>}
      </Page>);
  }

  const report = snaps.sync.data || {};
  const accounts = snaps.ads?.data?.accounts || [];
  const spent = (id) => q.data.ads.filter((r) => r.account_id === id).reduce((s, r) => s + Number(r.spend || 0), 0);
  const acc = accounts.find((a) => a.id === account) || [...accounts].sort((a, b) => spent(b.id) - spent(a.id))[0];
  const ig = snaps.instagram?.data || {};

  return (
    <Page title="Facebook & Instagram" sub={`Updated ${when(synced, true)}`}
      actions={<>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
          <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
        </select>
        {manager && <button className="btn" onClick={refresh} disabled={busy}>{busy ? 'Refreshing…' : 'Refresh'}</button>}
      </>}>
      <ErrorNote error={err} />
      {status === 'Error' && <div className="note warn" style={{ marginBottom: 14 }}>
        Facebook has ended the sign-in, so these numbers have stopped updating. <Link className="link" href="/integrations">Sign in again</Link></div>}
      <div className="stack" style={{ gap: 22 }}>
        <Ads acc={acc} accounts={accounts} pick={setAccount} rows={q.data.ads} days={days} problem={report.ads} />
        <Instagram ig={ig} rows={q.data.ig} posts={q.data.posts} days={days} problem={report.instagram} />
      </div>
    </Page>
  );
}

function Ads({ acc, accounts, pick, rows, days, problem }) {
  const v = acc ? adView(rows, acc.id, days) : null;
  const cur = acc?.currency;
  const vs = (k) => (v?.before ? pct(v.now[k], v.before[k]) : null);
  const spend = vs('spend'); const clicks = vs('clicks');
  return (
    <section aria-label="Ads" className="stack">
      <div className="row wrap" style={{ gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Ads</h2>
        {accounts.length > 1 && <select value={acc.id} onChange={(e) => pick(e.target.value)} aria-label="Ad account">
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
      </div>
      {problem && <div className="note warn">{problem}</div>}
      {!acc ? (!problem && <div className="card"><Empty title="No ad account" hint="The Facebook account you signed in with does not have one." /></div>)
        : !v.now.impressions ? <div className="card"><Empty title="No ads ran in this period" hint="Try a longer period, or come back once an ad is running." /></div>
          : (<>
            <div className="kpi-row">
              <Stat label="Spent" value={cash(v.now.spend, cur)} delta={spend?.text} />
              <Stat label="People reached" value={n(acc.reach?.[days])} />
              <Stat label="Link clicks" value={n(v.now.clicks)} delta={clicks?.text} tone={clicks?.tone} />
              <Stat label="Cost per click" value={cash(v.now.cpc, cur, 2)} />
              <Stat label="Purchases" value={n(v.now.purchases)} delta={v.now.per_sale ? `${cash(v.now.per_sale, cur)} each` : null} />
              <Stat label="Return on ad spend" value={times(v.now.roas)} delta={v.now.roas ? `${cash(v.now.purchase_value, cur)} in sales` : null} />
            </div>
            {!v.now.purchases && <div className="note">Meta recorded no purchases. If you did sell something, the Meta Pixel is
              not set up on your store yet, and return on ad spend stays blank until it is.</div>}
            <div className="card"><div className="card-head"><h3>Spend by day</h3></div>
              <div className="card-body"><Trend points={v.trend} format={(x) => cash(x, cur)} /></div></div>
            <Table title="Campaigns" rows={v.campaigns} cur={cur} />
            {acc.top?.length > 0 && <Table title="Ads with the most spend · last 30 days" rows={acc.top.map((t) => ({ ...t, ...derived(t) }))} cur={cur} />}
          </>)}
    </section>
  );
}
const derived = (t) => ({ cpc: t.clicks ? t.spend / t.clicks : null, ctr: t.impressions ? (t.clicks / t.impressions) * 100 : null,
  roas: t.spend && t.purchase_value ? t.purchase_value / t.spend : null });

function Table({ title, rows, cur }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 8);
  return (
    <div className="card"><div className="card-head"><h3>{title}</h3></div>
      <div className="t-wrap"><table className="table">
        <thead><tr><th>Name</th><th className="num">Spent</th><th className="num">Clicks</th><th className="num">Click rate</th>
          <th className="num">Per click</th><th className="num">Purchases</th><th className="num">Return</th></tr></thead>
        <tbody>{shown.map((r) => (
          <tr key={r.id}><td>{r.name}{r.campaign && <div className="small faint">{r.campaign}</div>}</td>
            <td className="num">{cash(r.spend, cur)}</td><td className="num">{n(r.clicks)}</td>
            <td className="num">{r.ctr === null ? '—' : `${r.ctr.toFixed(2)}%`}</td><td className="num">{cash(r.cpc, cur, 2)}</td>
            <td className="num">{n(r.purchases)}</td><td className="num">{times(r.roas)}</td></tr>))}</tbody>
      </table></div>
      {rows.length > 8 && <div className="card-foot"><button className="btn btn-ghost btn-sm" type="button"
        onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button></div>}
    </div>
  );
}

function Instagram({ ig, rows, posts, days, problem }) {
  const [by, setBy] = useState('reach');
  const v = ig.id ? igView(rows, ig.id, days) : null;
  const mine = posts.filter((p) => p.ig_id === ig.id)
    .sort((a, b) => (by === 'posted_at' ? new Date(b.posted_at) - new Date(a.posted_at) : (b[by] ?? -1) - (a[by] ?? -1))).slice(0, 12);
  return (
    <section aria-label="Instagram" className="stack">
      <h2 style={{ margin: 0, fontSize: 18 }}>Instagram{ig.username && <span className="muted" style={{ fontWeight: 400 }}> @{ig.username}</span>}</h2>
      {problem && <div className="note warn">{problem}</div>}
      {v && (<>
        <div className="kpi-row">
          <Stat label="Followers" value={n(ig.followers)} delta={v.growth === null ? 'Growth shows from tomorrow'
            : `${v.growth >= 0 ? '+' : ''}${n(v.growth)} since ${when(v.since)}`} tone={v.growth > 0 ? 'up' : v.growth < 0 ? 'down' : ''} />
          <Stat label="Reach on a typical day" value={n(v.reach)} />
          <Stat label="Views" value={n(v.views)} />
          <Stat label="Profile visits" value={n(v.profile_views)} />
          <Stat label="Likes, comments, saves, shares" value={n(v.interactions)} />
        </div>
        <div className="card"><div className="card-head"><h3>People reached by day</h3></div>
          <div className="card-body">{v.trend.length > 1 ? <Trend points={v.trend} format={n} caption="Instagram gives the last 30 days at first. Older days build up here from now on." />
            : <div className="small muted">Instagram has not shared daily reach yet. Accounts under 100 followers may not get it.</div>}</div></div>
        <div className="card">
          <div className="card-head"><h3>Your posts</h3>
            <select value={by} onChange={(e) => setBy(e.target.value)} aria-label="Sort posts">
              {POST_SORT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="t-wrap"><table className="table">
            <thead><tr><th>Post</th><th className="num">Reach</th><th className="num">Views</th><th className="num">Likes</th>
              <th className="num">Comments</th><th className="num">Saves</th><th className="num">Shares</th></tr></thead>
            <tbody>{mine.length === 0 && <tr><td colSpan="7" className="small muted">No posts yet.</td></tr>}
              {mine.map((p) => (
                <tr key={p.media_id}><td><div className="post-cell">
                  {p.thumb_url && <img className="post-thumb" src={p.thumb_url} alt="" loading="lazy" referrerPolicy="no-referrer"
                    onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />}
                  <div><a className="link post-text" href={p.permalink} target="_blank" rel="noopener noreferrer">{p.caption || 'Open post'}</a>
                    <div className="small faint">{p.kind} · {when(p.posted_at)}</div></div></div></td>
                  <td className="num">{n(p.reach)}</td><td className="num">{n(p.views)}</td><td className="num">{n(p.likes)}</td>
                  <td className="num">{n(p.comments)}</td><td className="num">{n(p.saves)}</td><td className="num">{n(p.shares)}</td></tr>))}</tbody>
          </table></div>
        </div>
      </>)}
    </section>
  );
}
