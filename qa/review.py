"""Post review: everything about a post in one place, and nobody approves by accident."""
import base64, json, os, re, struct, sys, zlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.sync_api import sync_playwright

BASE = os.environ.get("QA_BASE", "http://127.0.0.1:9804/crm101")
UID = "11111111-1111-1111-1111-111111111111"
USER = {"id": UID, "email": "x@test.local", "aud": "authenticated", "role": "authenticated",
        "app_metadata": {}, "user_metadata": {}}
SESSION = {"access_token": "fake", "token_type": "bearer", "expires_in": 3600,
           "expires_at": 9999999999, "refresh_token": "fake", "user": USER}
CAMP = {"campaign_name": "Winter Weddings", "objective": "Sales", "audience_type": "B2C",
        "audience_note": "Wedding guests in Delhi", "market": "Delhi", "occasion_name": "Wedding season",
        "key_line": "The forest on her border", "spine": "A hunt scene in silk.", "offer": "Free blouse stitching",
        "start_date": "2027-01-05", "end_date": "2027-01-20", "budget": 15000, "look_id": None, "thread_id": "T1",
        "art_direction": "Warm stone.", "casting": "Low knot.", "ad_plan": {"ad_sets": [{"name": "Metros"}]}}
PIECE = {"public_product_name": "Midnight Katan", "status": "Published", "availability": "In stock", "retail_price": 42000}

