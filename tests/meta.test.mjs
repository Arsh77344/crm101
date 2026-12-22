import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { adView, igView } from '../lib/metaStats.mjs';

const dir = new URL('../supabase/functions/', import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), 'utf8').replace(/^import .*$/gm, '').replace(/^export (?=async|const|function)/gm, '');
const js = execFileSync('npx', ['--yes', 'esbuild', '--loader=ts'], { input: read('_shared/keys.ts') + read('meta-sync/index.ts'), encoding: 'utf8' });
const PK = { meta_ad_days: ['day', 'campaign_id'], meta_ig_days: ['day', 'ig_id'], meta_posts: ['media_id'], meta_snapshots: ['key'] };

function rig({ role = 'owner', web, token = 'tok', secretOk = true }) {
  const db = { meta_ad_days: {}, meta_ig_days: {}, meta_posts: {}, meta_snapshots: {} }; const seen = []; const marks = [];
  const query = (t) => {
    const f = []; let head = false;
    const rows = () => Object.values(db[t]).filter((r) => f.every((x) => x(r)));
    const o = {
      select: (_c, opt) => { head = Boolean(opt?.head); return o; },
      eq: (k, v) => { f.push((r) => r[k] === v); return o; }, gte: (k, v) => { f.push((r) => r[k] >= v); return o; },
      not: (k) => { f.push((r) => r[k] !== null && r[k] !== undefined); return o; },
      maybeSingle: async () => ({ data: rows()[0] ?? null }),
      then: (ok) => ok(head ? { count: rows().length } : { data: rows() }),
    };
    return o;
  };
  const admin = {
    rpc: async () => ({ data: secretOk }),
    from: (t) => ({ ...query(t.startsWith('meta') ? t : 'meta_snapshots'),
      upsert: async (rows) => { rows.forEach((r) => { db[t][PK[t].map((k) => r[k]).join('|')] = structuredClone(r); }); return {}; },
      update: (v) => ({ eq: async () => { marks.push(v); return {}; } }) }),
  };
  const caller = { auth: { getUser: async () => ({ data: { user: role ? { id: 'u' } : null } }) }, rpc: async () => ({ data: role }) };
  const fetch = async (url, init) => {
    if (url.includes('connection_secrets')) return Response.json({ META_ACCESS_TOKEN: token });
    const u = new URL(url); seen.push([init?.method ?? 'GET', u]);
    const [status, body] = web(u.pathname.replace('/v26.0/', ''), u.searchParams);
    return new Response(JSON.stringify(body), { status });
  };
  let handler;
  new Function('Deno', 'createClient', 'fetch', js)({ env: { get: (k) => (k === 'META_ACCESS_TOKEN' ? undefined : k) }, serve: (h) => { handler = h; } },
    (_u, k) => (k === 'SUPABASE_SERVICE_ROLE_KEY' ? admin : caller), fetch);
  return { db, seen, marks, run: async (h = {}) => { const r = await handler(new Request('https://f.test', { method: 'POST', headers: h, body: '{}' })); return { http: r.status, ...(await r.json()) }; } };
}
const today = new Date().toISOString().slice(0, 10);
const sales = (v) => [{ action_type: 'link_click', value: '50' }, { action_type: 'purchase', value: v }, { action_type: 'omni_purchase', value: v }, { action_type: 'offsite_conversion.fb_pixel_purchase', value: v }];
const day = (id, spend) => ({ date_start: today, campaign_id: id, campaign_name: id, spend, impressions: '1000', inline_link_clicks: '20', actions: sales('2'), action_values: sales('3000') });
const world = (over = {}) => (path, q) => {
  for (const [k, v] of Object.entries(over)) if (path.includes(k)) return v;
  if (path === 'me/adaccounts') return [200, { data: [{ id: 'act_1', name: 'Zariva', currency: 'INR' }] }];
  if (path === 'act_1/insights') {
    if (q.get('level') === 'campaign') return q.get('after') ? [200, { data: [day('c2', '500')] }]
      : [200, { data: [day('c1', '1000')], paging: { next: 'https://graph.facebook.com/v26.0/act_1/insights?level=campaign&after=x' } }];
    if (q.get('level') === 'ad') return [200, { data: [{ ad_id: 'a1', ad_name: 'Ad', campaign_name: 'c1', spend: '900', inline_link_clicks: '9' }] }];
    return [200, { data: [{ reach: '777' }] }];
  }
  if (path === 'me/accounts') return [200, { data: [{}, { instagram_business_account: { id: '178' } }] }];
  if (path === '178') return [200, { username: 'zariva', followers_count: 250, media_count: 2 }];
  if (path === '178/insights') return q.get('metric') === 'reach'
    ? [200, { data: [{ values: [{ value: 40, end_time: '2026-12-21T08:00:00+0000' }] }] }]
    : [200, { data: [{ name: 'views', total_value: { value: 90 } }, { name: 'profile_views', total_value: { value: 5 } }, { name: 'total_interactions', total_value: { value: 7 } }] }];
  if (path === '178/media') return [200, { data: [{ id: 'm1', media_product_type: 'REELS', media_type: 'VIDEO', media_url: 'v.mp4', thumbnail_url: 't.jpg', like_count: 3 }, { id: 'm2', media_type: 'IMAGE', media_url: 'i.jpg' }] }];
  if (path === 'm1/insights') return [200, { data: [{ name: 'reach', values: [{ value: 60 }] }, { name: 'saved', values: [{ value: 4 }] }] }];
  if (path === 'm2/insights') return [400, { error: { code: 100 } }];
  throw new Error('unexpected ' + path);
};

