# Competitors: what was read off their site, and what a person observed.
#
# The assertion this file exists for is the one at the bottom of the checklist:
# a scan that FAILED and a page with no craft words on it look identical in a
# term count, and they are opposite findings. One means "could not reach them",
# the other means "they are not selling on craft". A page that renders a failed
# read as an empty result would quietly turn an outage into a conclusion.
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

BASE = os.environ.get("QA_BASE", "http://127.0.0.1:9804/crm101")
USER = {"id": "11111111-1111-1111-1111-111111111111", "email": "owner@test.local",
        "aud": "authenticated", "role": "authenticated", "app_metadata": {}, "user_metadata": {}}
SESSION = {"access_token": "fake", "token_type": "bearer", "expires_in": 3600,
           "expires_at": 9999999999, "refresh_token": "fake", "user": USER}

# One of each tier, and one with no website at all.
WHO = [
  {"competitor_id": "K-RIVAL", "name": "Ekaya Banaras", "site": "https://ekaya.test",
   "segment": "Textile", "tier": "Rival",
   "positioning": "A modern custodian of Banarasi weaving.",
   "source_url": "https://example.test/source", "why_watch": "Same cloth, same city.",
   "active": True, "created_at": "2026-12-14T00:00:00Z", "created_by": None},
  {"competitor_id": "K-REF", "name": "Zoya", "site": "https://zoya.test",
   "segment": "Jewellery", "tier": "Reference",
   "positioning": "Story-driven high jewellery.", "source_url": None,
   "why_watch": "Studied, not answered.", "active": True,
   "created_at": "2026-12-14T00:00:00Z", "created_by": None},
  {"competitor_id": "K-VOL", "name": "Suta", "site": None,
   "segment": "Multi-category", "tier": "Volume",
   "positioning": "Mid-premium craft storytelling at scale.", "source_url": None,
   "why_watch": "They own the vocabulary.", "active": True,
   "created_at": "2026-12-14T00:00:00Z", "created_by": None},
]

# K-RIVAL read cleanly. K-REF's newest read FAILED -- that is the case the page
# must not render as "nothing found".
SCANS = {
  "K-RIVAL": [{"scan_id": "S1", "competitor_id": "K-RIVAL", "url": "https://ekaya.test",
    "page_kind": "Home", "http_status": 200, "title": "Ekaya Banaras — Handwoven Katan Silk",
    "meta_description": "Kadhua banarasi woven on the loom in Varanasi.",
    "canonical": None, "og_title": None, "og_description": None,
    "h1": ["The Kadhua Loom"], "h2": ["Katan Silk", "The Pallu"],
    "schema_types": ["Product", "Offer"], "word_count": 1840, "error": None,
    "fetched_at": "2026-12-14T09:00:00Z"}],
  "K-REF": [{"scan_id": "S2", "competitor_id": "K-REF", "url": "https://zoya.test",
    "page_kind": "Home", "http_status": None, "title": None, "meta_description": None,
    "canonical": None, "og_title": None, "og_description": None, "h1": [], "h2": [],
    "schema_types": [], "word_count": None,
    "error": "The site did not answer within 20 seconds.",
    "fetched_at": "2026-12-14T09:05:00Z"}],
  "K-VOL": [],
}

TERMS = {
  "S1": [
    {"term_id": "T1", "competitor_id": "K-RIVAL", "scan_id": "S1", "term": "kadhua",
     "placement": "title", "hits": 1, "craft": True},
    {"term_id": "T2", "competitor_id": "K-RIVAL", "scan_id": "S1", "term": "banarasi",
     "placement": "h1", "hits": 3, "craft": True},
    {"term_id": "T3", "competitor_id": "K-RIVAL", "scan_id": "S1", "term": "katan",
     "placement": "meta", "hits": 2, "craft": True},
    {"term_id": "T4", "competitor_id": "K-RIVAL", "scan_id": "S1", "term": "heritage",
     "placement": "body", "hits": 9, "craft": False},
  ],
}

NOTES = {
  "K-RIVAL": [{"note_id": "N1", "competitor_id": "K-RIVAL", "kind": "Ad",
    "observed_on": "2026-12-10", "body": "Running a wedding-season carousel.",
    "source_url": "https://example.test/ad", "created_at": "2026-12-10T00:00:00Z",
    "created_by": None}],
}


