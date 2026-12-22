// Creates a team member's account with a temporary password, or gives an
// existing member a new one. This has to run here: making an account for
// somebody else needs the service role key, which must never reach a browser.
//
// The password is returned once, to the owner or admin who asked, and is not
// stored or logged. Supabase keeps only its hash.
import { createClient } from "jsr:@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { headers, status });
const env = (key: string) => Deno.env.get(key) || "";

// No 0/O, 1/l/I: this gets read off a phone and typed by hand.
const SETS = ["abcdefghijkmnpqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789"];
function pick(set: string) {
  // Rejection sampling, so no character is likelier than another.
  const limit = 256 - (256 % set.length);
  const b = new Uint8Array(1);
  do crypto.getRandomValues(b); while (b[0] >= limit);
  return set[b[0] % set.length];
}
function temporaryPassword() {
  const all = SETS.join("");
  let p = "";
  // Retry until each kind is present, for projects that require it.
  do p = Array.from({ length: 12 }, () => pick(all)).join("");
  while (!SETS.every((s) => [...p].some((c) => s.includes(c))));
  return `${p.slice(0, 4)}-${p.slice(4, 8)}-${p.slice(8)}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);

  // Acts as the caller, so the database decides what they may do.
  const caller = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
  });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return reply({ error: "Sign in again." }, 401);
  const { data: myRole } = await caller.rpc("current_role_name");
  if (myRole !== "owner" && myRole !== "admin")
    return reply({ error: "Only an owner or admin can manage the team." }, 403);

  const p = await req.json().catch(() => null);
  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (p?.action === "create") {
    const email = String(p.email || "").trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return reply({ error: "Check the email address." }, 400);
    if (p.role === "admin" && myRole !== "owner")
      return reply({ error: "Only an owner can add an admin." }, 403);

    // The signup trigger refuses any address without a live invitation, so the
    // invitation is made first and its token travels with the new account.
    const { data: inv, error: ie } = await caller.rpc("new_invite", { p_email: email, p_role: p.role });
    if (ie) return reply({ error: ie.message }, 400);
    const row = Array.isArray(inv) ? inv[0] : inv;
    if (!row?.token) return reply({ error: "The invitation could not be made." }, 500);

    const password = temporaryPassword();
    const { data: made, error: ce } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true, // no confirmation email exists to wait for
      user_metadata: { invite_token: row.token, temp_password: true },
    });
    if (ce || !made?.user) {
      await admin.from("invites").update({ revoked_at: new Date().toISOString() }).eq("invite_id", row.invite_id);
      return reply({ error: ce?.message || "The account could not be created." }, 400);
    }
    return reply({ ok: true, email, role: p.role, password });
  }

  if (p?.action === "reset") {
    const { data: who } = await admin.from("profiles").select("id,email,role").eq("id", String(p.user_id || "")).maybeSingle();
    if (!who) return reply({ error: "That person was not found." }, 404);
    // Setting somebody's password is the same as being able to sign in as them.
    if (who.id === user.id) return reply({ error: "Change your own password in Settings." }, 400);
    if (who.role === "owner") return reply({ error: "An owner's password can only be changed by that owner." }, 403);
    if (who.role === "admin" && myRole !== "owner")
      return reply({ error: "Only an owner can reset an admin's password." }, 403);
    const password = temporaryPassword();
    const { error } = await admin.auth.admin.updateUserById(who.id, {
      password, user_metadata: { temp_password: true },
    });
    if (error) return reply({ error: error.message }, 400);
    return reply({ ok: true, email: who.email, role: who.role, password });
  }

  return reply({ error: "Unknown action." }, 400);
});
