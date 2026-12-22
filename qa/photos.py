"""Reading the owner's photographs: what a missing one costs.

On 11 December four image runs died in a row, three seconds apart, with nothing
to show the owner but "Could not read the photo (400)". The cause was not the
model and not concurrency: saving the piece renames every photograph into its
final product path, and the still-open wizard went on shooting from the old
names. Storage answers 400 for an object that is not there, and one unreadable
source aborted the whole run before a single frame was made.

So two rules now, and this file holds both to account:

  a momentary refusal is retried, an absence is not -- retrying cannot bring
  back a file that has been renamed;

  and one unreadable photograph costs that photograph, not the shoot.

`asInline` is sliced out of the real function and run here, so these cases
cannot drift from the code that is deployed.
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FN = os.path.join(ROOT, "supabase", "functions", "launch-assist", "index.ts")

problems = []


def shape_problems():
    """The run must survive a photograph it cannot read."""
    out = []
    s = open(FN, encoding="utf-8").read()
    try:
        loop = s[s.index("const sources: Inline[] = [];"):s.index("const assemble = partsBlock")]
    except ValueError:
        return ["the source-gathering loop is no longer where this file expects it; "
                "fix the slice rather than this message"]

    if "try { im = await asInline(u); }" not in loop:
        out.append("the source loop calls asInline without catching it, so one renamed "
                   "photograph still throws away the whole run")
    if "continue;" not in loop:
        out.append("the source loop does not skip an unreadable photograph")
    if "if (!sources.length)" not in loop:
        out.append("nothing checks that at least one photograph survived, so a shoot "
                   "could be attempted with no reference at all")

    after = s[s.index("const failed: string[] = []"):][:600]
    if "unreadable" not in after:
        out.append("a skipped photograph is never reported back, so the owner sees a "
                   "frame shot from fewer references and is told nothing")

    page = os.path.join(ROOT, "app", "(app)", "launch", "page.jsx")
    src = open(page, encoding="utf-8").read()
    if "const busy = thinking !== '' || saving;" not in src:
        out.append("the launch page has no single idea of being busy, so a control "
                   "can still be live while a save renames the photographs")
    # Every control that reads a photograph must be shut while a save runs.
    # Matching the whole `disabled={...}` expression, not just its start: the
    # first version of this check looked for `disabled={Boolean(thinking)}` and
    # so walked straight past `disabled={!redo.text.trim() || Boolean(thinking)}`,
    # which is the shape most of them actually have.
    live = [g.strip() for g in re.findall(r"disabled=\{([^{}]*)\}", src, re.S)
            if "thinking" in g and "busy" not in g]
    if live:
        out.append("%d control(s) on the launch page still gate on `thinking` alone, so "
                   "they stay live while a save renames the photographs: %r"
                   % (len(live), live[:3]))
    return out


def pure_source():
    s = open(FN, encoding="utf-8").read()
    start = s.index("function b64(")
    end = s.index("async function brandContext")
    chunk = s[start:end]
    for name in ("const sleep", "async function asInline"):
        if name not in chunk:
            raise SystemExit("photos.py slices between `function b64(` and "
                             "`async function brandContext`, and %r is no longer in "
                             "there. The file was reordered; fix the slice." % name)
    return chunk


HARNESS = r"""
__SLICED_SOURCE__

const out = [];
function t(name, got, want) { out.push({ name, got, want }); }

// A stub that answers with whatever the case asks for, and counts the tries.
function stub(plan) {
  let i = 0;
  globalThis.__tries = 0;
  globalThis.fetch = async () => {
    globalThis.__tries++;
    const step = plan[Math.min(i++, plan.length - 1)];
    if (step === "throw") throw new Error("socket hang up");
    if (typeof step === "object") {
      return { ok: true, status: 200,
               headers: { get: () => step.mime || "image/jpeg" },
               arrayBuffer: async () => new ArrayBuffer(step.bytes) };
    }
    return { ok: false, status: step,
             headers: { get: () => null },
             arrayBuffer: async () => new ArrayBuffer(0) };
  };
}

async function run(plan) {
  stub(plan);
  try {
    const r = await asInline("https://x.test/storage/v1/object/public/p/a%20photo.jpg");
    return { ok: true, mime: r.mime, tries: globalThis.__tries };
  } catch (e) {
    return { ok: false, message: e.message, tries: globalThis.__tries };
  }
}

(async () => {
  // Works first time: one try, no retry.
  let r = await run([{ bytes: 1000 }]);
  t("a readable photograph: succeeds", r.ok, true);
  t("a readable photograph: one try only", r.tries, 1);

  // A momentary refusal is ridden out.
  r = await run([500, 500, { bytes: 1000 }]);
  t("two refusals then success: succeeds", r.ok, true);
  t("two refusals then success: three tries", r.tries, 3);

  // A dropped connection is ridden out too.
  r = await run(["throw", { bytes: 1000 }]);
  t("a dropped connection then success: succeeds", r.ok, true);

  // Gone is gone. Retrying a renamed file is pure waste.
  r = await run([400]);
  t("a 400: fails", r.ok, false);
  t("a 400: is not retried", r.tries, 1);
  t("a 400: says the file is not in storage",
    /not in storage any more/.test(r.message || ""), true);
  t("a 400: says saving renames photographs",
    /renamed when the piece is saved/.test(r.message || ""), true);
  t("a 400: does not just print a status code",
    /^Could not read the photo \(400\)\.$/.test(r.message || ""), false);
  t("a 400: names the photograph, decoded",
    /a photo\.jpg/.test(r.message || ""), true);

  r = await run([404]);
  t("a 404: fails", r.ok, false);
  t("a 404: is not retried", r.tries, 1);

  // A server that stays broken is given up on, and says how many tries.
  r = await run([503, 503, 503]);
  t("a server that stays broken: fails", r.ok, false);
  t("a server that stays broken: three tries", r.tries, 3);
  t("a server that stays broken: says it gave up",
    /after 3 tries/.test(r.message || ""), true);

  // Too big to send is a different problem, and not retried.
  r = await run([{ bytes: 5000000 }]);
  t("an oversized photograph: fails", r.ok, false);
  t("an oversized photograph: says to re-upload",
    /too large|Re-upload/.test(r.message || ""), true);
  t("an oversized photograph: one try only", r.tries, 1);

  console.log(JSON.stringify(out));
})();
"""


def run_cases():
    js = HARNESS.replace("__SLICED_SOURCE__", pure_source())
    built = subprocess.run(
        ["npx", "--yes", "esbuild", "--loader=ts", "--format=cjs", "--log-level=error"],
        input=js, capture_output=True, text=True, cwd=ROOT)
    if built.returncode != 0:
        raise SystemExit("could not transpile the sliced source:\n" + built.stderr)
    ran = subprocess.run(["node", "-e", built.stdout],
                         capture_output=True, text=True, cwd=ROOT)
    if ran.returncode != 0:
        raise SystemExit("the sliced source threw:\n" + (ran.stderr or ran.stdout))
    line = [l for l in ran.stdout.strip().splitlines() if l.startswith("[")]
    if not line:
        raise SystemExit("no result from the harness:\n" + ran.stdout)
    return json.loads(line[-1])


problems += shape_problems()
for case in run_cases():
    if case["got"] != case["want"]:
        problems.append("%s\n    got %r, expected %r"
                        % (case["name"], case["got"], case["want"]))

print("=== photos: %d problem(s)" % len(problems))
for p in problems:
    print(p)
sys.exit(1 if problems else 0)
