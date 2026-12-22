import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { savedKeys } from "../_shared/keys.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const out = (b: unknown, s = 200) =>
    new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

  const asUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await asUser.auth.getUser();
  if (!user) return out({ error: "Sign in first." }, 401);

  const key = (await savedKeys(["NVIDIA_API_KEY"])).NVIDIA_API_KEY;
  if (!key) return out({ error: "No NVIDIA_API_KEY set." }, 400);

  let p: any = {};
  try { p = await req.json(); } catch { /* list */ }

  if (p.try) {
    const started = Date.now();
    const body: any = {
      model: p.try,
      max_tokens: Number(p.max) || 1500,
      messages: [
        { role: "system", content: "You answer only with JSON and no other text." },
        { role: "user", content: 'Return exactly {"ok":true,"who":"<the model name>"} and nothing else.' },
      ],
    };
    if (p.json !== false) body.response_format = { type: "json_object" };
    if (p.nothink) body.chat_template_kwargs = { thinking: false };
    const res = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) return out({ model: p.try, status: res.status, error: text.slice(0, 260) });
    let j: any = {};
    try { j = JSON.parse(text); } catch { /* noop */ }
    const msg = j?.choices?.[0]?.message ?? {};
    return out({
      model: p.try, status: res.status, ms: Date.now() - started,
      finish: j?.choices?.[0]?.finish_reason ?? null,
      content: typeof msg.content === "string" ? msg.content.slice(0, 200) : msg.content,
      reasoning_len: typeof msg.reasoning_content === "string" ? msg.reasoning_content.length : 0,
      out_tokens: j?.usage?.completion_tokens ?? null,
    });
  }

  const res = await fetch("https://integrate.api.nvidia.com/v1/models", {
    headers: { Authorization: `Bearer ${key}` } });
  const text = await res.text();
  if (!res.ok) return out({ error: `NVIDIA returned ${res.status}`, body: text.slice(0, 400) }, 502);
  let ids: string[] = [];
  try { ids = (JSON.parse(text).data ?? []).map((m: any) => m.id).filter(Boolean); } catch { /* noop */ }
  return out({ count: ids.length, ids: ids.sort() });
});
