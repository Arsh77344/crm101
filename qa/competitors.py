# Competitors: the category switcher, and the time-on-air ladder.
#
# Two assertions carry this file.
#
# 1. A FAILED read and a page with nothing on it look identical in a term count,
#    and they are opposite findings. One means "could not reach them", the other
#    means "they are not selling on craft". Rendering the first as the second
#    turns an outage into a conclusion.
#
# 2. The tier is arithmetic on dates, and the whole tab rests on it. If 'Gold'
#    can appear on a nine-day-old ad, every judgement built on top is wrong, and
#    nothing on screen would say so.
import json, os, re, sys
from urllib.parse import unquote
from playwright.sync_api import sync_playwright

BASE = os.environ.get("QA_BASE", "http://127.0.0.1:9804/crm101")
USER = {"id": "11111111-1111-1111-1111-111111111111", "email": "owner@test.local",
        "aud": "authenticated", "role": "authenticated", "app_metadata": {}, "user_metadata": {}}
SESSION = {"access_token": "fake", "token_type": "bearer", "expires_in": 3600,
           "expires_at": 9999999999, "refresh_token": "fake", "user": USER}

CATS = [
  {"category_id": "C-CLO", "slug": "clothing",  "name": "Clothing",  "sort_order": 10, "active": True},
  {"category_id": "C-JEW", "slug": "jewellery", "name": "Jewellery", "sort_order": 20, "active": True},
]

WHO = [
  {"competitor_id": "K-CLOTH", "name": "Ekaya Banaras", "site": "https://ekaya.test",
   "segment": "Textile", "tier": "Rival", "positioning": "Banarasi, remade.",
   "source_url": None, "why_watch": "Same cloth, same city.", "active": True,
   "created_at": "2026-12-14T00:00:00Z", "created_by": None},
  {"competitor_id": "K-JEWEL", "name": "Zoya", "site": "https://zoya.test",
   "segment": "Jewellery", "tier": "Reference", "positioning": "Story-driven high jewellery.",
   "source_url": None, "why_watch": "Studied, not answered.", "active": True,
   "created_at": "2026-12-14T00:00:00Z", "created_by": None},
  # In BOTH categories, which is the case a single `segment` column could not
  # express and the reason the join table exists.
  {"competitor_id": "K-BOTH", "name": "Suta", "site": None,
   "segment": "Multi-category", "tier": "Volume", "positioning": "Craft at scale.",
   "source_url": None, "why_watch": "They own the vocabulary.", "active": True,
   "created_at": "2026-12-14T00:00:00Z", "created_by": None},
]

LINKS = [
  {"competitor_id": "K-CLOTH", "category_id": "C-CLO"},
  {"competitor_id": "K-JEWEL", "category_id": "C-JEW"},
  {"competitor_id": "K-BOTH",  "category_id": "C-CLO"},
  {"competitor_id": "K-BOTH",  "category_id": "C-JEW"},
]

# One ad per rung of the ladder, with the duration the view would have computed.
# The boundaries are the ones that matter: 7/8 and 89/90 are where a tier
# changes, and an off-by-one in the thresholds shows up here and nowhere else.
def _ad(i, who, days, tier, hook, head):
    return {"ad_id": f"A{i}", "competitor_id": who, "archive_id": f"arc{i}",
            "platform": "Meta", "page_name": None, "display_format": "IMAGE",
            "collation_id": None, "headline": head, "body": None, "cta": "Shop",
            "hook": hook, "landing_url": f"https://x.test/offer{i%2}",
            "landing_canonical": f"https://x.test/offer{i%2}",
            "countries": ["IN"], "source": "browser", "note": None,
            "first_seen": "2026-01-01", "last_seen": "2026-01-02",
            "still_running": True, "created_at": "2026-12-14T00:00:00Z", "created_by": None,
            "duration_days": days, "tier": tier, "times_seen": 3}

ADS = [
  _ad(1, "K-CLOTH", 7,   "New",       "Outcome",      "Seven days old"),
  _ad(2, "K-CLOTH", 8,   "Testing",   "Question",     "Eight days old"),
  _ad(3, "K-CLOTH", 30,  "Winner",    "Social proof", "Thirty days old"),
  _ad(4, "K-JEWEL", 89,  "Gold",      "Contrarian",   "Eighty-nine days old"),
  _ad(5, "K-JEWEL", 120, "Evergreen", "Outcome",      "A hundred and twenty days old"),
]

