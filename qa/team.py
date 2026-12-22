# Adding a person: email and role in, a password to share out; and the reminder
# to replace that password, which must appear for them and nobody else.
import copy, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test as H
from playwright.sync_api import sync_playwright

ME = H.USER["id"]
PEOPLE = [
    {"id": ME, "email": "owner@test.local", "full_name": "Test Owner", "role": "owner", "created_at": "2026-01-01T00:00:00Z"},
    {"id": "p2", "email": "other-owner@test.local", "full_name": "Second Owner", "role": "owner", "created_at": "2026-01-02T00:00:00Z"},
    {"id": "p3", "email": "maya@test.local", "full_name": "Maya", "role": "marketing", "created_at": "2026-01-03T00:00:00Z"},
]
bad = []

def session(ctx, sent, role="owner", temp=False, fail=None):
    user = copy.deepcopy(H.USER)
    if temp: user["user_metadata"] = {"temp_password": True}
    ses = {**H.SESSION, "user": user}
    people = copy.deepcopy(PEOPLE); people[0]["role"] = role
    def handler(route):
        u, req = route.request.url, route.request
        def ok(body, status=200):
            return route.fulfill(status=status, content_type="application/json",
                                 headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"},
                                 body=json.dumps(body))
        if req.method == "OPTIONS": return ok({})
        if "/auth/v1/user" in u:
            if req.method == "PUT":
                sent.append(("user", json.loads(req.post_data)))
                user["user_metadata"] = {"temp_password": False}
            return ok(user)
        if "/auth/v1/token" in u: return ok(ses)
        if "/functions/v1/team-access" in u:
            sent.append(("fn", json.loads(req.post_data)))
            return ok({"error": fail}, 400) if fail else ok({"ok": True, "email": "new@test.local", "role": "finance", "password": "abCD-23ef-GHjk"})
        t = (re.search(r"/rest/v1/([a-z_]+)", u) or [None, ""])[1]
        if req.method == "PATCH":
            sent.append((t, json.loads(req.post_data))); return ok([])
        rows = {"profiles": people, "settings": H.ROWS["settings"]}.get(t, [])
        if "pgrst.object" in (req.headers.get("accept") or ""): return ok(rows[0] if rows else None)
        if t == "profiles" and "id=eq." in u: rows = rows[:1]
        return ok(rows)
    ctx.route("**stub.supabase.co/**", handler)
    ctx.add_init_script("localStorage.setItem('sb-stub-auth-token', JSON.stringify(%s));" % json.dumps(ses))

with sync_playwright() as pw:
    b = pw.chromium.launch()
    def page(path, **k):
        sent = []
        ctx = b.new_context(viewport={"width": 1340, "height": 950})
        session(ctx, sent, **k)
        pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(H.BASE + path, wait_until="networkidle"); pg.wait_for_timeout(600)
        return pg, sent, errs

    pg, sent, errs = page("/team/")
    if pg.locator("[data-temp-password]").count(): bad.append("the reminder shows for somebody with their own password")
    pg.get_by_label("Their email").fill("new@test.local")
    pg.get_by_label("Role", exact=True).select_option("finance")
    pg.get_by_role("button", name="Create account").click(); pg.wait_for_timeout(700)
    if ("fn", {"action": "create", "email": "new@test.local", "role": "finance"}) not in sent:
        bad.append(f"creating sent {sent}")
    box = pg.get_by_label("Temporary password")
    if not box.count() or box.input_value() != "abCD-23ef-GHjk": bad.append("the password is not shown after creating")
    if os.environ.get("SHOT"): pg.screenshot(path=os.environ["SHOT"])
    pg.get_by_role("button", name="Done").click()
    if box.count(): bad.append("Done leaves the password on screen")

    pg.locator("tr", has_text="maya@test.local").get_by_role("button", name="Access").click()
    pg.get_by_role("button", name="New password").click()
    if any(x[1].get("action") == "reset" for x in sent if x[0] == "fn"): bad.append("reset fired without confirming")
    pg.get_by_role("button", name="Make a new password").click(); pg.wait_for_timeout(500)
    if ("fn", {"action": "reset", "user_id": "p3"}) not in sent: bad.append(f"reset sent {sent}")
    pg.locator("tr", has_text="other-owner@test.local").get_by_role("button", name="Access").click()
    if pg.get_by_role("button", name="New password").count(): bad.append("another owner's password can be reset")
    bad += errs

    pg, sent, errs = page("/team/", fail="That address already has an account here.")
    pg.get_by_label("Their email").fill("maya@test.local")
    pg.get_by_role("button", name="Create account").click(); pg.wait_for_timeout(600)
    if "That address already has an account here." not in pg.inner_text("body"): bad.append("the server's reason for refusing is not shown")

    pg, sent, errs = page("/team/", role="marketing")
    if pg.get_by_role("button", name="Create account").count(): bad.append("a marketing user is offered Create account")

    pg, sent, errs = page("/settings/", role="marketing", temp=True)
    if not pg.locator("[data-temp-password]").count(): bad.append("no reminder on a temporary password")
    pg.locator("[name=password]").fill("my-own-pass1"); pg.locator("[name=confirm]").fill("my-own-pass1")
    pg.get_by_role("button", name="Change password").click(); pg.wait_for_timeout(800)
    put = [x[1] for x in sent if x[0] == "user"]
    if not put or put[0].get("data") != {"temp_password": False}: bad.append(f"changing the password does not clear the flag: {put}")
    if pg.locator("[data-temp-password]").count(): bad.append("the reminder stays after the password is changed")
    pg.locator("[name=phone]").fill("+91 98765 43210")
    pg.get_by_role("button", name="Save details").click(); pg.wait_for_timeout(400)
    if not any(t == "profiles" and v.get("phone") == "+91 98765 43210" for t, v in sent): bad.append("name and phone are not saved")
    bad += errs

    ctx = b.new_context(); pg = ctx.new_page()
    pg.goto(H.BASE + "/login/", wait_until="networkidle")
    if "Create" in pg.inner_text("body"): bad.append("the sign-in page still offers account creation")
    b.close()

print(f"=== team: {len(bad)} problem(s) ===")
for x in bad: print("  " + x)
sys.exit(1 if bad else 0)
