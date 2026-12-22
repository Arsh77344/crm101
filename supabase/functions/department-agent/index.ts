import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { fillKeys } from "../_shared/keys.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const KEYS: Record<string, string> = {
  openai: Deno.env.get("OPENAI_API_KEY") ?? "",
  gemini: Deno.env.get("GEMINI_API_KEY") ?? "",
  anthropic: Deno.env.get("ANTHROPIC_API_KEY") ?? "",
  groq: Deno.env.get("GROQ_API_KEY") ?? "",
  nvidia: Deno.env.get("NVIDIA_API_KEY") ?? "",
};
const MODELS: Record<string, string> = {
  openai: Deno.env.get("OPENAI_MODEL") || "gpt-4o",
  gemini: Deno.env.get("GEMINI_MODEL") || "gemini-3.8-flash",
  anthropic: Deno.env.get("ANTHROPIC_MODEL") || "claude-sonnet-5-5",
  groq: Deno.env.get("GROQ_MODEL") || "qwen/qwen3.8-27b",
  // Verified live on this project's key, and quick: ~0.6s to first reply.
  nvidia: Deno.env.get("NVIDIA_MODEL") || "nvidia/nemotron-3.5-lightning-30b-a3b",
};
const GROQ_MAX = Math.max(256, Number(Deno.env.get("GROQ_MAX_TOKENS") || 900));
const NVIDIA_MAX = Math.max(256, Number(Deno.env.get("NVIDIA_MAX_TOKENS") || 2000));
const LABEL: Record<string, string> = {
  openai: "ChatGPT", gemini: "Gemini", anthropic: "Claude", groq: "Groq", nvidia: "NVIDIA",
};
const SECRET: Record<string, string> = {
  openai: "OPENAI_API_KEY", gemini: "GEMINI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY", groq: "GROQ_API_KEY", nvidia: "NVIDIA_API_KEY",
};
const PROVIDERS = ["openai", "gemini", "anthropic", "groq", "nvidia"];

function parseJson(text: string) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text;
  const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
  if (a === -1 || b === -1) throw new Error("The model did not return JSON.");
  return JSON.parse(raw.slice(a, b + 1));
}

// Reasoning models on NIM put their thinking in reasoning_content and sometimes
// leave content null. The answer is usually in there; take whichever we are given.
function messageText(msg: any) {
  const c = msg?.content;
  if (typeof c === "string" && c.trim()) return c;
  if (Array.isArray(c)) {
    const joined = c.map((p: any) => p?.text ?? "").join("").trim();
    if (joined) return joined;
  }
  const r = msg?.reasoning_content;
  if (typeof r === "string" && r.trim()) return r;
  return "";
}

const DEPARTMENTS: Record<string, { title: string; brief: string }> = {
  sales: { title: "Sales", brief:
    "You look after the pipeline and the people in it. Find deals going cold, follow-ups overdue, " +
    "quotes with no reply, and customers worth calling again. Be specific about who and why." },
  marketing: { title: "Marketing", brief:
    "You look after campaigns, content and the list. Find campaigns spending without output, content gaps " +
    "in the calendar, audiences you may not contact, and links worth repeating because they worked." },
  operations: { title: "Operations", brief:
    "You look after stock, making and delivery. Find pieces about to run out, commissions running late, " +
    "parcels not booked or stuck, and launches waiting on a person." },
  finance: { title: "Finance", brief:
    "You look after money in and out. Find thin margins, unpaid links, gateway fees creeping up, " +
    "categories of spend growing faster than revenue, and returns eating into profit." },
  customers: { title: "Customers", brief:
    "You look after the journey. Find people gone quiet who used to buy, first-time buyers worth turning " +
    "into repeat ones, and anyone stuck at a stage longer than they should be." },
};