SCANS = {
  "K-CLOTH": [{"scan_id": "S1", "competitor_id": "K-CLOTH", "url": "https://ekaya.test",
    "page_kind": "Home", "http_status": 200, "title": "Ekaya — Katan Silk",
    "meta_description": "Kadhua banarasi.", "canonical": None, "og_title": None,
    "og_description": None, "h1": ["The Kadhua Loom"], "h2": ["Katan Silk"],
    "schema_types": ["Product"], "word_count": 1840, "error": None,
    "fetched_at": "2026-12-14T09:00:00Z"}],
  # Newest read FAILED. Must not render as "nothing found".
  "K-JEWEL": [{"scan_id": "S2", "competitor_id": "K-JEWEL", "url": "https://zoya.test",
    "page_kind": "Home", "http_status": None, "title": None, "meta_description": None,
    "canonical": None, "og_title": None, "og_description": None, "h1": [], "h2": [],
    "schema_types": [], "word_count": None,
    "error": "The site did not answer within 20 seconds.",
    "fetched_at": "2026-12-14T09:05:00Z"}],
  "K-BOTH": [],
}

TERMS = {"S1": [
  {"term_id": "T1", "competitor_id": "K-CLOTH", "scan_id": "S1", "term": "kadhua",
   "placement": "title", "hits": 1, "craft": True},
  {"term_id": "T2", "competitor_id": "K-CLOTH", "scan_id": "S1", "term": "heritage",
   "placement": "body", "hits": 9, "craft": False},
]}

CATALOGUE = {"K-CLOTH": [
  {"entry_id": "E1", "competitor_id": "K-CLOTH", "url": "https://ekaya.test/p/one",
   "kind": "product", "title": "One", "lastmod": "2026-11-02",
   "first_seen": "2026-12-01", "last_seen": "2026-12-14", "gone": False,
   "created_at": "2026-12-01T00:00:00Z"},
]}

NOTES = {"K-CLOTH": [
  {"note_id": "N1", "competitor_id": "K-CLOTH", "kind": "Ad", "observed_on": "2026-12-10",
   "body": "Wedding-season carousel.", "source_url": "https://example.test/ad",
   "created_at": "2026-12-10T00:00:00Z", "created_by": None}]}

TONE = {"New": "", "Testing": "b-blue", "Winner": "b-accent",
        "Gold": "b-amber", "Evergreen": "b-green"}


def handler(route, page, slow=False):
    req = route.request
    # Decoded: supabase-js percent-encodes the brackets and quotes of an
    # `in.(...)` filter, so matching the raw URL silently finds nothing and the
    # whole category roll-up comes back empty.
    u = unquote(req.url)
    if "/auth/v1/user" in u:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(USER))
    if "/auth/v1/token" in u:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(SESSION))
    if "/functions/v1/competitor-scan" in u:
        if slow:
            page.wait_for_timeout(2000)
        return route.fulfill(status=200, content_type="application/json",
                             body=json.dumps({"scan_id": "S9", "terms": 12}))
    if "/functions/v1/" in u:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True}))

    t = (re.search(r"/rest/v1/([a-z_]+)", u) or [None, ""])[1]
    if req.method in ("POST", "PATCH"):
        try: sent = json.loads(req.post_data or "{}")
        except Exception: sent = {}
        return route.fulfill(status=201, content_type="application/json", body=json.dumps(sent))

    who = (re.search(r"competitor_id=eq\.([A-Za-z0-9-]+)", u) or [None, ""])[1]
    scan = (re.search(r"scan_id=eq\.([A-Za-z0-9-]+)", u) or [None, ""])[1]
    many = re.search(r"competitor_id=in\.\(([^)]*)\)", u)
    if t == "ad_performance":
        if many:
            ids = [x.strip('"') for x in many.group(1).split(",")]
            rows = [a for a in ADS if a["competitor_id"] in ids]
        else:
            rows = [a for a in ADS if a["competitor_id"] == who]
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(rows))
    rows = {"competitors": WHO, "categories": CATS, "competitor_categories": LINKS,
            "competitor_scans": SCANS.get(who, []),
            "competitor_terms": TERMS.get(scan, []),
            "competitor_notes": NOTES.get(who, []),
            "competitor_catalogue": CATALOGUE.get(who, [])}.get(t, [])
    return route.fulfill(status=200, content_type="application/json", body=json.dumps(rows))


