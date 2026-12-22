// Runs the deployed source of connections with Supabase and every outside
// service faked, including the full trip out to a sign-in page and back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';

const dir = new URL('../supabase/functions/connections/', import.meta.url);
const strip = (s) => s.replace(/^import .*$/gm, '').replace(/^export (?=(type|const|class|function))/gm, '');
const ts = strip(readFileSync(new URL('providers.ts', dir), 'utf8')) + strip(readFileSync(new URL('index.ts', dir), 'utf8'));
const js = execFileSync('npx', ['--yes', 'esbuild', '--loader=ts'], { input: ts, encoding: 'utf8' });
const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'svc', SUPABASE_ANON_KEY: 'anon' };

function rig({ role = 'owner', user = true, saved = {}, env = {}, web = {} } = {}) {
  const vault = { ...saved }; const rows = {}; const states = []; const sent = [];
  const admin = {
    rpc: async (n, a) => {
      if (n === 'connection_secrets') return { data: Object.fromEntries(a.names.filter((x) => vault[x]).map((x) => [x, vault[x]])) };
      if (n === 'save_connection_secrets') Object.assign(vault, a.vals);
      if (n === 'drop_connection_secrets') a.names.forEach((x) => delete vault[x]);
      return {};
    },
    from: (t) => {
      if (t === 'integrations') return { update: (v) => ({ eq: async (_c, slug) => { rows[slug] = { ...rows[slug], ...v }; return {}; } }) };
      if (t === 'profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role } }) }) }) };
      return {
        insert: async (r) => { states.push(r); return {}; },
        delete: () => ({
          lt: async () => ({}),
          eq: (_c, h) => ({ gt: () => ({ select: () => ({ maybeSingle: async () => {
            const i = states.findIndex((s) => s.state_hash === h);
            return { data: i < 0 ? null : states.splice(i, 1)[0] };
          } }) }) }),
        }),
      };
    },
  };
  const caller = { auth: { getUser: async () => ({ data: { user: user ? { id: 'me' } : null } }) }, rpc: async () => ({ data: role }) };
  const fetch = async (url, init = {}) => {
    sent.push({ url: String(url), init });
    const hit = Object.entries(web).find(([k]) => String(url).includes(k));
    if (!hit) throw new Error('offline');
    const r = typeof hit[1] === 'function' ? hit[1](String(url), init) : hit[1];
    return new Response(JSON.stringify(r[1]), { status: r[0] });
  };
  let handler;
  const all = { ...ENV, ...env };
  new Function('Deno', 'createClient', 'fetch', js)(
    { env: { get: (k) => all[k] }, serve: (h) => { handler = h; } }, (_u, k) => (k === 'svc' ? admin : caller), fetch);
  return {
    vault, rows, states, sent,
    post: async (b) => { const r = await handler(new Request('https://f.test', { method: 'POST', body: JSON.stringify(b) })); return { http: r.status, ...(await r.json()) }; },
    back: async (q) => (await handler(new Request('https://f.test/?' + new URLSearchParams(q)))).headers.get('location'),
  };
}
const OPENAI = { action: 'save', slug: 'openai', values: { OPENAI_API_KEY: 'sk-new' } };

test('a working key is tested, saved and turns the service green', async () => {
  const r = rig({ web: { 'api.openai.com': [200, { data: [] }] } });
  assert.equal((await r.post(OPENAI)).ok, true);
  assert.equal(r.vault.OPENAI_API_KEY, 'sk-new');
  assert.equal(r.rows.openai.status, 'Connected');
});

test('a refused key is not saved and does not replace a good one', async () => {
  const r = rig({ saved: { OPENAI_API_KEY: 'sk-good' }, web: { 'api.openai.com': [401, { error: { message: 'bad sk-new' } }] } });
  const out = await r.post(OPENAI);
  assert.equal(out.http, 400);
  assert.ok(!JSON.stringify(out).includes('sk-new'));
  assert.equal(r.vault.OPENAI_API_KEY, 'sk-good');
  assert.equal(r.rows.openai, undefined);
});

test('a refusal turns a service red, a timeout does not', async () => {
  const saved = { OPENAI_API_KEY: 'k' };
  const no = rig({ saved, web: { 'api.openai.com': [401, {}] } });
  await no.post({ action: 'test', slug: 'openai' });
  assert.equal(no.rows.openai.status, 'Error');
  for (const web of [{}, { 'api.openai.com': [503, {}] }]) {
    const down = rig({ saved, web });
    assert.equal((await down.post({ action: 'test', slug: 'openai' })).ok, false);
    assert.equal(down.rows.openai, undefined);
  }
});

test('the list never carries a saved value', async () => {
  const saved = { OPENAI_API_KEY: 'SECRETVALUE', META_APP_ID: 'SECRETVALUE', META_APP_SECRET: 'SECRETVALUE', META_ACCESS_TOKEN: 'SECRETVALUE' };
  const out = await rig({ saved, env: { GROQ_API_KEY: 'SECRETVALUE' } }).post({ action: 'list' });
  assert.ok(!JSON.stringify(out).includes('SECRETVALUE'));
  const by = Object.fromEntries(out.providers.map((p) => [p.slug, p]));
  assert.ok(by.openai.configured && by.meta.configured && by.groq.configured && by.groq.from_dashboard);
  assert.ok(!by.gemini.configured && !by.openai.from_dashboard);
});

test('only an owner can change anything, and strangers and staff get nothing', async () => {
  for (const action of ['list', 'test', 'save', 'start', 'disconnect']) {
    assert.equal((await rig({ user: false }).post({ ...OPENAI, action })).http, 401);
    assert.equal((await rig({ role: 'manager' }).post({ ...OPENAI, action })).http, 403);
  }
  for (const action of ['save', 'start', 'disconnect']) assert.equal((await rig({ role: 'admin' }).post({ ...OPENAI, action })).http, 403);
});

test('disconnect removes the key', async () => {
  const r = rig({ saved: { OPENAI_API_KEY: 'k' } });
  assert.equal((await r.post({ action: 'disconnect', slug: 'openai' })).status, 'Disconnected');
  assert.deepEqual(r.vault, {});
});

const go = async (r, slug, values) => {
  const out = await r.post({ action: 'save', slug, values });
  assert.ok(out.url, JSON.stringify(out));
  return new URL(out.url);
};

test('Google: out, back, and connected; the return works once', async () => {
  const r = rig({ web: { 'oauth2.googleapis.com': [200, { refresh_token: 'rt', access_token: 'at' }],
    analyticsadmin: [200, { accountSummaries: [{ propertySummaries: [{ displayName: 'My shop' }] }] }] } });
  const url = await go(r, 'google', { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs' });
  assert.equal(url.host, 'accounts.google.com');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://db.test/functions/v1/connections');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.ok(!url.href.includes('cs&') && !r.states[0].state_hash.includes(url.searchParams.get('state')));
  const q = { state: url.searchParams.get('state'), code: 'c' };
  assert.equal(await r.back(q), 'https://arsh77344.github.io/crm101/integrations/?connected=google');
  assert.equal(r.vault.GOOGLE_REFRESH_TOKEN, 'rt');
  assert.equal(r.rows.google.account_label, 'My shop');
  assert.match(await r.back(q), /failed=$/);
});

test('a made-up or cancelled return connects nothing', async () => {
  const r = rig({ web: { 'oauth2.googleapis.com': [200, { refresh_token: 'rt' }] } });
  assert.match(await r.back({ state: 'guess', code: 'c' }), /failed=$/);
  const url = await go(r, 'google', { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' });
  assert.match(await r.back({ state: url.searchParams.get('state'), error: 'access_denied' }), /failed=google/);
  assert.equal(r.vault.GOOGLE_REFRESH_TOKEN, undefined);
  assert.equal(r.rows.google.status, 'Error');
});

test('Meta: swaps for the 60-day sign-in and records when it ends', async () => {
  const r = rig({ web: { 'oauth/access_token': (u) => [200, u.includes('fb_exchange_token') ? { access_token: 'long', expires_in: 5184000 } : { access_token: 'short' }],
    'me/accounts': [200, { data: [{ name: 'P', instagram_business_account: { username: 'zariva' } }] }] } });
  const url = await go(r, 'meta', { META_APP_ID: '1', META_APP_SECRET: 's' });
  assert.match(await r.back({ state: url.searchParams.get('state'), code: 'c' }), /connected=meta/);
  assert.equal(r.vault.META_ACCESS_TOKEN, 'long');
  assert.equal(r.rows.meta.account_label, '@zariva');
  assert.ok(new Date(r.rows.meta.expires_at) > new Date());
});

test('Shopify: the return must be signed by Shopify and for this store', async () => {
  const web = { 'admin/oauth/access_token': [200, { access_token: 'at', refresh_token: 'rt' }], 'graphql.json': [200, { data: { shop: { name: 'Zariva' } } }] };
  const values = { SHOPIFY_SHOP: 'https://Zariva.myshopify.com/admin', SHOPIFY_CLIENT_ID: 'i', SHOPIFY_CLIENT_SECRET: 'sec' };
  const sign = (q, k = 'sec') => ({ ...q, hmac: createHmac('sha256', k).update(Object.entries(q).map((e) => e.join('=')).sort().join('&')).digest('hex') });
  const trip = async (make) => {
    const r = rig({ web }); const url = await go(r, 'shopify', values);
    assert.equal(url.host, 'zariva.myshopify.com');
    return [r, await r.back(make({ code: 'c', shop: 'zariva.myshopify.com', state: url.searchParams.get('state'), timestamp: '1' }))];
  };
  const [r, good] = await trip((q) => sign(q));
  assert.match(good, /connected=shopify/);
  assert.equal(new URLSearchParams(r.sent.find((s) => s.url.includes('oauth/access_token')).init.body).get('expiring'), '1');
  for (const make of [(q) => sign(q, 'wrong'), (q) => q, (q) => sign({ ...q, shop: 'evil.myshopify.com' })]) {
    const [b, loc] = await trip(make);
    assert.match(loc, /failed=shopify/); assert.equal(b.vault.SHOPIFY_ACCESS_TOKEN, undefined);
  }
  for (const shop of ['evil.com', 'x.myshopify.com.evil.com', 'b@c.myshopify.com'])
    assert.equal((await rig().post({ action: 'save', slug: 'shopify', values: { ...values, SHOPIFY_SHOP: shop } })).http, 400, shop);
});

test('Shopify: an hour-old sign-in renews itself and keeps the new token', async () => {
  const saved = { SHOPIFY_SHOP: 'z.myshopify.com', SHOPIFY_CLIENT_ID: 'i', SHOPIFY_CLIENT_SECRET: 's', SHOPIFY_ACCESS_TOKEN: 'old', SHOPIFY_REFRESH_TOKEN: 'r1' };
  const r = rig({ saved, web: { 'graphql.json': (_u, i) => (i.headers['X-Shopify-Access-Token'] === 'new' ? [200, { data: { shop: { name: 'Z' } } }] : [401, {}]),
    'admin/oauth/access_token': [200, { access_token: 'new', refresh_token: 'r2' }] } });
  assert.equal((await r.post({ action: 'test', slug: 'shopify' })).ok, true);
  assert.equal(r.vault.SHOPIFY_REFRESH_TOKEN, 'r2');
});

test('a saved key wins over the dashboard secret, which is used when none is saved', async () => {
  const src = readFileSync(new URL('../_shared/keys.ts', dir), 'utf8').replace(/^export /gm, '') + '\nreturn { savedKeys, fillKeys };';
  const code = execFileSync('npx', ['--yes', 'esbuild', '--loader=ts'], { input: `(function(){${src}})()`, encoding: 'utf8' });
  const load = (reply) => new Function('Deno', 'fetch', `return ${code}`)(
    { env: { get: (k) => ({ A_KEY: 'envA', B_KEY: 'envB' })[k] } }, reply);
  const ok = load(async () => new Response(JSON.stringify({ A_KEY: 'savedA' })));
  const keys = {}; await ok.fillKeys(keys, { a: 'A_KEY', b: 'B_KEY', c: 'C_KEY' });
  assert.deepEqual(keys, { a: 'savedA', b: 'envB', c: '' });
  const down = load(async () => { throw new Error('down'); });
  assert.deepEqual(await down.savedKeys(['A_KEY']), { A_KEY: 'envA' });
});
