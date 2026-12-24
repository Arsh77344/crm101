"""Every fixed value the app writes must be one the database accepts.

The browser suites answer writes with fixtures, so a value the real database
refuses still looks saved. That is how approving a campaign came to fail on two
of its steps while its own suite passed. The lists below are the live CHECK
constraints, copied 2026-12-23; change them in the same commit as a migration.
"""
import glob, re, sys

A = {
 ("contacts","contact_type"): "B2B B2C Both Unknown", ("products","status"): "Draft Review Published Archived",
 ("products","availability"): "In stock|Limited|Reserved|Unavailable", ("orders","order_type"): "B2B B2C",
 ("orders","payment_method"): "Prepaid COD", ("opportunities","stage"): "New Qualified Proposal Negotiation Won Lost",
 ("marketing_permissions","channel"): "Email WhatsApp SMS Phone Other",
 ("marketing_permissions","status"): "Unknown Allowed OptedIn OptedOut Suppressed DoNotContact",
 ("showrooms","pricing_mode"): "Retail Wholesale Hidden", ("campaigns","status"): "Draft Scheduled Running Paused Completed Archived",
 ("campaign_posts","status"): "Idea|Draft|In review|Changes asked|Approved|Scheduled|Published",
 ("launch_jobs","stage"): "Photos Imagery Copy Pricing Review Published", ("launch_jobs","status"): "Queued Running Blocked Done Failed",
 ("suppliers","kind"): "Weaver Dyer Finisher Packaging Photographer Other", ("suppliers","status"): "Active Paused Ended",
 ("supplier_orders","status"): "Commissioned|On loom|Finishing|Received|Cancelled",
 ("shipments","status"): "Not booked|Booked|Picked up|In transit|Out for delivery|Delivered|RTO|Lost",
 ("payments","status"): "Created|Link sent|Paid|Failed|Refunded|Settled",
 ("tasks","status"): "To do|Doing|Blocked|Done", ("tasks","priority"): "Low Normal High Urgent",
 ("returns","resolution"): "Pending Exchange Refund Rejected Closed",
 ("stock_moves","reason"): "Received Sale Return Adjustment Damage Sample",
 ("collections","kind"): "Collection|Material|Occasion|Season|Price band|Audience|Other", ("collections","status"): "Active Draft Retired",
 ("links","kind"): "whatsapp url", ("message_templates","category"): "Marketing Utility Authentication Service",
 ("message_templates","provider_status"): "Draft Submitted Approved Rejected Paused",
 ("broadcasts","status"): "Draft Scheduled Sending Sent Paused Failed", ("brands","status"): "Active Paused Ended",
 ("payables","status"): "Accrued Approved Paid Reversed", ("campaign_threads","status"): "Drafting Approved Archived",
 ("campaign_messages","role"): "owner agent",
 ("expenses","category"): "Raw material|Weaving|Finishing|Packaging|Shipping|Marketing|Photography|Platform|Salaries|Other",
}
A = {k: set(v.split("|") if "|" in v else v.split()) for k, v in A.items()}
bad, seen = [], 0

def check(where, table, col, vals):
    global seen
    if (table, col) not in A: return
    for v in vals:
        seen += 1
        if v not in A[(table, col)]: bad.append(f"{where}: {table}.{col} = {v!r}, which the database refuses")

for f in glob.glob("app/**/*.jsx", recursive=True) + glob.glob("lib/*.js") + glob.glob("components/*.jsx"):
    s = open(f, encoding="utf-8").read()
    consts = {m[1]: re.findall(r"'([^']+)'", m[2]) for m in re.finditer(r"const ([A-Z_]+) = \[([^\]]*)\]", s)}
    # Literals inside insertRow / updateRow / .insert calls, whatever is nested.
    for m in re.finditer(r"(?:insertRow|updateRow)\(\s*'([a-z_]+)'|from\('([a-z_]+)'\)\s*\.insert\(", s):
        table, i, depth = m[1] or m[2], m.end(), 1
        while i < len(s) and depth: depth += (s[i] in "({") - (s[i] in ")}"); i += 1
        body = s[m.end():i]
        var = re.match(r"\s*([a-z][A-Za-z]*)\)", body)   # .insert(rows): read where rows was built
        if var: body = "".join(x[0] for x in re.finditer(r"(?:const %s\b|%s\.push\()[\s\S]{0,1400}?;\n" % (var[1], var[1]), s))
        for c, v in re.findall(r"\b([a-z_]+): '([^']*)'", body): check(f, table, c, [v])
    # Dropdowns: each belongs to the nearest table named above it.
    tables = [(m.start(), m[1]) for m in re.finditer(r"table: '([a-z_]+)'", s)]
    lookups = [m.span() for m in re.finditer(r"lookup: \{[^}]*\}", s)]
    tables = [(p, t) for p, t in tables if not any(a <= p < b for a, b in lookups)]
    main = tables[0][1] if tables else None
    for m in re.finditer(r"name: '([a-z_]+)'[^\n]*(?:\n[^\n{}]*)?options: (?:\[([^\]]*)\]|([A-Z_]+))", s):
        vals = re.findall(r"'([^']+)'", m[2]) if m[2] else consts.get(m[3], [])
        before = [t for p, t in tables if p < m.start()]
        # A side panel sits inside its own block; the page's own fields follow it.
        owner = before[-1] if before and s.find("fields: [", 0) >= 0 and m.start() < s.rfind("fields: [") else main
        if owner: check(f, owner, m[1], vals)

# The bulk page's styles must be ones the shoot knows.
page = open("app/(app)/bulk/page.jsx", encoding="utf-8").read()
styles = set(re.findall(r"\['([A-Z][a-z]+)', '", page[page.index("const MODES"):page.index("];", page.index("const MODES"))]))
unknown = styles - {"Clean", "Fabric", "Mannequin", "Model", "Detail", "Editorial"}
if not styles or unknown: bad.append(f"bulk styles the shoot does not know: {unknown or 'none found'}")
if seen < 80: bad.append(f"only {seen} values read; the reader has gone blind")

print(f"=== allowed values: {len(bad)} problem(s) in {seen} values written ===")
for b in bad: print(b)
sys.exit(1 if bad else 0)
