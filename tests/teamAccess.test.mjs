// Runs the deployed source of team-access with Supabase swapped for a fake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const src = readFileSync(new URL('../supabase/functions/team-access/index.ts', import.meta.url), 'utf8')
  .replace(/^import .*supabase-js.*$/m, '');
const js = execFileSync('npx', ['--yes', 'esbuild', '--loader=ts'], { input: src, encoding: 'utf8' });

function rig({ signedIn = true, role = 'owner', inviteError = null, createError = null, target = null } = {}) {
  const log = [];
  const caller = {
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: 'me' } : null } }) },
    rpc: async (name, args) => {
      if (name === 'current_role_name') return { data: role };
      log.push(['rpc', name, args]);
      return inviteError ? { error: { message: inviteError } } : { data: [{ invite_id: 'i1', token: 'tok' }] };
    },
  };
  const admin = {
    auth: { admin: {
      createUser: async (a) => { log.push(['create', a]); return createError ? { error: { message: createError } } : { data: { user: { id: 'n' } } }; },
      updateUserById: async (id, a) => { log.push(['update', id, a]); return {}; },
    } },
    from: (t) => ({
      update: (v) => ({ eq: async (c, id) => { log.push(['revoke', t, v, id]); return {}; } }),
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: target }) }) }),
    }),
  };
  let handler;
  const Deno = { env: { get: (k) => k }, serve: (h) => { handler = h; } };
  new Function('Deno', 'createClient', js)(Deno, (_u, k) => (k === 'SUPABASE_SERVICE_ROLE_KEY' ? admin : caller));
  const call = async (body) => {
    const res = await handler(new Request('https://x.test', { method: 'POST', body: JSON.stringify(body) }));
    return { status: res.status, ...(await res.json()) };
  };
  return { call, log };
}
const create = { action: 'create', email: ' New@Example.com ', role: 'marketing' };

test('an owner gets a working account and a password once', async () => {
  const { call, log } = rig();
  const out = await call(create);
  assert.equal(out.status, 200);
  assert.match(out.password, /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
  const made = log.find((l) => l[0] === 'create')[1];
  assert.equal(made.email, 'new@example.com');
  assert.equal(made.password, out.password);
  assert.equal(made.email_confirm, true);
  assert.deepEqual(made.user_metadata, { invite_token: 'tok', temp_password: true });
});

test('passwords differ and always mix cases and digits', async () => {
  const seen = new Set();
  for (let i = 0; i < 200; i += 1) {
    const { password } = await rig().call(create);
    assert.ok(/[a-z]/.test(password) && /[A-Z]/.test(password) && /[2-9]/.test(password), password);
    seen.add(password);
  }
  assert.equal(seen.size, 200);
});

test('nobody else can create or reset', async () => {
  for (const opts of [{ signedIn: false }, { role: 'manager' }, { role: 'finance' }, { role: 'none' }]) {
    for (const body of [create, { action: 'reset', user_id: 'x' }]) {
      const { call, log } = rig({ ...opts, target: { id: 'x', role: 'finance' } });
      const out = await call(body);
      assert.ok([401, 403].includes(out.status));
      assert.equal(out.password, undefined);
      assert.equal(log.length, 0);
    }
  }
});

test('a failed account withdraws its invitation', async () => {
  const { call, log } = rig({ createError: 'boom' });
  const out = await call(create);
  assert.equal(out.error, 'boom');
  assert.ok(log.some((l) => l[0] === 'revoke' && l[3] === 'i1' && l[2].revoked_at));
});

test('a refused invitation or bad address creates nothing', async () => {
  for (const [opts, body] of [[{ inviteError: 'taken' }, create], [{}, { ...create, email: 'nope' }],
    [{ role: 'admin' }, { ...create, role: 'admin' }]]) {
    const { call, log } = rig(opts);
    assert.ok((await call(body)).status >= 400);
    assert.ok(!log.some((l) => l[0] === 'create'));
  }
});

test('reset cannot be used to take over an owner, an admin or yourself', async () => {
  const go = (role, target) => rig({ role, target }).call({ action: 'reset', user_id: 'x' });
  assert.equal((await go('owner', { id: 'x', role: 'owner' })).status, 403);
  assert.equal((await go('admin', { id: 'x', role: 'admin' })).status, 403);
  assert.equal((await go('owner', { id: 'me', role: 'manager' })).status, 400);
  assert.equal((await go('owner', null)).status, 404);
  assert.ok((await go('owner', { id: 'x', role: 'admin', email: 'a@b.c' })).password);
  assert.ok((await go('admin', { id: 'x', role: 'finance', email: 'a@b.c' })).password);
});
