#!/usr/bin/env python3
"""What a competitor scan actually reads off a page.

competitor-scan has one job that is easy to get quietly wrong: pull the right
strings out of someone else's markup. A regex that matches the first meta tag
instead of the description, or a term list that comes back as 'shop', 'new' and
'cart', produces a scan that looks successful and tells you nothing.

The parsing is pure, so no browser is needed -- and the functions are sliced out
of the deployed source rather than copied, so these checks cannot drift away
from what actually runs.
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "supabase/functions/competitor-scan/index.ts")

problems = []


def _slice(start_marker, end_marker):
    text = open(SRC, encoding="utf-8").read()
    try:
        return text[text.index(start_marker):text.index(end_marker)]
    except ValueError:
        raise SystemExit("teardown.py could not find %r..%r in competitor-scan; the file was "
                         "reordered, so fix the slice rather than this message."
                         % (start_marker, end_marker))


def _run_js(source):
    open("/tmp/_slice.ts", "w", encoding="utf-8").write(source)
    out = subprocess.run(["npx", "--yes", "esbuild", "/tmp/_slice.ts", "--loader:.ts=ts",
                          "--format=cjs", "--platform=node", "--log-level=error",
                          "--outfile=/tmp/_slice.cjs"], cwd=ROOT, capture_output=True, text=True)
    if out.returncode:
        raise SystemExit("teardown.py could not compile a slice:\n" + out.stderr[:800])
    res = subprocess.run(["node", "/tmp/_slice.cjs"], capture_output=True, text=True)
    if res.returncode:
        raise SystemExit("teardown.py could not run a slice:\n" + res.stderr[:800])
    return json.loads(res.stdout)


def pure_source():
    """`const UA` to `const json`, which is contiguous and is all the parsing."""
    text = open(SRC, encoding="utf-8").read()
    start = text.index("const UA =")
    end = text.index("const json =")
    chunk = text[start:end]
    for name in ("const CRAFT", "const STOP", "const strip", "const all",
                 "function meta", "function terms"):
        if name not in chunk:
            raise SystemExit(
                "teardown.py slices the source between `const UA` and `const json`, "
                "and %r is no longer in there. The file was reordered; fix the "
                "slice rather than this message." % name)
    return chunk


# A page built the way a real shop builds one: the description meta written with
# its attributes in the awkward order, a stray meta first to see whether the
# matcher takes the wrong one, script and style that must not reach the text,
# and craft words that only appear once against commerce words repeated.
PAGE = """<!doctype html><html><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>  Kadhua Banarasi  &amp; Katan Silk | Example  </title>
<meta content="Handwoven kadhua banarasi in pure katan silk, made on the loom in Varanasi." name="description">
<meta property="og:title" content="Kadhua Banarasi">
<link rel="canonical" href="https://example.test/kadhua">
<style>.x{content:"zzzstyle"}</style>
<script>var a = "zzzscript"; var b = "shop shop shop";</script>
</head><body>
<h1>The Kadhua Loom</h1>
<h2>Katan Silk</h2><h2>The Pallu</h2>
<img src="a.jpg" alt="A sozni shawl, hand embroidered">
<p>Shop now. Shop the new collection. Shop sale. Add to cart. Shop more.</p>
<p>Each naqsha is drawn before the weaver begins. Shop now.</p>
<script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer"}}</script>
</body></html>"""

HARNESS = r"""
%s

