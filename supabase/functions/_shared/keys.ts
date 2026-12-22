// Keys an owner connected on the Integrations page, read from Vault. A key saved
// there wins over the Edge Function secret of the same name, so replacing one on
// the page takes effect; the secret is still used when nothing is saved.
const cache = new Map<string, { at: number; value: string }>();
const FRESH_MS = 30_000;

export async function savedKeys(names: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const stale = names.filter((n) => now - (cache.get(n)?.at ?? 0) > FRESH_MS);
  if (stale.length) {
    try {
      const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
      const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/connection_secrets`, {
        method: "POST",
        headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" },
        body: JSON.stringify({ names: stale }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(String(res.status));
      const got = await res.json();
      for (const n of stale) cache.set(n, { at: now, value: String(got[n] ?? "") });
    } catch (e) {
      // Never stop the work over this: fall back to what is already known.
      console.error("saved keys could not be read:", e instanceof Error ? e.message : e);
    }
  }
  const out: Record<string, string> = {};
  for (const n of names) out[n] = cache.get(n)?.value || Deno.env.get(n) || "";
  return out;
}

/** Refreshes a { provider: key } object in place from a { provider: NAME } one. */
export async function fillKeys(keys: Record<string, string>, names: Record<string, string>) {
  const got = await savedKeys(Object.values(names));
  for (const [id, name] of Object.entries(names)) keys[id] = got[name];
}