def run(slow_scan=False):
    bad = []
    state = {"calls": []}
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        ctx = b.new_context(viewport={"width": 1340, "height": 1100})

        def handler(route):
            req = route.request
            u = req.url
            if "/auth/v1/user" in u:
                return route.fulfill(status=200, content_type="application/json", body=json.dumps(USER))
            if "/auth/v1/token" in u:
                return route.fulfill(status=200, content_type="application/json", body=json.dumps(SESSION))
            if "/functions/v1/competitor-scan" in u:
                try: body = json.loads(req.post_data or "{}")
                except Exception: body = {}
                state["calls"].append(body)
                if slow_scan:
                    # Long enough to look at the page while it is working.
                    page.wait_for_timeout(1500)
                return route.fulfill(status=200, content_type="application/json",
                                     body=json.dumps({"scan_id": "S9", "terms": 12}))
            if "/functions/v1/" in u:
                return route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True}))

            t = (re.search(r"/rest/v1/([a-z_]+)", u) or [None, ""])[1]
            if req.method in ("POST", "PATCH"):
                try: sent = json.loads(req.post_data or "[]")
                except Exception: sent = []
                return route.fulfill(status=201, content_type="application/json",
                                     body=json.dumps(sent if isinstance(sent, list) else [sent]))
            who = (re.search(r"competitor_id=eq\.([A-Za-z0-9-]+)", u) or [None, ""])[1]
            scan = (re.search(r"scan_id=eq\.([A-Za-z0-9-]+)", u) or [None, ""])[1]
            rows = {"competitors": WHO,
                    "competitor_scans": SCANS.get(who, []),
                    "competitor_terms": TERMS.get(scan, []),
                    "competitor_notes": NOTES.get(who, [])}.get(t, [])
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(rows))

        ctx.route("**/*", lambda r: handler(r) if "supabase" in r.request.url else r.continue_())
        page = ctx.new_page()
        page.add_init_script("localStorage.setItem('sb-stub-auth-token', JSON.stringify(%s));" % json.dumps(SESSION))
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(BASE + "/competitors/", wait_until="networkidle", timeout=20000)
        page.wait_for_timeout(900)

        text = lambda: page.inner_text("body")

        # 1. All three are listed, and the tier pill carries the right tone.
        # Nothing here is ever green: green means done in this app, and watching
        # a competitor is never done.
        for name in ("Ekaya Banaras", "Zoya", "Suta"):
            if name not in text():
                bad.append(f"{name} is not on the list")
        tones = page.eval_on_selector_all(
            ".thread-row .badge",
            "e => e.map(x => [x.textContent.trim(), x.className])")
        want = {"Rival": "b-amber", "Reference": "b-blue", "Volume": ""}
        for label, cls in tones:
            exp = want.get(label)
            if exp is None:
                bad.append(f"unexpected tier pill {label!r}")
            elif exp and exp not in cls:
                bad.append(f"the {label} pill is {cls!r}, expected {exp}")
            elif not exp and re.search(r"b-(green|amber|blue|red)", cls):
                bad.append(f"the {label} pill is coloured {cls!r}, expected plain")
            if "b-green" in cls:
                bad.append(f"the {label} pill is green — nothing about a competitor is done")

        # 2. A clean read shows what they are targeting, with craft words apart
        # from the rest. The split is the entire point of the term table.
        page.get_by_text("Ekaya Banaras", exact=True).first.click()
        page.wait_for_timeout(800)
        t = text()
        for want_s in ("The Kadhua Loom", "Katan Silk", "Product, Offer",
                       "What they are targeting", "Craft vocabulary"):
            if want_s not in t:
                bad.append(f"a clean read does not show {want_s!r}")
        craft_chips = page.eval_on_selector_all(".chip.on", "e => e.map(x => x.textContent.trim())")
        if "heritage" in craft_chips:
            bad.append("'heritage' is not a craft word but was shown as one")
        for w in ("kadhua", "banarasi", "katan"):
            if w not in craft_chips:
                bad.append(f"craft word {w!r} is missing from the craft column")

        # 3. THE ONE. A failed read must read as a failure with its reason --
        # never as a page with nothing on it.
        page.get_by_text("Zoya", exact=True).first.click()
        page.wait_for_timeout(800)
        t = text()
        if "did not answer within 20 seconds" not in t:
            bad.append("a failed read does not show why it failed")
        if "Not read yet" in t:
            bad.append("a failed read is being shown as 'Not read yet' — an outage read as a finding")
        if "Craft vocabulary" in t:
            bad.append("a failed read still shows a craft column, which would read as 'no craft words'")
        fail_badge = page.eval_on_selector_all(".badge", "e => e.map(x => [x.textContent.trim(), x.className])")
        if not any(lbl == "Failed" and "b-red" in cls for lbl, cls in fail_badge):
            bad.append("a failed read is not marked Failed in red")

        # 4. No website: the scan cannot run, and the page says so rather than
        # failing when it is pressed.
        page.get_by_text("Suta", exact=True).first.click()
        page.wait_for_timeout(700)
        if "No website recorded" not in text():
            bad.append("a competitor with no site does not say so")
        btn = page.get_by_role("button", name=re.compile("Read their site"))
        if btn.count() and not btn.first.is_disabled():
            bad.append("the scan button is live for a competitor with no website")

        # 5. The limit is stated where an ad gets recorded, not buried. The Meta
        # Ad Library will not return Indian commercial ads through its API, so
        # an ad row here is always a person looking at a page on a date.
        page.get_by_text("Ekaya Banaras", exact=True).first.click()
        page.wait_for_timeout(700)
        if "will not" not in text() or "Ad Library" not in text():
            bad.append("the page does not say that ad observations are made by hand")
        if "Running a wedding-season carousel." not in text():
            bad.append("a recorded observation is not shown")

        ctx.unroute_all(behavior="ignoreErrors")
        if errs:
            bad.append("page errors: " + "; ".join(errs[:3]))
        b.close()
    return bad