async function snapshot(admin: any, dept: string) {
  const g = async (t: string, cols: string, mod?: (q: any) => any) => {
    let q = admin.from(t).select(cols).limit(200);
    if (mod) q = mod(q);
    const { data } = await q;
    return data ?? [];
  };
  const today = new Date().toISOString().slice(0, 10);

  if (dept === "sales") return {
    today,
    deals: await g("opportunities", "name,stage,estimated_value,expected_close_date,notes,created_at"),
    contacts: await g("contacts", "full_name,lifecycle_stage,lead_score,next_follow_up,contact_type,created_at"),
    recent_orders: await g("orders", "order_number,order_status,total,ordered_at"),
    open_activities: await g("activities", "activity_type,summary,follow_up_at,created_at"),
  };
  if (dept === "marketing") return {
    today,
    campaigns: await g("campaigns", "campaign_name,objective,channel,status,budget,spend,start_date,end_date"),
    posts: await g("campaign_posts", "title,channel,status,scheduled_for"),
    links: await g("links", "label,kind,clicks,created_at"),
    consent: await g("contactable", "full_name,email_ok,whatsapp_ok,blocked"),
    broadcasts: await g("broadcasts", "status,recipients,delivered,read_count,held_back,estimated_cost"),
    looks: await g("looks", "name,source,use_for,status,times_used,last_used_at"),
  };
  if (dept === "operations") return {
    today,
    products: await g("products", "public_product_name,status,stock_qty,moq,retail_price"),
    commissions: await g("supplier_orders", "reference,pieces,status,placed_on,expected_on"),
    suppliers: await g("suppliers", "name,kind,lead_time_days,status"),
    shipments: await g("shipments", "courier,status,shipped_at,delivered_at,address_city"),
    launches: await g("launch_jobs", "stage,status,message,created_at"),
  };
  if (dept === "finance") return {
    today,
    payments: await g("payments", "provider,method,amount,fee,status,paid_at"),
    expenses: await g("expenses", "category,vendor,amount,spent_on"),
    orders: await g("orders", "order_number,order_status,subtotal,discount,shipping,total,ordered_at"),
    products: await g("products", "public_product_name,cost_price,retail_price,wholesale_price,stock_qty"),
    returns: await g("returns", "reason,resolution,amount,opened_on"),
    ai_spend: await g("ai_runs", "kind,provider,model,status,tokens_in,tokens_out,created_at"),
  };
  return {
    today,
    contacts: await g("contacts", "full_name,lifecycle_stage,lead_score,contact_type,created_at"),
    journey: await g("journey_events", "kind,source,detail,value,occurred_at"),
    orders: await g("orders", "contact_id,order_status,total,ordered_at"),
    consent: await g("contactable", "full_name,email_ok,whatsapp_ok,blocked"),
  };
}

async function brandLine(admin: any) {
  const { data } = await admin.from("settings").select("setting_key,setting_value");
  const s: Record<string, string> = {};
  (data ?? []).forEach((r: any) => { s[r.setting_key] = r.setting_value ?? ""; });
  return [s.brand_name && `The business is ${s.brand_name}.`,
          s.brand_sells && `It sells: ${s.brand_sells}`].filter(Boolean).join(" ");
}

const RULES = (dept: string, brand: string, budget: number) => {
  const tight = budget < 1200;
  return `${brand}

You are the ${DEPARTMENTS[dept].title} lead. ${DEPARTMENTS[dept].brief}

You are given this department's current records as JSON. Read them and report.
Use only what is in the data. Never invent a name, a number or an event.
If the data is too thin to say anything useful, say so plainly rather than padding.
Count things properly: if you say three deals are stale, three must be stale in the data.
Prefer a few things that matter over a long list.

Return only JSON:
{"summary": string,
 "findings": [{"title": string, "detail": string, "severity": "low"|"medium"|"high"}],
 "actions": [{"title": string, "detail": string, "priority": "Low"|"Normal"|"High"|"Urgent", "due_in_days": number}]}
${tight
  ? `Space is tight. "summary" is two sentences. At most three findings and three actions,
and every "detail" is a single short sentence. Completing the JSON matters more than covering
everything, so report the few things that matter most and stop.`
  : `"summary" is two or three sentences. At most six findings and six actions.`}
Each action must be something a person can actually do this week.`;
};

