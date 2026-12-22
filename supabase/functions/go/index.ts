import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

/**
 * Public link redirector. /go/<code> logs the click and sends the visitor on.
 * No sign-in: these links go out to customers.
 */
Deno.serve(async (req) => {
  const url = new URL(req.url);
  const code = url.pathname.split("/").filter(Boolean).pop() ?? "";

  const miss = (msg: string) =>
    new Response(
      `<!doctype html><meta charset="utf-8"><title>Link not found</title>
       <div style="font:15px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;max-width:420px;margin:18vh auto;padding:0 20px;color:#27272a">
       <h1 style="font-size:19px;margin:0 0 6px">This link is not working</h1>
       <p style="color:#6b6b76">${msg}</p></div>`,
      { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );

  if (!code) return miss("No link code was given.");

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: link } = await admin.from("links").select("link_id,target").eq("code", code).maybeSingle();
  if (!link) return miss("It may have been deleted, or the address was mistyped.");

  // Record the click, then send them on. A logging failure must never block the visitor.
  try {
    await admin.from("link_clicks").insert({
      link_id: link.link_id,
      referrer: req.headers.get("referer"),
      user_agent: (req.headers.get("user-agent") ?? "").slice(0, 300),
    });
  } catch { /* ignore */ }

  return new Response(null, { status: 302, headers: { Location: link.target, "Cache-Control": "no-store" } });
});