const html = %s;
const out = {};
out.title = strip(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "") || null;
out.desc = meta(html, "description");
out.og = meta(html, "og:title");
out.canonical = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1] ?? null;
out.h1 = all(html, /<h1[^>]*>([\s\S]*?)<\/h1>/gi);
out.h2 = all(html, /<h2[^>]*>([\s\S]*?)<\/h2>/gi);
out.schema = [...new Set([...html.matchAll(/"@type"\s*:\s*"([^"]+)"/g)].map((m) => m[1]))];
out.alts = [...html.matchAll(/<img[^>]+alt=["']([^"']{3,})["']/gi)].map((m) => strip(m[1]));
out.text = strip(html);

// Composed exactly as the function composes it: one pass per placement, not one
// pass over the page. Running it over the body alone would miss alt text, which
// is an attribute and is stripped away with its tag.
out.rows = [];
const push = (src, placement, cap) => {
  for (const t of terms(src, cap)) out.rows.push({ ...t, placement });
};
push(out.title ?? "", "title", 12);
push(out.desc ?? "", "meta", 12);
push(out.h1.join(" "), "h1", 15);
push(out.h2.join(" "), "h2", 25);
push(out.alts.join(" "), "alt", 25);
push(out.text, "body", 60);
out.body_terms = terms(out.text, 12);
console.log(JSON.stringify(out));
"""


def run():
    src = pure_source()
    js = HARNESS % (src, json.dumps(PAGE))
    path = "/tmp/_teardown.ts"
    open(path, "w", encoding="utf-8").write(js)
    out = subprocess.run(
        ["npx", "--yes", "esbuild", path, "--loader:.ts=ts", "--format=cjs",
         "--platform=node", "--log-level=error", "--outfile=/tmp/_teardown.cjs"],
        cwd=ROOT, capture_output=True, text=True)
    if out.returncode:
        raise SystemExit("teardown.py could not compile the sliced source:\n" + out.stderr[:800])
    res = subprocess.run(["node", "/tmp/_teardown.cjs"], capture_output=True, text=True)
    if res.returncode:
        raise SystemExit("teardown.py could not run the sliced source:\n" + res.stderr[:800])
    got = json.loads(res.stdout)

    # 1. The strings that matter, including the meta written in the awkward
    # attribute order -- the one a single-pattern matcher misses.
    if got["title"] != "Kadhua Banarasi & Katan Silk | Example":
        problems.append("title came out %r" % got["title"])
    if not (got["desc"] or "").startswith("Handwoven kadhua banarasi"):
        problems.append("the description meta was not read (attributes in the reverse order): %r" % got["desc"])
    if got["og"] != "Kadhua Banarasi":
        problems.append("og:title came out %r" % got["og"])
    if got["canonical"] != "https://example.test/kadhua":
        problems.append("canonical came out %r" % got["canonical"])
    if got["h1"] != ["The Kadhua Loom"]:
        problems.append("h1 came out %r" % got["h1"])
    if got["h2"] != ["Katan Silk", "The Pallu"]:
        problems.append("h2 came out %r" % got["h2"])
    if sorted(got["schema"]) != ["Offer", "Product"]:
        problems.append("schema types came out %r" % got["schema"])
    if not got["alts"] or "sozni" not in got["alts"][0]:
        problems.append("image alt text was not read: %r" % got["alts"])

    # 2. Script and style never reach the text. If they do, a shop's analytics
    # payload becomes its vocabulary.
    for ghost in ("zzzscript", "zzzstyle"):
        if ghost in got["text"]:
            problems.append("%s leaked out of a script or style tag into the page text" % ghost)

    # 3. The point of the whole exercise: craft words rank above commerce words
    # even when the commerce words are far more frequent. 'shop' appears five
    # times in the body and must still lose to a craft word used once.
    rows = got["rows"]
    names = {r["term"] for r in rows}
    craft = {r["term"] for r in rows if r["craft"]}
    if "shop" in names:
        problems.append("'shop' survived the stop list")
    for want in ("kadhua", "banarasi", "katan", "naqsha", "sozni", "loom", "weaver", "pallu"):
        if want not in names:
            problems.append("craft word %r was not found at all" % want)
        elif want not in craft:
            problems.append("craft word %r was found but not tagged as craft" % want)

    # Placement is what separates a target from prose, so a term found in the
    # title must be stored as a title term and not flattened into the body.
    where = {}
    for r in rows:
        where.setdefault(r["term"], set()).add(r["placement"])
    if "title" not in where.get("kadhua", set()):
        problems.append("'kadhua' is in the page title but was not recorded at that placement: %r"
                        % sorted(where.get("kadhua", [])))
    if where.get("sozni") != {"alt"}:
        problems.append("'sozni' appears only in image alt text but was recorded at %r"
                        % sorted(where.get("sozni", [])))

    # Craft words rank above commerce words within a placement even when the
    # commerce words are far more frequent: 'shop' is in the body five times.
    body = [t["term"] for t in got["body_terms"]]
    body_craft = [t["term"] for t in got["body_terms"] if t["craft"]]
    if body_craft and body[:len(body_craft)] != body_craft:
        problems.append("craft words did not sort above the rest in the body: %r" % body[:8])

    # --- the guard on which addresses may be read ------------------------
    #
    # publicSite() decides what the scanner is allowed to fetch, and readPage()
    # re-runs it on every redirect hop, so a competitor redirecting to an
    # internal address is caught rather than followed. It is the one piece of
    # this function where a silent regression is a security problem rather than
    # a wrong number, and it had no test.
    guard = _slice("function publicSite(", "async function readPage(")
    probe = guard + """
const out = [];
for (const c of %s) {
  try { publicSite(c); out.push([c, true]); } catch { out.push([c, false]); }
}
console.log(JSON.stringify(out));
"""
    allow = ["https://ekaya.in", "http://example.com/path", "https://sub.domain.co.uk/x?y=1"]
    deny = [
        "http://localhost", "http://localhost:3000", "http://127.0.0.1", "http://127.0.0.1:8000",
        # the cloud metadata endpoint, which is the address an SSRF is usually aimed at
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.5", "http://192.168.1.1", "http://172.16.0.1", "http://[::1]",
        "https://metadata.google.internal", "https://box.local", "https://x.lan", "https://y.home",
        # a port, and credentials smuggled into the authority
        "https://example.com:8080", "https://user:pass@example.com",
        # a bare host with no dot, and an address written in hex or decimal
        "http://intranet", "https://0x7f000001", "http://2130706433",
        # not the web at all
        "file:///etc/passwd", "ftp://example.com", "gopher://example.com",
    ]
    verdicts = dict(_run_js(probe % json.dumps(allow + deny)))
    for url in allow:
        if verdicts.get(url) is not True:
            problems.append("publicSite rejects the ordinary public address %s" % url)
    for url in deny:
        if verdicts.get(url) is not False:
            problems.append("publicSite ACCEPTS %s — the scanner could be pointed at it" % url)

    print("=== teardown: %d problem(s) in %d terms across %d placements ==="
          % (len(problems), len(rows), len({r["placement"] for r in rows})))
    for p in problems:
        print("  " + p)
    sys.exit(1 if problems else 0)


run()
