// Every service the workspace can connect to: what to ask for, where to get it,
// and a real call that proves it works. `used` says whether anything in the CRM
// relies on it yet, because a green light on an unused service is misleading.
export type Keys = Record<string, string>;
export type Field = { name: string; label: string; secret?: boolean; hint?: string };
export type Provider = {
  slug: string; name: string; signIn?: string; used: string; ready: boolean;
  fields: Field[]; tokens?: string[]; link: string; linkLabel: string; steps: string[];
  test: (k: Keys) => Promise<Tested>;
};
// save: values the test renewed and that must be stored again.
export type Tested = { label: string; expires_at?: string | null; save?: Keys };

/** The service answered and said no. Anything else is "could not tell". */
export class Rejected extends Error {}
export const GRAPH = "https://graph.facebook.com/v26.0";

async function call(url: string, init: RequestInit = {}) {
  let res: Response;
  try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) }); }
  catch { throw new Error("It did not answer. Try again in a minute."); }
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, body };
}
// Fixed wording: some services repeat part of the key in their error text.
function need(r: { status: number; ok: boolean }, no: string, refused = [400, 401, 403]) {
  if (r.ok) return;
  if (refused.includes(r.status)) throw new Rejected(no);
  throw new Error(`It returned an error (${r.status}). Try again in a minute.`);
}
const bearer = (k: string) => ({ headers: { Authorization: `Bearer ${k}` } });
const form = (o: Keys) => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o) });
export const post = (url: string, o: Keys) => call(url, form(o));
export const get = (url: string, init: RequestInit = {}) => call(url, init);

const apiKey = (name: string): Field[] => [{ name, label: "API key", secret: true }];
const soon = "Connection only. Nothing in the CRM uses it yet.";