def busy_check():
    """While a scan runs, every control goes dark together.

    The launch page's lost photographs came from exactly this: disabling the
    button that starts the work and leaving the others live.
    """
    bad = []
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        ctx = b.new_context(viewport={"width": 1340, "height": 1100})
        page = ctx.new_page()

        def handler(route):
            u = route.request.url
            if "/auth/v1/user" in u:
                return route.fulfill(status=200, content_type="application/json", body=json.dumps(USER))
            if "/auth/v1/token" in u:
                return route.fulfill(status=200, content_type="application/json", body=json.dumps(SESSION))
            if "/functions/v1/competitor-scan" in u:
                page.wait_for_timeout(2000)
                return route.fulfill(status=200, content_type="application/json",
                                     body=json.dumps({"scan_id": "S9", "terms": 12}))
            t = (re.search(r"/rest/v1/([a-z_]+)", u) or [None, ""])[1]
            who = (re.search(r"competitor_id=eq\.([A-Za-z0-9-]+)", u) or [None, ""])[1]
            scan = (re.search(r"scan_id=eq\.([A-Za-z0-9-]+)", u) or [None, ""])[1]
            rows = {"competitors": WHO, "competitor_scans": SCANS.get(who, []),
                    "competitor_terms": TERMS.get(scan, []),
                    "competitor_notes": NOTES.get(who, [])}.get(t, [])
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(rows))

        ctx.route("**/*", lambda r: handler(r) if "supabase" in r.request.url else r.continue_())
        page.add_init_script("localStorage.setItem('sb-stub-auth-token', JSON.stringify(%s));" % json.dumps(SESSION))
        page.goto(BASE + "/competitors/", wait_until="networkidle", timeout=20000)
        page.wait_for_timeout(900)
        page.get_by_text("Ekaya Banaras", exact=True).first.click()
        page.wait_for_timeout(700)
        page.get_by_role("button", name=re.compile("Read their site")).first.click(no_wait_after=True)
        page.wait_for_timeout(500)
        # Scoped two ways. To .content, because the chrome's global search is
        # not this page's control. And to things that ACT -- buttons that write
        # or fire, and the fields they write from. Selecting another competitor
        # or filtering the list is a read: freezing those would be the opposite
        # mistake, a workspace that locks its own navigation while one panel
        # loads.
        live = page.eval_on_selector_all(
            ".content .btn:not([disabled]), .content input:not([disabled]), "
            ".content select:not([disabled])",
            "e => e.map(x => (x.textContent || x.placeholder || x.tagName).trim().slice(0, 28))")
        # ...and the reads stay reachable, which is the other half of the rule.
        frozen = page.eval_on_selector_all(
            ".content .chip[disabled], .content .thread-row[disabled]", "e => e.length")
        if frozen:
            bad.append(f"{frozen} selection controls were frozen during a scan — "
                       "choosing another competitor is a read, not a write")
        ctx.unroute_all(behavior="ignoreErrors")
        if live:
            bad.append("while a scan runs these are still live: %r" % live[:6])
        b.close()
    return bad


problems = run() + busy_check()
print("=== competitors: %d problem(s) ===" % len(problems))
for p in problems:
    print("  " + p)
sys.exit(1 if problems else 0)