def png(w, h):
    rows = b"".join(b"\0" + b"".join(bytes((40 + 120 * y // h, 50, 90)) for _ in range(w)) for y in range(h))
    ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(rows)) + ch(b"IEND", b"")

def posts():
    base = {"campaign_id": "C1", "channel": "Instagram", "placement": "Feed", "hashtags": "#handloom", "cta": "Message us",
            "scheduled_for": "2027-01-06", "product_id": "P1", "status": "In review", "products": PIECE, "campaigns": CAMP,
            "review_note": None, "reviewed_at": None}
    return [{**base, "post_id": "A", "title": "The hunting forest", "body": "Read the border slowly.",
             "formats": ["feed", "carousel", "story", "banner"], "slides": [{"headline": "One"}, {"headline": "Two"}]},
            {**base, "post_id": "B", "title": "Not ready", "body": "", "formats": ["story", "reel"], "video_url": None,
             "script": {"sound": "Loom", "scenes": [{"seconds": 3, "shot": "Zari catching the light", "on_screen": "Look closer", "voice": ""}]}}]

def asset(i, fmt, n, head, ok=True):
    size = {"feed": (90, 112), "carousel": (90, 112), "story": (90, 160), "banner": (160, 90)}[fmt]
    return {"asset_id": f"a{i}", "post_id": "A", "product_id": "P1", "format": fmt, "slide_no": n, "headline": head,
            "line": "Message us" if fmt == "banner" else None, "storage_path": f"g/{i}.png", "chosen": True, "alt_text": head,
            "public_url": f"https://stub.supabase.co/img/{size[0]}x{size[1]}", "check_result": {"match": ok}, "created_at": "2026-12-25"}

def visit(b, role, view=(1500, 1000)):
    st = {"posts": posts(), "writes": [], "made": [], "assets": [asset(1, "feed", 1, "The forest on her border"),
          asset(2, "carousel", 1, "One"), asset(3, "carousel", 2, "Two"), asset(4, "story", 1, "Look closer"),
          asset(5, "banner", 1, "The forest on her border")]}
    ctx = b.new_context(viewport={"width": view[0], "height": view[1]}, accept_downloads=True)
    def h(route):
        u, r = route.request.url, route.request
        ok = lambda x, s=200: route.fulfill(status=s, content_type="application/json", body=json.dumps(x),
                                            headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"})
        m = re.search(r"/img/(\d+)x(\d+)", u)
        if m: return route.fulfill(status=200, content_type="image/png", body=png(int(m[1]), int(m[2])), headers={"access-control-allow-origin": "*"})
        if "/auth/v1/user" in u: return ok(USER)
        if "/auth/" in u: return ok(SESSION)
        if "/launch-assist" in u:
            st["made"].append(json.loads(r.post_data)); return ok({"ok": True, "images": [{"url": "https://stub.supabase.co/img/90x160", "path": "x", "check": {"match": True}}], "failed": []})
        t = (re.search(r"/rest/v1/([a-z_]+)", u) or [None, ""])[1]
        one = "pgrst.object" in (r.headers.get("accept") or "")
        if r.method == "PATCH":
            body = json.loads(r.post_data); st["writes"].append((t, body))
            for p in st["posts"]:
                if t == "campaign_posts" and p["post_id"] in u: p.update(body)
            return ok([body])
        if r.method == "POST":
            row = {**json.loads(r.post_data), "asset_id": f"n{len(st['made'])}", "created_at": "2026-12-25"}
            if t == "campaign_assets": st["assets"].append(row)
            return ok(row if one else [row], 201)
        rows = {"profiles": [{"id": UID, "email": "x", "full_name": "X", "role": role}], "campaign_posts": st["posts"],
                "campaign_assets": st["assets"], "settings": [{"setting_key": "brand_name", "setting_value": "Zarivia"}],
                "products": [{"product_id": "P1", **PIECE, "category": "Saree"}],
                "product_images": [{"public_url": "https://stub.supabase.co/img/90x112", "part": "Overall"}]}.get(t, [])
        return ok(rows[0] if one and rows else rows)
    ctx.route("**stub.supabase.co/**", h)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:150]))
    pg.add_init_script("localStorage.setItem('sb-stub-auth-token', JSON.stringify(%s));" % json.dumps(SESSION))
    pg.goto(BASE + "/review/", wait_until="networkidle"); pg.wait_for_timeout(900)
    return ctx, pg, st, errs

bad = []
with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx, pg, st, errs = visit(b, "owner")
    txt = pg.inner_text("body")
    for want in ("Waiting for review 2", "Winter Weddings", "Wedding guests in Delhi", "Delhi", "The forest on her border",
                 "Free blouse stitching", "Midnight Katan", "42,000", "Metros", "1080 × 1920", "1920 × 1080", "Write the caption.",
                 "Zari catching the light", "Add the link to the finished video."):
        if want not in txt: bad.append(f"the review does not show {want!r}")
    a = pg.get_by_role("region", name="The hunting forest"); c = pg.get_by_role("region", name="Not ready")
    if a.locator("canvas").count() != 5: bad.append(f"{a.locator('canvas').count()} images shown for the first post, expected 5")
    blank = pg.evaluate("""[...document.querySelectorAll('canvas')].filter(c => { const d = c.getContext('2d')
        .getImageData(0,0,c.width,c.height).data; return !d.some((v,i) => i%4<3 && v); }).length""")
    if blank: bad.append(f"{blank} images drew as blank")
    if not c.get_by_role("button", name="Approve post").is_disabled(): bad.append("an unfinished post can be approved")
    if a.get_by_role("button", name="Approve post").is_disabled(): bad.append("a finished post cannot be approved")
    if os.environ.get("SHOT"): pg.screenshot(path=os.environ["SHOT"], full_page=True)
    with pg.expect_download() as d: a.get_by_role("button", name="Download", exact=True).nth(1).click()
    raw = open(d.value.path(), "rb").read(); i = 2; size = None
    while i < len(raw):
        if raw[i + 1] in (0xC0, 0xC2): size = struct.unpack(">HH", raw[i + 5:i + 9])[::-1]; break
        i += 2 + struct.unpack(">H", raw[i + 2:i + 4])[0]
    if size != (1080, 1920): bad.append(f"the story downloaded as {size}, expected 1080 by 1920 ({d.value.suggested_filename})")
    c.get_by_label("Link to the finished video").fill("https://example.com/v"); c.get_by_role("button", name="Save link").click(); pg.wait_for_timeout(500)
    if ("campaign_posts", {"video_url": "https://example.com/v"}) not in st["writes"]: bad.append("the video link was not saved")
    c.get_by_role("button", name="Ask for changes").click()
    c.get_by_label("What should change?").fill("Add the caption."); c.get_by_role("button", name="Send back").click(); pg.wait_for_timeout(500)
    if ("campaign_posts", {"status": "Changes asked", "review_note": "Add the caption."}) not in st["writes"]: bad.append("asking for changes was not saved")
    a.get_by_role("button", name="Approve post").click(); pg.wait_for_timeout(500)
    if ("campaign_posts", {"status": "Approved", "review_note": None}) not in st["writes"]: bad.append("approving was not saved")
    bad += errs; ctx.close()

    ctx, pg, st, errs = visit(b, "marketing")
    if pg.get_by_role("button", name="Approve post").count(): bad.append("a marketing user is offered Approve")
    if "Waiting for an owner or admin." not in pg.inner_text("body"): bad.append("a marketing user is not told who it waits for")
    pg.get_by_role("button", name="Make 2 images").first.click(); pg.wait_for_timeout(1200)
    sent = st["made"][0] if st["made"] else {}
    if sent.get("aspect") != "9:16" or (sent.get("campaign") or {}).get("casting") != "Low knot.": bad.append(f"the missing story was asked for wrongly: {sent.get('aspect')}, {sent.get('campaign')}")
    bad += errs; ctx.close()

    ctx, pg, st, errs = visit(b, "owner", (390, 844))
    over = pg.evaluate("document.documentElement.scrollWidth - innerWidth")
    if over > 1: bad.append(f"the review scrolls sideways by {over}px on a phone")
    bad += errs; b.close()

print(f"=== post review: {len(bad)} problem(s) ===")
for x in bad: print("  " + x)
sys.exit(1 if bad else 0)