export const PROVIDERS: Provider[] = [
  { slug: "openai", name: "OpenAI", used: "Writing and campaign drafts", ready: true,
    fields: apiKey("OPENAI_API_KEY"), link: "https://platform.openai.com/api-keys", linkLabel: "Open OpenAI keys",
    steps: ["Create a new secret key and copy it.", "Paste it here."],
    test: async (k) => { need(await call("https://api.openai.com/v1/models", bearer(k.OPENAI_API_KEY)), "OpenAI did not accept this key."); return { label: "Key accepted" }; } },
  { slug: "gemini", name: "Google Gemini", used: "Product photos and writing", ready: true,
    fields: apiKey("GEMINI_API_KEY"), link: "https://aistudio.google.com/apikey", linkLabel: "Open Gemini keys",
    steps: ["Sign in with Google and create an API key.", "Paste it here."],
    test: async (k) => { need(await call("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": k.GEMINI_API_KEY } }), "Google did not accept this key."); return { label: "Key accepted" }; } },
  { slug: "anthropic", name: "Anthropic Claude", used: "Writing and campaign drafts", ready: true,
    fields: apiKey("ANTHROPIC_API_KEY"), link: "https://console.anthropic.com/settings/keys", linkLabel: "Open Anthropic keys",
    steps: ["Create a key and copy it.", "Paste it here."],
    test: async (k) => { need(await call("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": k.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" } }), "Anthropic did not accept this key."); return { label: "Key accepted" }; } },
  { slug: "groq", name: "Groq", used: "Fast writing and web search", ready: true,
    fields: apiKey("GROQ_API_KEY"), link: "https://console.groq.com/keys", linkLabel: "Open Groq keys",
    steps: ["Create an API key and copy it.", "Paste it here."],
    test: async (k) => { need(await call("https://api.groq.com/openai/v1/models", bearer(k.GROQ_API_KEY)), "Groq did not accept this key."); return { label: "Key accepted" }; } },
  { slug: "nvidia", name: "NVIDIA", used: "Department agents and drafts", ready: true,
    fields: apiKey("NVIDIA_API_KEY"), link: "https://build.nvidia.com/settings/api-keys", linkLabel: "Open NVIDIA keys",
    steps: ["Generate an API key and copy it.", "Paste it here."],
    test: async (k) => {
      // NVIDIA's model list answers without a key, so only a real request tells.
      const r = await call("https://integrate.api.nvidia.com/v1/chat/completions", {
        method: "POST", headers: { Authorization: `Bearer ${k.NVIDIA_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "nvidia/nemotron-3.5-lightning-30b-a3b", max_tokens: 1, messages: [{ role: "user", content: "hi" }] }) });
      if (r.status >= 500) need(r, "");
      if (r.status === 401 || r.status === 403) throw new Rejected("NVIDIA did not accept this key.");
      return { label: "Key accepted" };
    } },
  { slug: "shiprocket", name: "Shiprocket", used: "Courier rates, booking and tracking", ready: true,
    fields: [{ name: "SHIPROCKET_EMAIL", label: "API user email" }, { name: "SHIPROCKET_PASSWORD", label: "API user password", secret: true }],
    link: "https://app.shiprocket.in/api-user", linkLabel: "Open Shiprocket API users",
    steps: ["Click Create an API user. If the page does not open there, go to Settings, API, Configure.", "Give it an email you do not already use for Shiprocket.", "Enter that user's email and password here, not your own login."],
    test: async (k) => {
      const r = await call("https://apiv2.shiprocket.in/v1/external/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: k.SHIPROCKET_EMAIL, password: k.SHIPROCKET_PASSWORD }) });
      need(r, "Shiprocket did not accept this email and password. Use the API user, not your own login.", [400, 401, 403, 422]);
      if (!r.body.token) throw new Rejected("Shiprocket did not sign this user in.");
      return { label: k.SHIPROCKET_EMAIL };
    } },
  { slug: "razorpay", name: "Razorpay", used: soon, ready: false,
    fields: [{ name: "RAZORPAY_KEY_ID", label: "Key ID" }, { name: "RAZORPAY_KEY_SECRET", label: "Key secret", secret: true }],
    link: "https://dashboard.razorpay.com/", linkLabel: "Open Razorpay",
    steps: ["Go to Account & Settings, then API Keys, and generate a key. Use Test mode until your store is live.", "Copy both values here. The secret is shown once."],
    test: async (k) => {
      need(await call("https://api.razorpay.com/v1/payments?count=1", { headers: { Authorization: "Basic " + btoa(`${k.RAZORPAY_KEY_ID}:${k.RAZORPAY_KEY_SECRET}`) } }), "Razorpay did not accept these keys.");
      return { label: k.RAZORPAY_KEY_ID.startsWith("rzp_live_") ? "Live mode" : "Test mode" };
    } },
  { slug: "resend", name: "Email (Resend)", used: soon, ready: false,
    fields: apiKey("RESEND_API_KEY"), link: "https://resend.com/api-keys", linkLabel: "Open Resend keys",
    steps: ["Create an API key and copy it.", "Paste it here."],
    test: async (k) => {
      const r = await call("https://api.resend.com/domains", bearer(k.RESEND_API_KEY));
      // A sending-only key is valid but may not list domains.
      if (r.body?.name === "restricted_api_key") return { label: "Sending-only key" };
      need(r, "Resend did not accept this key.");
      const live = (r.body.data ?? []).filter((d: { status: string }) => d.status === "verified");
      return { label: live[0]?.name ?? "Key accepted, no verified domain yet" };
    } },
  { slug: "whatsapp", name: "WhatsApp Business", used: "Connection only. The CRM cannot send WhatsApp messages yet.", ready: false,
    fields: [{ name: "WHATSAPP_PHONE_NUMBER_ID", label: "Phone number ID" }, { name: "WHATSAPP_ACCESS_TOKEN", label: "Permanent access token", secret: true, hint: "The token on Meta's test page lasts one day. Use a system user token." }],
    link: "https://developers.facebook.com/apps/", linkLabel: "Open Meta apps",
    steps: ["In your Meta app, open WhatsApp, then API Setup, and copy the phone number ID.", "In Business settings, create a system user token with WhatsApp permissions."],
    test: async (k) => {
      if (!/^\d+$/.test(k.WHATSAPP_PHONE_NUMBER_ID)) throw new Rejected("The phone number ID is digits only. It is not the phone number.");
      const r = await call(`${GRAPH}/${k.WHATSAPP_PHONE_NUMBER_ID}?fields=display_phone_number,verified_name`, bearer(k.WHATSAPP_ACCESS_TOKEN));
      need(r, "WhatsApp did not accept this number ID and token.");
      return { label: [r.body.verified_name, r.body.display_phone_number].filter(Boolean).join(" · ") };
    } },
  { slug: "wix", name: "Wix", used: soon, ready: false,
    fields: [{ name: "WIX_API_KEY", label: "API key", secret: true }, { name: "WIX_SITE_ID", label: "Site ID", hint: "The long code after /dashboard/ in your site's address in Wix." }],
    link: "https://manage.wix.com/account/api-keys", linkLabel: "Open Wix API keys",
    steps: ["Generate an API key with access to site settings.", "Copy the site ID from the site's dashboard address."],
    test: async (k) => {
      const r = await call("https://www.wixapis.com/site-properties/v4/properties", { headers: { Authorization: k.WIX_API_KEY, "wix-site-id": k.WIX_SITE_ID } });
      need(r, "Wix did not accept this key and site ID.", [400, 401, 403, 404]);
      return { label: r.body.properties?.siteDisplayName || "Site found" };
    } },

  { slug: "meta", name: "Instagram & Facebook", signIn: "Facebook", used: "The Facebook & Instagram dashboard. Reads your numbers, never posts or spends.", ready: true,
    fields: [{ name: "META_APP_ID", label: "App ID" }, { name: "META_APP_SECRET", label: "App secret", secret: true }],
    tokens: ["META_ACCESS_TOKEN", "META_EXPIRES_AT"], link: "https://developers.facebook.com/apps/", linkLabel: "Open Meta apps",
    steps: ["Create a Business app and add Facebook Login for Business, the Instagram API and the Marketing API. Use the Facebook account that manages your Page and ads.", "Under Facebook Login settings, add the return address below to Valid OAuth Redirect URIs.", "Copy the App ID and App secret from App settings, then Basic."],
    test: async (k) => {
      const r = await call(`${GRAPH}/me/accounts?fields=name,instagram_business_account{username}&limit=25`, bearer(k.META_ACCESS_TOKEN));
      need(r, "Facebook has ended this sign-in. Sign in again.");
      const pages = r.body.data ?? [];
      const ig = pages.map((p: any) => p.instagram_business_account?.username).find(Boolean);
      if (!pages.length) throw new Rejected("Signed in, but no Facebook Page was shared. Sign in again and select your Page.");
      return { label: ig ? `@${ig}` : `${pages[0].name} (no Instagram business account linked)`, expires_at: k.META_EXPIRES_AT || null };
    } },
  { slug: "google", name: "Google Analytics", signIn: "Google", used: soon, ready: false,
    fields: [{ name: "GOOGLE_CLIENT_ID", label: "Client ID" }, { name: "GOOGLE_CLIENT_SECRET", label: "Client secret", secret: true }],
    tokens: ["GOOGLE_REFRESH_TOKEN"], link: "https://console.cloud.google.com/apis/credentials", linkLabel: "Open Google Cloud",
    steps: ["Enable the Google Analytics Admin API and Data API.", "Create an OAuth client of type Web application and add the return address below as an authorised redirect URI.", "On the consent screen, publish the app. While it is in Testing, Google ends the sign-in every 7 days."],
    test: async (k) => {
      const t = await post("https://oauth2.googleapis.com/token", { client_id: k.GOOGLE_CLIENT_ID, client_secret: k.GOOGLE_CLIENT_SECRET, refresh_token: k.GOOGLE_REFRESH_TOKEN, grant_type: "refresh_token" });
      need(t, "Google has ended this sign-in. Sign in again.");
      const r = await call("https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=50", bearer(t.body.access_token));
      need(r, "Signed in, but Google Analytics refused. Enable the Analytics Admin API and allow Analytics access when you sign in.");
      const props = (r.body.accountSummaries ?? []).flatMap((a: any) => a.propertySummaries ?? []);
      return { label: props.length === 1 ? props[0].displayName : `${props.length} properties` };
    } },
  { slug: "shopify", name: "Shopify", signIn: "Shopify", used: soon, ready: false,
    fields: [{ name: "SHOPIFY_SHOP", label: "Store address", hint: "your-store.myshopify.com" }, { name: "SHOPIFY_CLIENT_ID", label: "Client ID" }, { name: "SHOPIFY_CLIENT_SECRET", label: "Client secret", secret: true }],
    tokens: ["SHOPIFY_ACCESS_TOKEN", "SHOPIFY_REFRESH_TOKEN"], link: "https://dev.shopify.com/dashboard", linkLabel: "Open Shopify Dev Dashboard",
    steps: ["Create an app and add the read_products scope.", "Add the return address below to Allowed redirection URLs, then release the version.", "Copy the Client ID and secret from the app's settings."],
    test: async (k) => {
      const ask = (token: string) => call(`https://${k.SHOPIFY_SHOP}/admin/api/2026-10/graphql.json`, { method: "POST",
        headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" }, body: JSON.stringify({ query: "{ shop { name } }" }) });
      let r = await ask(k.SHOPIFY_ACCESS_TOKEN);
      let save: Keys | undefined;
      if (r.status === 401 && k.SHOPIFY_REFRESH_TOKEN) {
        // Access lasts an hour. Renewing also replaces the refresh token.
        const t = await post(`https://${k.SHOPIFY_SHOP}/admin/oauth/access_token`, { client_id: k.SHOPIFY_CLIENT_ID, client_secret: k.SHOPIFY_CLIENT_SECRET, grant_type: "refresh_token", refresh_token: k.SHOPIFY_REFRESH_TOKEN });
        need(t, "Shopify has ended this sign-in. Sign in again.");
        save = { SHOPIFY_ACCESS_TOKEN: t.body.access_token, SHOPIFY_REFRESH_TOKEN: t.body.refresh_token ?? k.SHOPIFY_REFRESH_TOKEN };
        r = await ask(save.SHOPIFY_ACCESS_TOKEN);
      }
      if (!r.ok || !r.body.data?.shop) { need(r, "Shopify has ended this sign-in. Sign in again.", [400, 401, 403, 404]); throw new Rejected("Shopify would not share the store's name."); }
      return { label: r.body.data.shop.name, save };
    } },
];
