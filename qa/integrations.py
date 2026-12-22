# The integrations page: a light that is only green after a real test, a way to
# connect on the page itself, and no way for staff to change anything.
import copy, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test as H
from playwright.sync_api import sync_playwright

NOW = "2099-01-01T00:00:00Z"
def row(slug, name, cat, status="Disconnected", **k):
    return {"slug": slug, "provider": name, "category": cat, "status": status, "account_label": None,
            "last_error": None, "last_checked_at": None, "expires_at": None, **k}
ROWS = [row("openai", "OpenAI", "AI"), row("gemini", "Google Gemini", "AI", "Connected", account_label="Key accepted", last_checked_at=NOW),
        row("groq", "Groq", "AI", "Connected", account_label="Key accepted", last_checked_at="2020-01-01T00:00:00Z"),
        row("shiprocket", "Shiprocket", "Logistics", "Error", last_error="Shiprocket did not accept this.", last_checked_at=NOW),
        row("google", "Google Analytics", "Analytics"), row("shopify", "Shopify", "Storefront")]
def prov(slug, name, **k):
    return {"slug": slug, "name": name, "sign_in": None, "used": "Used for something", "ready": True, "link": "https://example.invalid",
            "link_label": "Open keys", "steps": ["Create a key."], "fields": [{"name": slug.upper() + "_API_KEY", "label": "API key", "secret": True}],
            "set_up": False, "configured": False, "from_dashboard": False, **k}
APP = [{"name": "X_ID", "label": "Client ID"}, {"name": "X_SECRET", "label": "Client secret", "secret": True}]
PROVIDERS = [prov("openai", "OpenAI"), prov("gemini", "Google Gemini", configured=True, set_up=True), prov("groq", "Groq", configured=True, set_up=True),
             prov("shiprocket", "Shiprocket", configured=True, set_up=True),
             prov("google", "Google Analytics", sign_in="Google", fields=APP, set_up=True), prov("shopify", "Shopify", sign_in="Shopify", fields=APP)]
bad = []

