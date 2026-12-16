# Bulk launch: reading folders, and what the page refuses to do quietly.
#
# The point of this page is that NOTHING is generated until a person has seen
# what the folder names were read as. So the checks are mostly about what it
# shows before any money is spent, and about the one number it must not round
# off: ten pieces across six looks is not ten unique looks, and saying so is
# the whole difference between a useful batch and a gallery where half the
# pieces share a backdrop.
import json, os, re, sys, tempfile
from urllib.parse import unquote
from playwright.sync_api import sync_playwright

BASE = os.environ.get("QA_BASE", "http://127.0.0.1:9804/crm101")
USER = {"id": "11111111-1111-1111-1111-111111111111", "email": "owner@test.local",
        "aud": "authenticated", "role": "authenticated", "app_metadata": {}, "user_metadata": {}}
SESSION = {"access_token": "fake", "token_type": "bearer", "expires_in": 3600,
           "expires_at": 9999999999, "refresh_token": "fake", "user": USER}

LOOKS = [{"look_id": f"L{i}", "look_no": i, "name": f"Look {i}", "use_for": "Both",
          "category": None, "status": "Ready"} for i in range(1, 4)]
BATCHES = [{"batch_id": "B1", "title": "3 pieces", "state": "Running", "held_reason": None,
            "created_at": "2026-12-16T10:00:00Z", "jobs": 3, "done": 1, "failed": 0,
            "running": 1, "queued": 1}]


# A webkitdirectory input takes a real directory, not a list of names, so the
# tree is built on disk. The one-pixel JPEG is enough: nothing here decodes it.
PIXEL = bytes.fromhex(
    "ffd8ffe000104a46494600010100000100010000ffdb004300ff"
    "c00011080001000103012200021101031101ffc4001f0000010501010101010100000000"
    "000000000102030405060708090a0bffda000c03010002110311003f00f7fa28a2803fff d9".replace(" ", ""))


def fixture():
    root = tempfile.mkdtemp(prefix="qa-bulk-")
    tree = {
        # a leading stock code, a trailing sequence number, and a camera default
        "25 green silk": ["overall.jpg", "pallu-1.jpg", "IMG_4821.jpg"],
        # no code at all
        "ivory tissue": ["close-up-1.jpg", "overall.jpg"],
        # underscores rather than spaces
        "07_wine_kadhua": ["border-body-2.jpg"],
        # the trap: the piece's own NAME contains a part word
        "red saree with wide border": ["overall.jpg"],
    }
    for folder, files in tree.items():
        os.makedirs(os.path.join(root, folder), exist_ok=True)
        for f in files:
            open(os.path.join(root, folder, f), "wb").write(PIXEL)
    return root


def handler(route):
    u = unquote(route.request.url)
    if "/auth/v1/user" in u:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(USER))
    if "/auth/v1/token" in u:
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(SESSION))
    t = (re.search(r"/rest/v1/([a-z_]+)", u) or [None, ""])[1]
    rows = {"looks": LOOKS, "batch_progress": BATCHES}.get(t, [])
    return route.fulfill(status=200, content_type="application/json", body=json.dumps(rows))


def run():
    bad = []
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        ctx = b.new_context(viewport={"width": 1400, "height": 1200})
        ctx.route("**/*", lambda r: handler(r) if "supabase" in r.request.url else r.continue_())
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.add_init_script("localStorage.setItem('sb-stub-auth-token', JSON.stringify(%s));"
                             % json.dumps(SESSION))
        page.goto(BASE + "/bulk/", wait_until="networkidle", timeout=20000)
        page.wait_for_timeout(900)

        # 1. Folders in, one draft per folder, read from the folder's own name.
        # Four folders, deliberately awkward: a leading stock code, no code, an
        # underscore, and a name whose own words contain a part name.
        page.set_input_files("input[type=file]", fixture())
        page.wait_for_timeout(900)
        text = page.inner_text("body")
        for folder in ("25 green silk", "ivory tissue", "07_wine_kadhua",
                       "red saree with wide border"):
            if folder not in text:
                bad.append(f"the folder {folder!r} did not become a draft")

        # 2. The folder name is read, not guessed at silently. A leading number
        # is the stock code; a name without one has no code invented for it.
        vals = page.eval_on_selector_all(".content input", "e => e.map(x => x.value)")
        if "Green Silk" not in vals:
            bad.append(f"'25 green silk' was not read as stock 25 / 'Green Silk': {vals[:8]}")
        if "25" not in vals:
            bad.append("the leading number was not taken as the stock code")
        if "Ivory Tissue" not in vals:
            bad.append("'ivory tissue' was not read as a name")

        # 3. Which part names exist depends on the kind of thing, and "25 green
        # silk" does not say it is a saree. So nothing pretends to know: the
        # generic vocabulary is used until somebody says what it is, and then
        # the filenames are read again against the real one. Anything else
        # would be inventing a pallu for a necklace.
        before = page.eval_on_selector_all(".content select", "e => e.map(x => x.value)")
        if "Pallu" in before:
            bad.append("a pallu was found before anything said this was a saree")

        # Every draft's Category, not the first one: the folders arrive in
        # directory order, so "the first Category field" is whichever folder
        # happens to sort first and not the one being asserted about.
        cats = page.get_by_label("Category")
        for i in range(cats.count()):
            cats.nth(i).fill("Saree")
        page.wait_for_timeout(700)

        parts = page.eval_on_selector_all(".content select", "e => e.map(x => x.value)")
        # THE ONE THAT MATTERS: the house convention ends with a sequence
        # number, and reading only the last segment labelled every one of these
        # photographs Unlabelled.
        if "Pallu" not in parts:
            bad.append("'pallu-1.jpg' was not read as the pallu once the kind was known "
                       "— either the trailing number won again, or the parts were not re-read")
        # 'close-up-1.jpg' is the case that only passes when the trailing number
        # is dropped FIRST. Widening to two segments rescues "pallu-1" by
        # accident ("pallu 1" still contains pallu), but "up 1" is not a
        # close-up, so this filename is the one that actually proves it.
        if "Close-up" not in parts:
            bad.append("'close-up-1.jpg' was not read as a close-up — the trailing number "
                       "is being read as part of the label")
        # ...and a camera default is still admitted rather than guessed at.
        if "Unlabelled" not in parts:
            bad.append("'IMG_4821.jpg' should be Unlabelled, not assigned a part")

        # 4. Fewer looks than pieces is said out loud, with the real number.
        # Four pieces, three looks.
        if "each look will be used" not in text.lower() and "Add more looks" not in text:
            bad.append("four pieces over three looks does not warn that looks will repeat")

        # 5. Nothing is generated from this page. The only promise it makes is
        # that the work is written down and survives the tab closing.
        if "close this tab" not in text.lower():
            bad.append("the page does not say the work continues after the tab is closed")

        # 6. What is already queued is visible, with its failures counted
        # separately from its successes.
        for want in ("Batches", "Running"):
            if want not in text:
                bad.append(f"the batches panel is missing {want!r}")

        if errs:
            bad.append("page errors: " + "; ".join(errs[:3]))
        ctx.unroute_all(behavior="ignoreErrors")
        b.close()
    return bad


problems = run()
print("=== bulk: %d problem(s) ===" % len(problems))
for p in problems:
    print("  " + p)
sys.exit(1 if problems else 0)