def open_page(pw, slow=False):
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={"width": 1400, "height": 1200})
    page = ctx.new_page()
    ctx.route("**/*", lambda r: handler(r, page, slow) if "supabase" in r.request.url else r.continue_())
    page.add_init_script("localStorage.setItem('sb-stub-auth-token', JSON.stringify(%s));" % json.dumps(SESSION))
    page.goto(BASE + "/competitors/", wait_until="networkidle", timeout=20000)
    page.wait_for_timeout(900)
    return b, ctx, page


def names_listed(page):
    return page.eval_on_selector_all(".thread-name", "e => e.map(x => x.textContent.trim())")


def run():
    bad = []
    with sync_playwright() as pw:
        b, ctx, page = open_page(pw)
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))

        # 1. The switcher. Different categories reward different things, so this
        # has to actually change who is on the list -- and a brand that sells in
        # both has to appear under both, which a single column could not do.
        if sorted(names_listed(page)) != ["Ekaya Banaras", "Suta", "Zoya"]:
            bad.append(f"All does not list everyone: {names_listed(page)}")
        page.get_by_role("button", name=re.compile(r"^Clothing")).first.click()
        page.wait_for_timeout(600)
        if sorted(names_listed(page)) != ["Ekaya Banaras", "Suta"]:
            bad.append(f"Clothing lists {names_listed(page)}, expected Ekaya and Suta")
        page.get_by_role("button", name=re.compile(r"^Jewellery")).first.click()
        page.wait_for_timeout(600)
        if sorted(names_listed(page)) != ["Suta", "Zoya"]:
            bad.append(f"Jewellery lists {names_listed(page)}, expected Suta and Zoya")
        if "Suta" not in names_listed(page):
            bad.append("a brand selling in two categories does not appear under both")

        # 2. THE LADDER. Every rung, at its boundary, with the tone it carries.
        page.get_by_role("button", name="All", exact=True).first.click()
        page.wait_for_timeout(800)
        rows = page.eval_on_selector_all(
            "table.table tbody tr",
            "e => e.map(r => [...r.children].map(c => c.textContent.trim()))")
        seen = {}
        for r in rows:
            if len(r) >= 6:
                seen[r[2]] = (r[4], r[5])          # headline -> (days, tier)
        for head, days, tier in [("Seven days old", "7", "New"),
                                 ("Eight days old", "8", "Testing"),
                                 ("Thirty days old", "30", "Winner"),
                                 ("Eighty-nine days old", "89", "Gold"),
                                 ("A hundred and twenty days old", "120", "Evergreen")]:
            got = seen.get(head)
            if not got:
                bad.append(f"the {days}-day ad is missing from the longest-running table")
            elif got != (days, tier):
                bad.append(f"a {days}-day ad shows {got}, expected ({days}, {tier})")

        # ...and the tiers must be ordered longest first, or "lasting the
        # longest" is just a list.
        order = [r[4] for r in rows if len(r) >= 6 and r[4].isdigit()]
        if order != sorted(order, key=int, reverse=True):
            bad.append(f"the longest-running table is not ordered by days: {order}")

        tones = page.eval_on_selector_all("table.table .badge",
            "e => e.map(x => [x.textContent.trim(), x.className])")
        for label, cls in tones:
            want = TONE.get(label)
            if want is None:
                continue
            if want and want not in cls:
                bad.append(f"the {label} pill is {cls!r}, expected {want}")
            if not want and re.search(r"b-(green|amber|blue|red|accent)", cls):
                bad.append(f"the {label} pill is coloured {cls!r}, expected plain")

        # 3. The category view says what the measurement is and is not.
        t = page.inner_text("body")
        if "ninety days by accident" not in t:
            bad.append("the category view does not say why time on air is the signal")
        for want in ("Which hooks are crowded", "Where the ads point", "Lasting the longest"):
            if want not in t:
                bad.append(f"the category view is missing {want!r}")

        # 4. A failed read reads as a failure, with its reason.
        page.get_by_text("Zoya", exact=True).first.click()
        page.wait_for_timeout(600)
        page.get_by_role("button", name="Their page").first.click()
        page.wait_for_timeout(600)
        t = page.inner_text("body")
        if "did not answer within 20 seconds" not in t:
            bad.append("a failed read does not show why it failed")
        if "Not read yet" in t:
            bad.append("a failed read is shown as 'Not read yet' — an outage read as a finding")
        if "Craft vocabulary" in t:
            bad.append("a failed read still shows a craft column, which reads as 'no craft words'")

        # 5. No website: the scan cannot be fired and the page says so.
        page.get_by_text("Suta", exact=True).first.click()
        page.wait_for_timeout(600)
        if "No website recorded" not in page.inner_text("body"):
            bad.append("a competitor with no site does not say so")
        btn = page.get_by_role("button", name=re.compile("Read their site"))
        if btn.count() and not btn.first.is_disabled():
            bad.append("the scan button is live for a competitor with no website")

        # 6. The ads section states the thing that makes recording necessary.
        page.get_by_text("Ekaya Banaras", exact=True).first.click()
        page.wait_for_timeout(600)
        page.get_by_role("button", name="Their ads").first.click()
        page.wait_for_timeout(600)
        t = page.inner_text("body")
        if "only shows what is live today" not in t:
            bad.append("the ads section does not say the library only shows what is live")
        if "Still up" not in t:
            bad.append("there is no way to mark an ad still running, so no duration can build")

        # 7. Adding one yourself. The category ticks are the point: a
        # competitor filed under nothing disappears the moment you filter, and
        # that looks exactly like the save having failed rather than like a
        # competitor with no category.
        page.get_by_role("button", name="Add a competitor").first.click()
        page.wait_for_timeout(500)
        t = page.inner_text("body")
        if "Sells in" not in t:
            bad.append("the add form does not let you choose categories")
        # Opened from All, nothing is pre-ticked, and the form has to say so.
        if "only show under All" not in t:
            bad.append("the add form does not warn that an unfiled competitor "
                       "will not appear under any category")
        page.get_by_role("button", name="Cancel").first.click()
        page.wait_for_timeout(400)

        # 8. Editing one. Without this there is no way to fill in a missing
        # website, which is the single most common thing a new row needs.
        page.get_by_text("Suta", exact=True).first.click()
        page.wait_for_timeout(600)
        if "no category" in page.inner_text("body") and "Clothing" not in page.inner_text("body"):
            bad.append("a competitor's categories are not shown on its overview")
        ed = page.get_by_role("button", name="Edit")
        if not ed.count():
            bad.append("there is no way to edit a competitor")
        else:
            ed.first.click()
            page.wait_for_timeout(500)
            vals = page.eval_on_selector_all(".content input", "e => e.map(x => x.value)")
            if "Suta" not in vals:
                bad.append(f"the edit form is not filled in with the current values: {vals[:4]}")
            if not page.get_by_role("button", name="Save").count():
                bad.append("the edit form has no Save")

        if errs:
            bad.append("page errors: " + "; ".join(errs[:3]))
        ctx.unroute_all(behavior="ignoreErrors")
        b.close()
    return bad