with sync_playwright() as pw:
    b = pw.chromium.launch()
    def page(role="owner", query="", refuse=False, width=1340):
        rows, sent = copy.deepcopy(ROWS), []
        ctx = b.new_context(viewport={"width": width, "height": 1000})
        def handler(route):
            u, req = route.request.url, route.request
            def ok(body, status=200):
                return route.fulfill(status=status, content_type="application/json",
                    headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"}, body=json.dumps(body))
            if req.method == "OPTIONS": return ok({})
            if "/auth/v1/user" in u: return ok(H.USER)
            if "/auth/v1/token" in u: return ok(H.SESSION)
            if "/functions/v1/connections" in u:
                d = json.loads(req.post_data); sent.append(d)
                r = next((x for x in rows if x["slug"] == d.get("slug")), None)
                if d["action"] == "list": return ok({"return_address": "https://db.test/back", "can_edit": role == "owner", "providers": PROVIDERS})
                if d["action"] == "start": return ok({"ok": True, "url": H.BASE + "/login/?left=1"})
                if d["action"] == "save":
                    if refuse: return ok({"error": "OpenAI did not accept this key."}, 400)
                    r.update(status="Connected", account_label="Key accepted", last_checked_at=NOW)
                if d["action"] == "test" and d["slug"] == "groq": r.update(status="Error", last_error="Groq did not accept this key.")
                if d["action"] == "disconnect": r.update(status="Disconnected")
                return ok({"ok": True})
            t = (re.search(r"/rest/v1/([a-z_]+)", u) or [None, ""])[1]
            if t == "profiles": 
                p = {**H.ROWS["profiles"][0], "role": role}
                return ok(p if "pgrst.object" in (req.headers.get("accept") or "") else [p])
            return ok(rows if t == "integrations" else H.ROWS.get(t, []))
        ctx.route("**stub.supabase.co/**", handler)
        ctx.add_init_script("localStorage.setItem('sb-stub-auth-token', JSON.stringify(%s));" % json.dumps(H.SESSION))
        pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(H.BASE + "/integrations/" + query, wait_until="networkidle"); pg.wait_for_timeout(700)
        return pg, sent, errs
    tile = lambda pg, s: pg.locator(f'[data-conn="{s}"]')
    state = lambda pg, s: tile(pg, s).get_by_role("status").inner_text().strip()

    pg, sent, errs = page()
    if state(pg, "gemini") != "Connected": bad.append("a tested service is not shown as Connected")
    green = tile(pg, "gemini").get_by_role("status").evaluate("e => getComputedStyle(e).color")
    grey = tile(pg, "openai").get_by_role("status").evaluate("e => getComputedStyle(e).color")
    r_, g_, b_ = [float(x) for x in re.findall(r"[\d.]+", green)[:3]]
    if not (g_ > r_ and g_ > b_) or green == grey: bad.append(f"Connected is not green: {green}")
    if state(pg, "openai") != "Not connected": bad.append("an unconnected service is not labelled so")
    if "did not accept" not in tile(pg, "shiprocket").inner_text(): bad.append("a failing service does not say why")
    # A green light from years ago is tested again on opening, a recent one is not.
    checked = [x["slug"] for x in sent if x["action"] == "test"]
    if "groq" not in checked or state(pg, "groq") != "Not working": bad.append(f"a stale green light was not re-tested: {checked}")
    if "gemini" in checked: bad.append("a recent result was tested again for nothing")
    if os.environ.get("SHOT"): pg.screenshot(path=os.environ["SHOT"], full_page=True)

    with pg.context.expect_page() as away:
        tile(pg, "openai").get_by_role("button", name="Connect").click()
    if "example.invalid" not in away.value.url and "chrome-error" not in away.value.url: bad.append(f"Connect opens {away.value.url}")
    away.value.close()
    if tile(pg, "openai").get_by_label("API key").get_attribute("type") != "password": bad.append("the key is typed in the clear")
    if os.environ.get("SHOT"): pg.screenshot(path=os.environ["SHOT"].replace(".png", "-form.png"), full_page=True)
    tile(pg, "openai").get_by_label("API key").fill("sk-1")
    tile(pg, "openai").get_by_role("button", name="Connect", exact=True).click(); pg.wait_for_timeout(700)
    if {"slug": "openai", "action": "save", "values": {"OPENAI_API_KEY": "sk-1"}} not in sent: bad.append(f"connect sent {sent[-2:]}")
    if state(pg, "openai") != "Connected": bad.append("connecting does not turn the service green")
    if "sk-1" in pg.content(): bad.append("the key stays on the page after saving")

    tile(pg, "gemini").get_by_role("button", name="Disconnect").click()
    if any(x["action"] == "disconnect" for x in sent): bad.append("disconnect fires without asking")
    tile(pg, "gemini").get_by_role("button", name="Yes, disconnect").click(); pg.wait_for_timeout(500)
    if state(pg, "gemini") != "Not connected": bad.append("disconnecting leaves it green")

    tile(pg, "shopify").get_by_role("button", name="Connect").click()
    if tile(pg, "shopify").get_by_label("Return address").input_value() != "https://db.test/back": bad.append("setup does not give the return address")
    tile(pg, "google").get_by_role("button", name="Sign in with Google").click(); pg.wait_for_timeout(900)
    if "left=1" not in pg.url and not any(x["action"] == "start" for x in sent): bad.append("Sign in with Google goes nowhere")
    bad += errs

    pg, sent, errs = page(refuse=True)
    tile(pg, "openai").get_by_role("button", name="Connect").click()
    tile(pg, "openai").get_by_label("API key").fill("nope")
    tile(pg, "openai").get_by_role("button", name="Connect", exact=True).click(); pg.wait_for_timeout(600)
    if "did not accept this key" not in tile(pg, "openai").inner_text(): bad.append("a refused key gives no reason")

    pg, sent, errs = page(query="?failed=google")
    if "did not finish" not in pg.inner_text("body") or "failed" in pg.url: bad.append("a failed sign-in is not explained")
    pg, sent, errs = page(role="marketing")
    if sent or pg.locator("[data-conn] button").count(): bad.append("staff can act on connections")
    pg, sent, errs = page(role="admin")
    if tile(pg, "openai").get_by_role("button", name="Connect").count(): bad.append("an admin is offered Connect, which the server refuses")
    pg, sent, errs = page(width=390)
    if pg.evaluate("document.documentElement.scrollWidth > innerWidth + 1"): bad.append("the page scrolls sideways on a phone")
    b.close()

print(f"=== integrations: {len(bad)} problem(s) ===")
for x in bad: print("  " + x)
sys.exit(1 if bad else 0)
