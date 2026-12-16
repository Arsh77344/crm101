// Advances one queued launch by one stage, then returns.
//
// Called on a schedule by pg_cron, not by a person, so the browser no longer
// has to stay open for a batch to finish. Closing the laptop halfway through
// ten pieces used to lose the work after paying for it.
//
// ONE STAGE PER INVOCATION, deliberately. An edge function has a wall-clock
// limit and a single piece with six photographs already runs close to it, so
// a function that tried to finish a whole job -- let alone a whole batch --
// would time out in the middle, which is the expensive failure this exists to
// prevent. A tick does one small thing and leaves the rest for the next tick.
//
// It orchestrates launch-assist over HTTP rather than reimplementing it. There
// is one copy of the logic that knows how to photograph a piece, and this is
// not it.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const URL_BASE = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

// Photos -> Imagery -> Copy -> Pricing -> Review. Review is where a person
// takes over, so that is where the queue stops: nothing is published without
// somebody looking at it.
const NEXT: Record<string, string> = {
  Photos: "Imagery", Imagery: "Copy", Copy: "Pricing", Pricing: "Review",
};

async function assist(body: unknown) {
  const res = await fetch(`${URL_BASE}/functions/v1/launch-assist`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SERVICE}`,
      apikey: SERVICE,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(170_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.error) {
    throw new Error(data?.error || `launch-assist returned ${res.status}`);
  }
  return data;
}

Deno.serve(async (req) => {
  const admin = createClient(URL_BASE, SERVICE);

  // The caller is a cron job, which cannot present a signed-in user's token.
  // It presents a secret that Postgres generated and Vault holds; this asks
  // the database whether it matches rather than reading the value, so the
  // secret never exists outside the database.
  const presented = req.headers.get("x-runner-secret") ?? "";
  const { data: ok, error: authErr } = await admin.rpc("runner_secret_ok", { presented });
  if (authErr) return json({ error: "Could not check the runner secret." }, 500);
  if (ok !== true) return json({ error: "Not authorised." }, 401);

  // setof, so "nothing to claim" is zero rows. It used to return a bare
  // composite, which PostgREST rendered as a row of null columns -- truthy,
  // so this check passed and the tick went on to run a stage against a null
  // product. The first live call did exactly that.
  const { data: claimed, error: claimErr } = await admin.rpc("claim_launch_job");
  if (claimErr) return json({ error: claimErr.message }, 500);
  const job = Array.isArray(claimed) ? claimed[0] : claimed;
  if (!job?.job_id) return json({ ok: true, idle: true });

  const stage: string = job.stage || "Photos";
  let moved = stage;

  try {
    const { data: piece, error: pieceErr } = await admin
      .from("products").select("*").eq("product_id", job.product_id).maybeSingle();
    if (pieceErr || !piece) throw new Error("The piece this job points at is gone.");

    // The photographs the owner uploaded, never the ones we generated: feeding
    // a generated frame back in as a source compounds its mistakes.
    const { data: shots } = await admin
      .from("product_images")
      .select("public_url, part, created_at")
      .eq("product_id", job.product_id)
      .not("generated", "is", true)
      .order("created_at");
    const images = (shots ?? []).map((s: any) => s.public_url).filter(Boolean);
    const parts = (shots ?? []).map((s: any) => s.part || "Unlabelled");

    if (stage === "Photos") {
      if (!images.length) throw new Error("No photographs on this piece yet.");
      await assist({
        action: "images",
        provider: job.ai_provider || "gemini",
        mode: job.imagery_mode || "Catalogue",
        count: job.imagery_count || 1,
        look_id: job.look_id || null,
        check: true,
        piece, brief: job.brief || "", images, parts,
        job_id: job.job_id,
      });
    } else if (stage === "Imagery") {
      await assist({
        action: "copy", provider: job.ai_provider || "openai",
        piece, brief: job.brief || "", images, parts, job_id: job.job_id,
      });
    } else if (stage === "Copy") {
      await assist({
        action: "price", provider: job.ai_provider || "openai",
        piece, brief: job.brief || "", job_id: job.job_id,
      });
    }

    moved = NEXT[stage] ?? "Review";
    const done = moved === "Review";
    await admin.from("launch_jobs").update({
      stage: moved,
      queue_state: done ? "Done" : "Queued",
      claimed_at: null,
      finished_at: done ? new Date().toISOString() : null,
      last_error: null,
      message: done ? "Ready for you to review." : `Finished ${stage}.`,
    }).eq("job_id", job.job_id);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // Three attempts, then it stops and says so. A job that retries for ever
    // spends money for ever, and these calls are not cheap.
    const spent = (job.attempts ?? 1) >= 3;
    await admin.from("launch_jobs").update({
      queue_state: spent ? "Failed" : "Queued",
      claimed_at: null,
      last_error: message,
      message: spent ? `Gave up after 3 attempts: ${message}` : `Attempt failed: ${message}`,
      finished_at: spent ? new Date().toISOString() : null,
    }).eq("job_id", job.job_id);
    await settleBatch(admin, job.batch_id);
    return json({ ok: false, job_id: job.job_id, stage, error: message, gave_up: spent });
  }

  await settleBatch(admin, job.batch_id);
  return json({ ok: true, job_id: job.job_id, from: stage, to: moved });
});

// The batch's own state is whatever its jobs add up to, recomputed rather than
// remembered, so a job that fails cannot leave the batch claiming success.
async function settleBatch(admin: any, batchId: string | null) {
  if (!batchId) return;
  const { data } = await admin.from("batch_progress").select("*").eq("batch_id", batchId).maybeSingle();
  if (!data) return;
  const state = data.jobs === 0 ? "Queued"
    : data.done + data.failed >= data.jobs ? (data.failed ? "Failed" : "Done")
    : data.running ? "Running" : "Queued";
  await admin.from("launch_batches").update({ state }).eq("batch_id", batchId);
}