def busy_check():
    """While a scan runs, what ACTS goes dark; what merely SELECTS stays live."""
    bad = []
    with sync_playwright() as pw:
        b, ctx, page = open_page(pw, slow=True)
        page.get_by_text("Ekaya Banaras", exact=True).first.click()
        page.wait_for_timeout(600)
        page.get_by_role("button", name=re.compile("Read their site")).first.click(no_wait_after=True)
        page.wait_for_timeout(500)
        live = page.eval_on_selector_all(
            ".content .btn:not([disabled]):not(.brand-picker button), "
            ".content input:not([type=search]):not([disabled]), "
            ".content select:not([disabled]):not(.brand-picker select)",
            "e => e.map(x => (x.textContent || x.placeholder || x.tagName).trim().slice(0, 28))")
        if live:
            bad.append("while a scan runs these still act: %r" % live[:6])
        frozen = page.eval_on_selector_all(
            ".content .chip[disabled], .content .thread-row[disabled], .brand-picker :is(button,select)[disabled]", "e => e.length")
        if frozen:
            bad.append(f"{frozen} selection controls were frozen during a scan — choosing "
                       "another competitor or category is a read, not a write")
        page.set_viewport_size({"width": 375, "height": 812})
        picker = page.locator(".brand-picker select")
        if not picker.is_visible() or not picker.is_enabled():
            bad.append("the phone picker should remain available during a scan")
        else:
            picker.select_option(value="")
            if not page.locator(".measure-grid").first.is_visible():
                bad.append("the phone picker did not return to category metrics")
        ctx.unroute_all(behavior="ignoreErrors")
        b.close()
    return bad


problems = run() + busy_check()
print("=== competitors: %d problem(s) ===" % len(problems))
for p in problems:
    print("  " + p)
sys.exit(1 if problems else 0)
