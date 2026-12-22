// The Integrations page's server side. POST is the page, from a signed-in owner
// or admin; GET is a service sending the owner back after they sign in there,
// which carries no user token, so this deploys without JWT verification and
// checks both itself. Saved values are never sent to the browser.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { get, GRAPH, post, PROVIDERS, Rejected, type Keys, type Provider } from "./providers.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { headers, status });
const env = (k: string) => Deno.env.get(k) || "";
const APP = env("APP_URL") || "https://arsh77344.github.io/crm101";
const RETURN = `${env("SUPABASE_URL")}/functions/v1/connections`;
const SHOP = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

async function shopifySigned(q: URLSearchParams, secret: string) {
  const given = q.get("hmac") ?? "";
  const text = [...q.entries()].filter(([k]) => k !== "hmac").map(([k, v]) => `${k}=${v}`).sort().join("&");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const ours = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
  // Hashed again so the comparison takes the same time whatever differs.
  return await sha(ours) === await sha(given);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false } });

  const names = (p: Provider) => [...p.fields.map((f) => f.name), ...(p.tokens ?? [])];
  async function vault(list: string[]): Promise<Keys> {
    const { data, error } = await admin.rpc("connection_secrets", { names: list });
    if (error) throw new Error("The saved keys could not be read.");
    return data ?? {};
  }
  async function store(vals: Keys) {
    const filled = Object.fromEntries(Object.entries(vals).filter(([, v]) => v));
    const { error } = await admin.rpc("save_connection_secrets", { vals: filled });
    if (error) throw new Error("The key could not be saved.");
  }
  async function mark(slug: string, patch: Record<string, unknown>) {
    const { error } = await admin.from("integrations").update({ ...patch, last_checked_at: new Date().toISOString() }).eq("slug", slug);
    if (error) throw new Error("The result could not be recorded.");
  }
  // Saved here first, then the Edge Function secret of the same name. Sign-in
  // tokens only ever come from here.
  const merged = (p: Provider, saved: Keys) =>
    Object.fromEntries(names(p).map((n) => [n, saved[n] || (p.tokens?.includes(n) ? "" : env(n))])) as Keys;
  const required = (p: Provider) => names(p).filter((n) => n !== "META_EXPIRES_AT" && n !== "SHOPIFY_REFRESH_TOKEN");

  async function test(p: Provider, keys: Keys) {
    try {
      const t = await p.test(keys);
      if (t.save) await store(t.save);
      await mark(p.slug, { status: "Connected", account_label: t.label, last_error: null, expires_at: t.expires_at ?? null });
      return { ok: true, status: "Connected", label: t.label };
    } catch (e) {
      const why = e instanceof Error ? e.message : "The test failed.";
      // Only an actual refusal turns a service red; a timeout proves nothing.
      if (e instanceof Rejected) await mark(p.slug, { status: "Error", last_error: why });
      return { ok: false, refused: e instanceof Rejected, error: why };
    }
  }

  // ---- back from signing in -------------------------------------------------
  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const home = (slug = "", ok = false) => new Response(null, { status: 302,
      headers: { Location: `${APP}/integrations/?${ok ? "connected" : "failed"}=${encodeURIComponent(slug)}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
    const state = q.get("state") ?? "";
    if (!state) return home();
    // Deleting it is what claims it, so a return address works once.
    const { data: st } = await admin.from("oauth_states").delete()
      .eq("state_hash", await sha(state)).gt("expires_at", new Date().toISOString()).select("slug,user_id").maybeSingle();
    const p = PROVIDERS.find((x) => x.slug === st?.slug && x.signIn);
    if (!st || !p) return home();
    const fail = async (why: string) => { await mark(p.slug, { status: "Error", last_error: why }); return home(p.slug); };
    try {
      const { data: who } = await admin.from("profiles").select("role").eq("id", st.user_id).maybeSingle();
      if (who?.role !== "owner") return home(p.slug);
      const code = q.get("code");
      if (!code) return await fail("The sign-in was cancelled.");
      const k = merged(p, await vault(names(p)));
      const got: Keys = {};
      if (p.slug === "google") {
        const t = await post("https://oauth2.googleapis.com/token", { code, client_id: k.GOOGLE_CLIENT_ID, client_secret: k.GOOGLE_CLIENT_SECRET, redirect_uri: RETURN, grant_type: "authorization_code" });
        if (!t.ok || !t.body.refresh_token) return await fail("Google did not finish the sign-in. Check the client secret and the return address.");
        got.GOOGLE_REFRESH_TOKEN = t.body.refresh_token;
      } else if (p.slug === "meta") {
        const base = `${GRAPH}/oauth/access_token?`;
        const a = await get(base + new URLSearchParams({ client_id: k.META_APP_ID, client_secret: k.META_APP_SECRET, redirect_uri: RETURN, code }));
        if (!a.ok || !a.body.access_token) return await fail("Facebook did not finish the sign-in. Check the app secret and the return address.");
        // The first token lasts about an hour; this swaps it for a 60-day one.
        const b = await get(base + new URLSearchParams({ grant_type: "fb_exchange_token", client_id: k.META_APP_ID, client_secret: k.META_APP_SECRET, fb_exchange_token: a.body.access_token }));
        if (!b.ok || !b.body.access_token) return await fail("Facebook would not give a long-lasting sign-in. Try again.");
        got.META_ACCESS_TOKEN = b.body.access_token;
        got.META_EXPIRES_AT = b.body.expires_in ? new Date(Date.now() + b.body.expires_in * 1000).toISOString() : "";
      } else {
        if (q.get("shop") !== k.SHOPIFY_SHOP || !(await shopifySigned(q, k.SHOPIFY_CLIENT_SECRET)))
          return await fail("That return did not come from your Shopify store.");
        const t = await post(`https://${k.SHOPIFY_SHOP}/admin/oauth/access_token`, { client_id: k.SHOPIFY_CLIENT_ID, client_secret: k.SHOPIFY_CLIENT_SECRET, code, expiring: "1" });
        if (!t.ok || !t.body.access_token) return await fail("Shopify did not finish the sign-in. Check the client secret.");
        got.SHOPIFY_ACCESS_TOKEN = t.body.access_token;
        got.SHOPIFY_REFRESH_TOKEN = t.body.refresh_token ?? "";
      }
      await store(got);
      return home(p.slug, (await test(p, { ...k, ...got })).ok);
    } catch { return await fail("The sign-in could not be completed. Try again.").catch(() => home(p.slug)); }
  }
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);

  // ---- the page --------------------------------------------------------------
  const caller = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return reply({ error: "Sign in again." }, 401);
  const { data: role } = await caller.rpc("current_role_name");
  if (role !== "owner" && role !== "admin") return reply({ error: "Only an owner or admin can manage connections." }, 403);
  const body = await req.json().catch(() => ({}));

  try {
    if (body.action === "list") {
      const saved = await vault(PROVIDERS.flatMap(names));
      return reply({ return_address: RETURN, can_edit: role === "owner", providers: PROVIDERS.map((p) => {
        const k = merged(p, saved);
        return { slug: p.slug, name: p.name, sign_in: p.signIn ?? null, used: p.used, ready: p.ready, link: p.link, link_label: p.linkLabel, steps: p.steps, fields: p.fields,
          set_up: p.fields.every((f) => k[f.name]), configured: required(p).every((n) => k[n]),
          from_dashboard: p.fields.every((f) => !saved[f.name] && env(f.name)) };
      }) });
    }

    const p = PROVIDERS.find((x) => x.slug === body.slug);
    if (!p) return reply({ error: "Unknown service." }, 400);
    if (body.action === "test") {
      const k = merged(p, await vault(names(p)));
      if (!required(p).every((n) => k[n])) return reply({ ok: false, error: "Not connected yet." });
      return reply(await test(p, k));
    }

    if (role !== "owner") return reply({ error: "Only an owner can add, replace or remove a connection." }, 403);

    if (body.action === "save") {
      const vals: Keys = {};
      for (const f of p.fields) {
        let v = String(body.values?.[f.name] ?? "").trim();
        if (f.name === "SHOPIFY_SHOP") {
          v = v.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
          if (v && !v.includes(".")) v += ".myshopify.com";
          if (!SHOP.test(v)) return reply({ error: "Use the address ending in .myshopify.com." }, 400);
        }
        if (!v || v.length > 4000 || /[\r\n]/.test(v)) return reply({ error: `Check the ${f.label.toLowerCase()}.` }, 400);
        vals[f.name] = v;
      }
      if (p.signIn) {
        // New app details make an old sign-in meaningless.
        await store(vals);
        await admin.rpc("drop_connection_secrets", { names: p.tokens });
        await mark(p.slug, { status: "Disconnected", account_label: null, last_error: null, expires_at: null });
      } else {
        // Tried before it is kept, so a mistyped key cannot replace a good one.
        let t;
        try { t = await p.test(vals); }
        catch (e) { return reply({ error: e instanceof Error ? e.message : "The test failed." }, 400); }
        await store(vals);
        await mark(p.slug, { status: "Connected", account_label: t.label, last_error: null, config: {} });
        return reply({ ok: true, status: "Connected", label: t.label });
      }
    }

    if (body.action === "disconnect") {
      const { error } = await admin.rpc("drop_connection_secrets", { names: names(p) });
      if (error) throw new Error("The saved key could not be removed.");
      await mark(p.slug, { status: "Disconnected", account_label: null, last_error: null, expires_at: null, config: {} });
      // The dashboard's own secret cannot be removed from here.
      const k = merged(p, {});
      if (required(p).every((n) => k[n])) return reply({ ...(await test(p, k)), still: true });
      return reply({ ok: true, status: "Disconnected" });
    }

    if (body.action === "start" || (body.action === "save" && p.signIn)) {
      if (!p.signIn) return reply({ error: "This service uses a key." }, 400);
      const k = merged(p, await vault(names(p)));
      if (!p.fields.every((f) => k[f.name])) return reply({ error: "Finish the one-time setup first." }, 400);
      const state = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
      await admin.from("oauth_states").delete().lt("expires_at", new Date().toISOString());
      const { error } = await admin.from("oauth_states").insert({ state_hash: await sha(state), slug: p.slug, user_id: user.id });
      if (error) throw new Error("The sign-in could not be started.");
      const common = { redirect_uri: RETURN, state };
      const url = p.slug === "google"
        ? "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({ ...common, client_id: k.GOOGLE_CLIENT_ID, response_type: "code", scope: "https://www.googleapis.com/auth/analytics.readonly", access_type: "offline", prompt: "consent" })
        : p.slug === "meta"
        ? "https://www.facebook.com/v26.0/dialog/oauth?" + new URLSearchParams({ ...common, client_id: k.META_APP_ID, response_type: "code", scope: "pages_show_list,pages_read_engagement,instagram_basic,instagram_manage_insights,ads_read" })
        : `https://${k.SHOPIFY_SHOP}/admin/oauth/authorize?` + new URLSearchParams({ ...common, client_id: k.SHOPIFY_CLIENT_ID, scope: "read_products" });
      return reply({ ok: true, url });
    }
    return reply({ error: "Unknown action." }, 400);
  } catch (e) {
    return reply({ error: e instanceof Error ? e.message : "Something went wrong." }, 500);
  }
});