async function openaiCall(system: string, user: string) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEYS.openai}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODELS.openai, response_format: { type: "json_object" },
      messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  const b = await res.json();
  if (!res.ok) throw new Error(b?.error?.message || `OpenAI returned ${res.status}.`);
  return { data: parseJson(messageText(b.choices[0].message)), usage: b.usage, model: MODELS.openai };
}

async function groqCall(system: string, user: string) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEYS.groq}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODELS.groq, response_format: { type: "json_object" },
      max_completion_tokens: GROQ_MAX,
      messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  const b = await res.json();
  if (!res.ok) {
    const m = b?.error?.message || `Groq returned ${res.status}.`;
    if (/output tokens per minute|OTPM/i.test(m)) {
      throw new Error(`Groq's plan allows fewer output tokens per minute than this report asks `
        + `for (currently requesting ${GROQ_MAX}). Lower GROQ_MAX_TOKENS, wait a minute, or add a `
        + `card for the Developer tier. Groq's words: ${m}`);
    }
    if (/tokens per minute|TPM|rate limit|429/i.test(m)) {
      throw new Error(`Groq is rate-limiting this key — wait a minute and run it again. ${m}`);
    }
    throw new Error(/decommission|not exist|does not exist|model_not_found/i.test(m)
      ? `${m} Groq retires models often — set GROQ_MODEL to a current one.`
      : m);
  }
  const choice = b.choices?.[0];
  if (choice?.finish_reason === "length") {
    throw new Error(`Groq hit the ${GROQ_MAX}-token output cap before finishing the report, so `
      + `the result was incomplete. Raise GROQ_MAX_TOKENS if the plan allows, or run this `
      + `department on another model.`);
  }
  return { data: parseJson(messageText(choice.message)), usage: b.usage, model: MODELS.groq };
}

// NVIDIA's catalogue turns over fast, and a withdrawn model answers 410 Gone, so
// the status has to carry the explanation: there may be no JSON body to read.
async function nvidiaCall(system: string, user: string) {
  const res = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEYS.nvidia}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODELS.nvidia, response_format: { type: "json_object" },
      max_tokens: NVIDIA_MAX,
      messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  if (!res.ok) {
    const raw = await res.text();
    let m = "";
    try { const j = JSON.parse(raw); m = j?.error?.message ?? j?.detail ?? ""; } catch { m = raw.slice(0, 200); }
    if (res.status === 410 || res.status === 404 || /not found|does not exist|invalid model|end of life/i.test(m)) {
      throw new Error(`NVIDIA no longer serves "${MODELS.nvidia}" (${res.status}). Their catalogue `
        + `turns over often: set NVIDIA_MODEL to a current id. ${m}`.trim());
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`NVIDIA rejected the key (${res.status}). Check NVIDIA_API_KEY, and that the `
        + `account has access to "${MODELS.nvidia}" — some families need separate sign-up. ${m}`.trim());
    }
    throw new Error(m || `NVIDIA returned ${res.status}.`);
  }
  const b = await res.json();
  const choice = b.choices?.[0];
  const text = messageText(choice?.message);
  if (!text) {
    throw new Error(`"${MODELS.nvidia}" returned nothing usable. If it is a reasoning model it may `
      + `have spent the whole budget thinking — raise NVIDIA_MAX_TOKENS, or pick a different `
      + `NVIDIA_MODEL.`);
  }
  return { data: parseJson(text), usage: b.usage, model: MODELS.nvidia };
}

