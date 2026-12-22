# The Facebook & Instagram page: what it says before anything is connected, that
# its totals match the rows behind them, and that a failure is shown as one.
import json, os, re, sys
from datetime import datetime, timedelta, timezone
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test as H
from playwright.sync_api import sync_playwright

NOW = datetime.now(timezone.utc)
d = lambda n: (NOW - timedelta(days=n)).strftime("%Y-%m-%d")
# 1,200 rows, so a page that reads only the first 1,000 gets the spend wrong.
ADS = [{"day": d(i), "account_id": "act_1", "campaign_id": f"c{k}", "campaign_name": f"Campaign {k}", "currency": "INR", "spend": 10,
        "impressions": 1000, "clicks": 5, "purchases": 1 if k == 0 and i == 0 else 0, "purchase_value": 12000 if k == 0 and i == 0 else 0}
       for i in range(29, -1, -1) for k in range(40)]
IG = [{"day": d(i), "ig_id": "178", "reach": 100 + i, "views": 200, "profile_views": 4, "interactions": 9, "followers": 300 - i} for i in range(29, -1, -1)]
POSTS = [{"media_id": f"m{i}", "ig_id": "178", "permalink": "https://example.invalid/p", "caption": f"Post number {i} " + "word " * 40, "kind": "Reel",
          "thumb_url": None, "posted_at": NOW.isoformat(), "likes": 100 - i, "comments": 1, "reach": i * 10, "saves": 2, "shares": 1, "views": 50} for i in range(5)]
def snaps(ads="", ig=""):
    return [{"key": "sync", "data": {"ads": ads, "instagram": ig}, "taken_at": NOW.isoformat()},
            {"key": "ads", "taken_at": NOW.isoformat(), "data": {"accounts": [{"id": "act_1", "name": "Zariva", "currency": "INR", "reach": {"7": 700, "30": 3000, "90": 9000},
                "top": [{"id": "a1", "name": "Silk video", "campaign": "Campaign 0", "spend": 900, "impressions": 9000, "clicks": 90, "purchases": 1, "purchase_value": 4500}]}]}},
            {"key": "instagram", "taken_at": NOW.isoformat(), "data": {"id": "178", "username": "zariva", "followers": 300}}]
bad = []
with sync_playwright() as pw:
    b = pw.chromium.launch()
    def page(role="owner", status="Connected", snap=None, width=1340, theme="light"):
        data = {"meta_ad_days": ADS if snap else [], "meta_ig_days": IG if snap else [], "meta_posts": POSTS if snap else [], "meta_snapshots": snap or [],
                "integrations": [{"slug": "meta", "status": status}]}
        sent, ctx = [], b.new_context(viewport={"width": width, "height": 1000})
        def handler(route):
            u, req = route.request.url, route.request
            def ok(x): return route.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"}, body=json.dumps(x))
            if req.method == "OPTIONS": return ok({})
            if "/auth/v1/user" in u: return ok(H.USER)
            if "/auth/v1/token" in u: return ok(H.SESSION)
            if "/functions/v1/meta-sync" in u:
                sent.append(1); data.update(meta_snapshots=snaps(), meta_ad_days=ADS, meta_ig_days=IG, meta_posts=POSTS); return ok({"ok": True})
            t = (re.search(r"/rest/v1/([a-z_]+)", u) or [None, ""])[1]
            if t == "profiles":
                p = {**H.ROWS["profiles"][0], "role": role}
                return ok(p if "pgrst.object" in (req.headers.get("accept") or "") else [p])
            rows = data.get(t, H.ROWS.get(t, []))
            off = int((re.search(r"offset=(\d+)", u) or [0, 0])[1])
            return ok(rows[off:off + 1000])   # as Supabase does
        ctx.route("**stub.supabase.co/**", handler)
        ctx.add_init_script("localStorage.setItem('sb-stub-auth-token', JSON.stringify(%s));localStorage.setItem('cos-theme','%s')" % (json.dumps(H.SESSION), theme))
        pg = ctx.new_page(); pg.errs = []
        pg.on("pageerror", lambda e: pg.errs.append(str(e)))
        pg.goto(H.BASE + "/meta/", wait_until="networkidle"); pg.wait_for_timeout(700)
        return pg, sent
    stat = lambda pg, label: pg.locator(".stat", has=pg.locator(f".label:text-is('{label}')")).locator(".value").inner_text().strip()

    pg, sent = page(status="Disconnected")
    if not pg.get_by_role("link", name="Go to Integrations").count() or sent: bad.append("unconnected: no way to connect, or it tried to sync")
    pg, sent = page(role="marketing", status="Disconnected")
    if pg.get_by_role("link", name="Go to Integrations").count(): bad.append("staff are sent to connect something they cannot")
    pg, sent = page()
    if len(sent) != 1 or "zariva" not in pg.inner_text("body"): bad.append(f"first visit after connecting does not fetch: {len(sent)}")
    bad += pg.errs

    pg, sent = page(snap=snaps())
    if sent: bad.append("it syncs on every visit")
    for label, want in [("Spent", "₹12,000"), ("People reached", "3,000"), ("Link clicks", "6,000"), ("Cost per click", "₹2.00"), ("Purchases", "1"), ("Return on ad spend", "1.0×"), ("Followers", "300")]:
        if stat(pg, label) != want: bad.append(f"{label} shows {stat(pg, label)!r}, the rows add up to {want}")
    first = lambda: pg.locator("section[aria-label=Instagram] tbody tr").first.inner_text()
    if "Post number 4" not in first(): bad.append("posts are not led by reach")
    pg.get_by_label("Sort posts").select_option("likes")
    if "Post number 0" not in first(): bad.append("sorting posts by likes does nothing")
    if os.environ.get("SHOT"): pg.screenshot(path=os.environ["SHOT"], full_page=True)
    pg.get_by_label("Period").select_option("7")
    if stat(pg, "Spent") != "₹2,800" or stat(pg, "People reached") != "700": bad.append(f"7 days shows {stat(pg, 'Spent')}")
    bad += pg.errs

    pg, _ = page(snap=snaps(ads="Facebook has not allowed access to your ads."), status="Error", role="marketing")
    t = pg.inner_text("body")
    if "not allowed access to your ads" not in t or "ended the sign-in" not in t: bad.append("a failed sync is not shown")
    if pg.get_by_role("button", name="Refresh").count(): bad.append("staff are offered Refresh, which the server refuses")
    pg, _ = page(snap=snaps(), width=390)
    if pg.evaluate("document.documentElement.scrollWidth > innerWidth + 1"): bad.append("the page scrolls sideways on a phone")
    if os.environ.get("SHOT"):
        pg, _ = page(snap=snaps(), theme="dark"); pg.screenshot(path=os.environ["SHOT"].replace(".png", "-dark.png"))
    b.close()
print(f"=== facebook and instagram: {len(bad)} problem(s) ===")
for x in bad: print("  " + x)
sys.exit(1 if bad else 0)
