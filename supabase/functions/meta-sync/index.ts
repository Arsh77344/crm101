// Copies ad and Instagram figures from Meta into the workspace, once a day from
// pg_cron or when an owner presses Refresh. It only ever reads from Meta.
//
// Deployed without JWT verification because cron has no signed-in user; it
// presents the runner secret instead, and a browser is checked by role.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { savedKeys } from "../_shared/keys.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { headers, status });
const GRAPH = "https://graph.facebook.com/v26.0/";
const DAY = 86400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const num = (v: unknown) => Number(v) || 0;

class Ended extends Error {}
class Denied extends Error {}

async function graph(token: string, path: string, params: Record<string, string> = {}) {
  const url = path.startsWith(GRAPH) ? path : GRAPH + path + "?" + new URLSearchParams(params);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(40000) });
  const b = await res.json().catch(() => ({}));
  if (res.ok) return b;
  const code = b?.error?.code;
  if (code === 190) throw new Ended("Facebook has ended the sign-in. Sign in again on Integrations.");
  if (code === 10 || (code >= 200 && code < 300)) throw new Denied("permission");
  throw new Error(`Meta returned an error (${code ?? res.status}). It will be tried again tomorrow, or press Refresh.`);
}
async function every(token: string, path: string, params: Record<string, string>) {
  const out: any[] = [];
  let b = await graph(token, path, params);
  for (let i = 0; i < 40; i += 1) {
    out.push(...(b.data ?? []));
    const next = b.paging?.next;
    if (!next || !String(next).startsWith(GRAPH)) return out;
    b = await graph(token, next);
  }
  // Stopping early would show a total that is quietly too low.
  throw new Error("There is more ad data than one refresh can read.");
}
// A few at a time: Meta limits how fast one app may ask.
async function inTurn<T, R>(list: T[], fn: (x: T) => Promise<R>, width = 5) {
  const out: R[] = [];
  for (let i = 0; i < list.length; i += width) out.push(...await Promise.all(list.slice(i, i + width).map(fn)));
  return out;
}

// The same sale is listed under several names; adding them would count it twice.
const SALE = ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"];
function sale(list: any[] | undefined) {
  for (const t of SALE) { const hit = list?.find((a) => a.action_type === t); if (hit) return num(hit.value); }
  return 0;
}
const figures = (r: any) => ({ spend: num(r.spend), impressions: num(r.impressions), clicks: num(r.inline_link_clicks),
  purchases: sale(r.actions), purchase_value: sale(r.action_values) });
