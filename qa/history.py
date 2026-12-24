"""Campaign history: each campaign is under the right heading and unknown sales are not shown as nought."""
import json, os, re, sys
from datetime import date, timedelta
from playwright.sync_api import sync_playwright

BASE = os.environ.get("QA_BASE", "http://127.0.0.1:9804/crm101")
USER = {"id": "11111111-1111-1111-1111-111111111111", "email": "x@test.local", "aud": "authenticated",
        "role": "authenticated", "app_metadata": {}, "user_metadata": {}}
SESSION = {"access_token": "fake", "token_type": "bearer", "expires_in": 3600, "expires_at": 9999999999,
           "refresh_token": "fake", "user": USER}
D = lambda n: (date.today() + timedelta(days=n)).isoformat()
def camp(i, name, status, a, b, **k):
    return {"campaign_id": i, "campaign_name": name, "status": status, "start_date": D(a), "end_date": D(b), "objective": "Sales",
            "channel": "Instagram", "audience_type": "B2C", "budget": 10000, "spend": 5000, "learned": None, "market": "Delhi", **k}
CAMPS = [camp("A", "Winter Weddings", "Running", -3, 5, key_line="The forest on her border",
              media_plan=[{"channel": "Instagram", "format": "reel", "count": 2}]),
         camp("B", "Gudi Padwa", "Scheduled", 12, 30), camp("C", "Festive Edit", "Running", -60, -30, test_plan="Detail against worn"),
         camp("D", "Old Flyers", "Completed", -90, -80)]
RESULTS = [{"campaign_id": "A", "links": 1, "clicks": 40, "orders": 0, "revenue": 0, "first_orders": 0},
           {"campaign_id": "C", "links": 2, "clicks": 312, "orders": 4, "revenue": 20000, "first_orders": 6},
           {"campaign_id": "D", "links": 0, "clicks": 0, "orders": 0, "revenue": 0, "first_orders": 0}]
THREADS = [{"thread_id": "T9", "title": "Haldi Kunku", "proposal": {"posts": []}, "updated_at": D(0), "status": "Drafting"}]
bad, writes = [], []

def h(route):
    r, u = route.request, route.request.url
    ok = lambda x: route.fulfill(status=200, content_type="application/json", body=json.dumps(x),
                                 headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"})
    if "/auth/v1/user" in u: return ok(USER)
    if "/auth/" in u: return ok(SESSION)
    if "/rpc/campaign_results" in u: return ok(RESULTS)
    if "/campaign-agent" in u: return ok({"gemini": True, "brand_set": True, "can_search": {}})
    if r.method == "PATCH": writes.append(json.loads(r.post_data)); return ok([{}])
    t = (re.search(r"/rest/v1/([a-z_]+)", u) or [None, ""])[1]
    rows = {"profiles": [{"id": USER["id"], "email": "x", "full_name": "X", "role": "owner"}], "campaigns": CAMPS, "campaign_threads": THREADS,
            "campaign_posts": [{"post_id": "p", "campaign_id": "A", "status": "In review", "title": "t", "channel": "Instagram"}]}.get(t, [])
    return ok(rows[0] if "pgrst.object" in (r.headers.get("accept") or "") and rows else rows)

with sync_playwright() as pw:
    b = pw.chromium.launch()
    for view in ((1400, 1000), (390, 844)):
        ctx = b.new_context(viewport={"width": view[0], "height": view[1]}); ctx.route("**stub.supabase.co/**", h)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: bad.append(str(e)[:150]))
        pg.add_init_script("localStorage.setItem('sb-stub-auth-token', JSON.stringify(%s));" % json.dumps(SESSION))
        pg.goto(BASE + "/campaigns/", wait_until="networkidle"); pg.wait_for_timeout(700)
        box = pg.locator("[data-history]")
        def see(where, yes, no):
            txt = box.inner_text()
            bad.extend(f"{where} does not show {w!r}" for w in yes if w not in txt)
            bad.extend(f"{where} shows {w!r}" for w in no if w in txt)
        see("Running now", ["Winter Weddings", "5 days left", "2 × Reel on Instagram", "1 post waiting for review", "40"], ["Festive Edit", "Gudi"])
        if os.environ.get("SHOT"): pg.screenshot(path=os.environ["SHOT"].replace(".png", f"-{view[0]}.png"), full_page=True)
        pg.get_by_role("button", name="Coming up 2").click()
        see("Coming up", ["Gudi Padwa", "Starts in 12 days", "Haldi Kunku", "waiting for you to approve it"], ["Winter Weddings"])
        pg.get_by_role("button", name="Past 2").click()
        see("Past", ["Festive Edit", "20,000", "312", "Detail against worn", "6 orders came from", "Not tracked"], ["Winter Weddings"])
        if os.environ.get("SHOT"): pg.screenshot(path=os.environ["SHOT"].replace(".png", f"-past-{view[0]}.png"), full_page=True)
        over = pg.evaluate("document.documentElement.scrollWidth - innerWidth")
        if over > 1: bad.append(f"scrolls sideways by {over}px at {view[0]}")
        if view[0] > 1000:
            one = pg.get_by_role("article", name="Festive Edit")
            one.get_by_label("What did you learn?").fill("Close-ups sold."); one.get_by_role("button", name="Save").click(); pg.wait_for_timeout(400)
            if {"learned": "Close-ups sold."} not in writes: bad.append("what was learned was not saved")
            one.get_by_role("link", name="Plan one from this").click(); pg.wait_for_timeout(1500)
            said = pg.input_value("textarea[name=campaign-message]")
            if "Festive Edit" not in said or "4 orders" not in said: bad.append(f"the studio did not open with the past campaign: {said!r}")
        ctx.close()
    b.close()
print(f"=== campaign history: {len(bad)} problem(s) ===")
for x in bad: print("  " + x)
sys.exit(1 if bad else 0)
