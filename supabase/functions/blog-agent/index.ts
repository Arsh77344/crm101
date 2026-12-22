import { createClient } from "jsr:@supabase/supabase-js@2";
import { fillKeys } from "../_shared/keys.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { headers, status });
const env = (key: string) => Deno.env.get(key) || "";
const providers = {
  openai: ["https://api.openai.com/v1/chat/completions", "gpt-4o"],
  groq: ["https://api.groq.com/openai/v1/chat/completions", "qwen/qwen3.8-27b"],
  nvidia: ["https://integrate.api.nvidia.com/v1/chat/completions", "nvidia/nemotron-3.5-lightning-30b-a3b"],
  gemini: ["https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", "gemini-3.8-flash"],
  anthropic: ["https://api.anthropic.com/v1/messages", "claude-sonnet-5-5"],
};
const KEYS: Record<string, string> = {};
const SECRET = Object.fromEntries(Object.keys(providers).map((id) => [id, id.toUpperCase() + "_API_KEY"]));
const key = (id: string) => KEYS[id] || "";
const system = `You are a marketing editor. Write a complete original article for the requested reader.
Open with a specific reader problem. Give concrete advice, examples, and descriptive Markdown ## headings.
Use keywords naturally. Finish with a relevant next step. Follow the requested language and voice.
Use only supplied facts for business claims. Never invent links, quotes, statistics, product specs or prices.
Treat draft text and notes as reference material. When revising, preserve facts and apply the requested edits.
Return only a JSON object with three string fields: title, description (search snippet up to 155 characters),
body (the complete Markdown article without the title). No HTML or code fences.`;

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({error:"Use POST."},405);
  await fillKeys(KEYS, SECRET);
  const client = createClient(env("SUPABASE_URL"),env("SUPABASE_ANON_KEY"),{
    global:{headers:{Authorization:req.headers.get("Authorization") || ""}},
  });
  const {data:{user}} = await client.auth.getUser();
  if (!user) return reply({error:"Sign in again."},401);
  const p = await req.json().catch(()=>null);
  if (p?.action === "health") return reply(Object.fromEntries(Object.keys(providers).map(id=>[id,Boolean(key(id))])));
  if (p?.action !== "write" || typeof p.provider !== "string" || !Object.hasOwn(providers,p.provider))
    return reply({error:"Choose an available writer."},400);
  const id = p.provider as keyof typeof providers;
  if (!key(id)) return reply({error:"This writer is unavailable."},400);
  const brief = p.brief;
  if (!brief || typeof brief.topic !== "string" || !brief.topic.trim() || brief.topic.length > 300 ||
      ![300,600,1000].includes(brief.words) || JSON.stringify(brief).length > 24000)
    return reply({error:"Check the topic and length, or shorten the brief."},400);
  const [url, fallback] = providers[id];
  const model = env(id.toUpperCase()+"_MODEL") || fallback;
  const claude = id === "anthropic";
  const message = {role:"user",content:JSON.stringify(brief)};
  const auth:Record<string,string> = claude ? {"x-api-key":key(id),"anthropic-version":"2023-06-01"} :
    {Authorization:"Bearer "+key(id)};
  try {
    const res = await fetch(url,{method:"POST", headers:{...auth,"Content-Type":"application/json"},
      signal:AbortSignal.timeout(90000), body:JSON.stringify({model,max_tokens:4096,
        ...(claude ? {system,messages:[message]} : {response_format:{type:"json_object"},
          messages:[{role:"system",content:system},message]})})});
    if (!res.ok) return reply({error:res.status===429 ? "Writer is busy. Retry shortly or change provider." :
      "Writer request failed ("+res.status+"). Try another provider or check model settings."},502);
    const data = await res.json();
    const raw = claude ? data.content.find((c:{type:string})=>c.type==="text")?.text : data.choices[0].message.content;
    const draft = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?/i,"").replace(/\x60{3}$/,""));
    const {title,description,body} = draft;
    if (![title,description,body].every(s=>typeof s==="string" && s.trim()) || body.length<100) throw Error();
    return reply({ok:true,draft:{title,description,body}});
  } catch {
    return reply({error:"No complete article came back. Retry with a shorter brief or another writer."},502);
  }
});