async function geminiCall(prompt: string) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODELS.gemini}:generateContent`,
    { method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": KEYS.gemini },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }] }) });
  const b = await res.json();
  if (!res.ok) {
    const m = b?.error?.message || `Gemini returned ${res.status}.`;
    throw new Error(res.status === 404
      ? `${m} The model name "${MODELS.gemini}" may have been retired — set GEMINI_MODEL to a current one.`
      : m);
  }
  const text = (b.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("\n");
  return { data: parseJson(text), usage: b.usageMetadata, model: MODELS.gemini };
}

async function claudeCall(system: string, user: string) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": KEYS.anthropic, "anthropic-version": "2023-06-01",
               "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODELS.anthropic, max_tokens: 4096, system,
                           messages: [{ role: "user", content: user }] }),
  });
  const b = await res.json();
  if (!res.ok) throw new Error(b?.error?.message || `Claude returned ${res.status}.`);
  const text = (b.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
  return { data: parseJson(text),
           usage: { prompt_tokens: b.usage?.input_tokens, completion_tokens: b.usage?.output_tokens },
           model: MODELS.anthropic };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  await fillKeys(KEYS, SECRET);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const asUser = createClient(url, anon, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await asUser.auth.getUser();
  if (!user) return json({ error: "Sign in first." }, 401);

  let p: any = {};
  try { p = await req.json(); } catch { /* health */ }
  if ((p.action ?? "health") === "health") {
    return json({ openai: Boolean(KEYS.openai), gemini: Boolean(KEYS.gemini),
                  anthropic: Boolean(KEYS.anthropic), groq: Boolean(KEYS.groq), nvidia: Boolean(KEYS.nvidia),
                  models: MODELS, groq_max_tokens: GROQ_MAX, nvidia_max_tokens: NVIDIA_MAX,
                  departments: Object.keys(DEPARTMENTS) });
  }

  const dept = String(p.department ?? "").toLowerCase();
  if (!DEPARTMENTS[dept]) return json({ error: `No agent for "${p.department}".` }, 400);

  const provider = PROVIDERS.includes(p.provider) ? p.provider : "openai";
  if (!KEYS[provider]) {
    return json({ error: `No ${LABEL[provider]} key is set. Add ${SECRET[provider]} to this project's Edge Function secrets.` }, 400);
  }

  const admin = createClient(url, service);
  const data = await snapshot(admin, dept);
  const brand = await brandLine(admin);

  const started = await admin.from("agent_runs").insert({
    department: dept, provider, status: "Running", created_by: user.id,
    snapshot: { counts: Object.fromEntries(Object.entries(data).map(([k, v]) =>
      [k, Array.isArray(v) ? v.length : v])) },
  }).select("run_id").maybeSingle();
  const runId = started.data?.run_id;

  try {
    const system = RULES(dept, brand, provider === "groq" ? GROQ_MAX : 4096);
    const body = `Today is ${data.today}.\n\nThe records:\n${JSON.stringify(data).slice(0, 90000)}`;
    const out = provider === "gemini" ? await geminiCall(`${system}\n\n${body}`)
              : provider === "anthropic" ? await claudeCall(system, body)
              : provider === "groq" ? await groqCall(system, body)
              : provider === "nvidia" ? await nvidiaCall(system, body)
              : await openaiCall(system, body);

    if (runId) {
      await admin.from("agent_runs").update({
        status: "Done", model: out.model, summary: out.data.summary ?? null,
        findings: out.data.findings ?? [], actions: out.data.actions ?? [],
        tokens_in: out.usage?.prompt_tokens ?? out.usage?.promptTokenCount ?? null,
        tokens_out: out.usage?.completion_tokens ?? out.usage?.candidatesTokenCount ?? null,
      }).eq("run_id", runId);
    }
    return json({ ok: true, run_id: runId, department: dept, provider, model: out.model, result: out.data });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (runId) await admin.from("agent_runs").update({ status: "Failed", error: message }).eq("run_id", runId);
    return json({ error: message }, 502);
  }
});