const FIELDS = "spend,impressions,inline_link_clicks,actions,action_values";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  const env = (k: string) => Deno.env.get(k) || "";
  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false } });

  const presented = req.headers.get("x-runner-secret");
  if (presented) {
    const { data: ok } = await admin.rpc("runner_secret_ok", { presented });
    if (ok !== true) return reply({ error: "Not authorised." }, 401);
  } else {
    const caller = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return reply({ error: "Sign in again." }, 401);
    const { data: role } = await caller.rpc("current_role_name");
    if (role !== "owner" && role !== "admin") return reply({ error: "Only an owner or admin can refresh this." }, 403);
    const { data: last } = await admin.from("meta_snapshots").select("taken_at").eq("key", "sync").maybeSingle();
    if (last && Date.now() - new Date(last.taken_at).getTime() < 120_000) return reply({ ok: true, recent: true });
  }

  const token = (await savedKeys(["META_ACCESS_TOKEN"])).META_ACCESS_TOKEN;
  if (!token) return reply({ error: "Facebook is not connected yet." }, 400);

  async function put(table: string, rows: any[], onConflict: string) {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await admin.from(table).upsert(rows.slice(i, i + 500), { onConflict });
      if (error) throw new Error("The figures could not be saved.");
    }
  }
  const snap = (key: string, data: unknown) => put("meta_snapshots", [{ key, data, taken_at: new Date().toISOString() }], "key");
  const now = Date.now();
  const range = (days: number) => JSON.stringify({ since: iso(now - (days - 1) * DAY), until: iso(now) });

  async function ads() {
    const accounts = await every(token, "me/adaccounts", { fields: "id,name,currency", limit: "50" });
    const kept = [];
    for (const a of accounts) {
      const { count } = await admin.from("meta_ad_days").select("day", { count: "exact", head: true }).eq("account_id", a.id);
      // Sales are credited for up to 28 days after a click, so recent days are
      // read again each time rather than once.
      const days = await every(token, `${a.id}/insights`, { level: "campaign", time_increment: "1", limit: "500",
        fields: `campaign_id,campaign_name,${FIELDS}`, time_range: range(count ? 35 : 90) });
      await put("meta_ad_days", days.map((r) => ({ day: r.date_start, account_id: a.id, campaign_id: r.campaign_id,
        campaign_name: r.campaign_name, currency: a.currency, ...figures(r) })), "day,campaign_id");
      const reach: Record<string, number> = {};
      for (const d of [7, 30, 90]) {
        const b = await graph(token, `${a.id}/insights`, { fields: "reach", time_range: range(d) });
        reach[d] = num(b.data?.[0]?.reach);
      }
      const top = await graph(token, `${a.id}/insights`, { level: "ad", limit: "25", sort: '["spend_descending"]',
        fields: `ad_id,ad_name,campaign_name,${FIELDS}`, time_range: range(30) });
      kept.push({ id: a.id, name: a.name, currency: a.currency, reach,
        top: (top.data ?? []).map((r: any) => ({ id: r.ad_id, name: r.ad_name, campaign: r.campaign_name, ...figures(r) })) });
    }
    await snap("ads", { accounts: kept });
  }

  async function instagram() {
    const pages = await every(token, "me/accounts", { fields: "instagram_business_account{id}", limit: "50" });
    const id = pages.map((p) => p.instagram_business_account?.id).find(Boolean);
    if (!id) { await snap("instagram", {}); return "No Instagram business account is linked to your Facebook Page."; }
    const me = await graph(token, id, { fields: "username,followers_count,media_count" });

    const { count } = await admin.from("meta_ig_days").select("day", { count: "exact", head: true }).eq("ig_id", id).not("views", "is", null);
    const days: Record<string, any> = {};
    // Every row carries every column: a bulk write blanks whatever one omits.
    const { data: had } = await admin.from("meta_ig_days").select("*").eq("ig_id", id).gte("day", iso(now - 31 * DAY));
    (had ?? []).forEach((r: any) => { days[r.day] = r; });
    const at = (day: string) => (days[day] ??= { day, ig_id: id, reach: null, views: null, profile_views: null, interactions: null, followers: null });

    const unix = (ms: number) => String(Math.floor(ms / 1000));
    const r = await graph(token, `${id}/insights`, { metric: "reach", period: "day", since: unix(now - 29 * DAY), until: unix(now) });
    // Meta stamps a day with the moment it ended.
    for (const v of r.data?.[0]?.values ?? []) at(iso(new Date(v.end_time).getTime() - DAY)).reach = num(v.value);
    const midnight = Date.parse(iso(now) + "T08:00:00Z");
    const back = Array.from({ length: count ? 4 : 28 }, (_, i) => midnight - (i + 1) * DAY);
    await inTurn(back, async (start) => {
      const b = await graph(token, `${id}/insights`, { metric: "views,profile_views,total_interactions", metric_type: "total_value",
        period: "day", since: unix(start), until: unix(start + DAY) });
      const row = at(iso(start));
      for (const m of b.data ?? []) row[m.name === "total_interactions" ? "interactions" : m.name] = num(m.total_value?.value);
    });
    at(iso(now)).followers = num(me.followers_count);
    await put("meta_ig_days", Object.values(days), "day,ig_id");

    const media = (await graph(token, `${id}/media`, { limit: "30",
      fields: "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count" })).data ?? [];
    const posts = await inTurn(media, async (m: any) => {
      const got: Record<string, number> = {};
      try {
        const b = await graph(token, `${m.id}/insights`, { metric: "reach,saved,shares,views" });
        for (const x of b.data ?? []) got[x.name] = num(x.values?.[0]?.value);
      } catch (e) { if (e instanceof Ended || e instanceof Denied) throw e; /* no figures for this one post */ }
      return { media_id: m.id, ig_id: id, permalink: m.permalink, caption: (m.caption ?? "").slice(0, 300),
        kind: m.media_product_type === "REELS" ? "Reel" : m.media_type === "CAROUSEL_ALBUM" ? "Carousel" : m.media_type === "VIDEO" ? "Video" : "Photo",
        thumb_url: m.thumbnail_url ?? (m.media_type === "VIDEO" ? null : m.media_url) ?? null, posted_at: m.timestamp,
        likes: m.like_count ?? null, comments: m.comments_count ?? null, reach: got.reach ?? null, saves: got.saved ?? null,
        shares: got.shares ?? null, views: got.views ?? null };
    });
    await put("meta_posts", posts, "media_id");
    await snap("instagram", { id, username: me.username, followers: num(me.followers_count), posts: num(me.media_count) });
    return "";
  }

  // One half failing does not cost the other.
  const report: Record<string, string> = { ads: "", instagram: "" };
  for (const [name, run, what] of [["ads", ads, "your ads"], ["instagram", instagram, "Instagram statistics"]] as const) {
    try { report[name] = (await run()) || ""; }
    catch (e) {
      report[name] = e instanceof Denied ? `Facebook has not allowed access to ${what}. Sign in again on Integrations and allow it.`
        : e instanceof Error ? e.message : "The refresh failed.";
      if (e instanceof Ended) {
        await admin.from("integrations").update({ status: "Error", last_error: "Facebook has ended this sign-in. Sign in again.",
          last_checked_at: new Date().toISOString() }).eq("slug", "meta");
        report.ads = report.instagram = report[name];
        break;
      }
    }
  }
  try { await snap("sync", report); } catch { return reply({ error: "The figures could not be saved." }, 500); }
  return reply({ ok: !report.ads && !report.instagram, ...report });
});