test('reads every page of ads, counts each sale once, and only ever reads', async () => {
  const r = rig({ web: world() });
  assert.equal((await r.run()).ok, true);
  const ads = Object.values(r.db.meta_ad_days);
  assert.deepEqual(ads.map((a) => a.campaign_id).sort(), ['c1', 'c2']);
  assert.equal(ads[0].purchases, 2); assert.equal(ads[0].purchase_value, 3000); assert.equal(ads[0].clicks, 20);
  assert.equal(r.db.meta_snapshots.ads.data.accounts[0].reach[30], 777);
  assert.ok(r.seen.every(([m]) => m === 'GET'));
  assert.ok(r.seen.every(([, u]) => u.host === 'graph.facebook.com' && !u.href.includes('tok')));
});

test('Instagram: days, followers and posts, and one bad post does not lose the rest', async () => {
  const r = rig({ web: world() }); await r.run();
  assert.equal(r.db.meta_ig_days['2026-12-20|178'].reach, 40);
  assert.equal(r.db.meta_ig_days[`${today}|178`].followers, 250);
  assert.equal(r.db.meta_posts.m1.reach, 60); assert.equal(r.db.meta_posts.m1.kind, 'Reel'); assert.equal(r.db.meta_posts.m1.thumb_url, 't.jpg');
  assert.equal(r.db.meta_posts.m2.reach, null);
});

test('a second run keeps what earlier days already held', async () => {
  const r = rig({ web: world() });
  const old = new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10);
  r.db.meta_ig_days[`${old}|178`] = { day: old, ig_id: '178', reach: 11, views: 12, profile_views: 1, interactions: 1, followers: 200 };
  await r.run();
  assert.deepEqual([r.db.meta_ig_days[`${old}|178`].followers, r.db.meta_ig_days[`${old}|178`].views], [200, 12]);
});

test('no permission for ads still brings Instagram, and says what to do', async () => {
  const r = rig({ web: world({ adaccounts: [403, { error: { code: 200 } }] }) });
  const out = await r.run();
  assert.match(out.ads, /has not allowed access to your ads/); assert.equal(out.instagram, '');
  assert.equal(r.db.meta_posts.m1.reach, 60); assert.equal(r.marks.length, 0);
});

test('an ended sign-in turns the connection red', async () => {
  const r = rig({ web: () => [401, { error: { code: 190 } }] });
  assert.match((await r.run()).instagram, /Sign in again/);
  assert.equal(r.marks[0].status, 'Error');
});

test('who may run it', async () => {
  const web = world();
  assert.equal((await rig({ web, role: null }).run()).http, 401);
  assert.equal((await rig({ web, role: 'marketing' }).run()).http, 403);
  assert.equal((await rig({ web, secretOk: false }).run({ 'x-runner-secret': 'bad' })).http, 401);
  assert.equal((await rig({ web, role: null }).run({ 'x-runner-secret': 'good' })).ok, true);
  assert.equal((await rig({ web, token: '' }).run()).http, 400);
});

const NOW = Date.parse('2026-12-22T10:00:00Z');
const ad = (d, spend, x = {}) => ({ day: d, account_id: 'a', campaign_id: 'c', campaign_name: 'C', spend, impressions: 100, clicks: 10, purchases: 0, purchase_value: 0, ...x });
test('rates come from totals, not from averaging days', () => {
  const v = adView([ad('2026-12-21', 100, { clicks: 1 }), ad('2026-12-22', 100, { clicks: 99, purchases: 1, purchase_value: 600 })], 'a', 7, NOW);
  assert.equal(v.now.cpc, 2); assert.equal(v.now.roas, 3); assert.equal(v.trend.length, 7); assert.equal(v.trend[0].value, 0);
  assert.equal(v.before, null);
  assert.equal(adView([ad('2026-12-22', 5, { account_id: 'b' })], 'a', 7, NOW).now.spend, 0);
});
test('a comparison appears only when the whole earlier period is known', () => {
  assert.equal(adView([ad('2026-12-09', 50), ad('2026-12-22', 100)], 'a', 7, NOW).before.spend, 50);
  assert.equal(adView([ad('2026-12-12', 50), ad('2026-12-22', 100)], 'a', 7, NOW).before, null);
});
test('Instagram reach is a typical day, never a sum, and unknown is not zero', () => {
  const g = (d, x) => ({ day: d, ig_id: 'i', reach: null, views: null, profile_views: null, interactions: null, followers: null, ...x });
  const v = igView([g('2026-12-20', { reach: 10, followers: 5 }), g('2026-12-21', { reach: 30 }), g('2026-12-22', { followers: 9 })], 'i', 7, NOW);
  assert.equal(v.reach, 20); assert.equal(v.views, null); assert.equal(v.growth, 4); assert.equal(v.trend.length, 2);
});
