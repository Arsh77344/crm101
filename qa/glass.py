# Liquid glass: layer discipline, restraint, and the states it must survive.
#
# Apple's model has exactly two layers. The functional layer -- bars, rails,
# sheets, the controls floating over media -- may use the material. The content
# layer -- cards, rows, tables, panels -- may not; the guide calls glass there a
# defect, because it destroys the hierarchy the material exists to create.
#
# Nothing else in this suite can see that rule. A card with a backdrop filter
# builds, renders, passes every class and contrast check, and looks plausible in
# a screenshot. It is wrong on a rule no screenshot carries, which is exactly
# the kind of thing worth spending a check on.
import re, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSS = os.path.join(ROOT, "app", "globals.css")

# The functional layer, by selector. Adding to this list is a design decision;
# it should take an argument, not a reflex.
# Content-layer surfaces that carry glass anyway, by an explicit decision of
# the owner, recorded here so the next person reads a choice rather than a
# mistake. The guide puts glass on the functional layer only; the tiles are a
# deliberate exception, and the line is drawn at things that do not scroll:
# tables, lists and detail panels stay opaque, where the cost is real.
DECIDED = {".kpi-row .card", ".measure-grid>div"}

FUNCTIONAL = {
    ".campaign-rail", ".category-filter", ".detail-switch", ".toolbar", ".brand-picker",
    ".topbar",      # the toolbar
    ".sidebar",     # the rail
    ".lb",          # the lightbox scrim, over photographs
    ".lb-x",        # its controls, the clear variant
    ".lb-nav",
}

src = open(CSS, encoding="utf-8").read()
bare = re.sub(r"/\*.*?\*/", " ", src, flags=re.S)
problems = []

# Every rule that applies a backdrop filter, with the selector that carries it.
for block in re.finditer(r"([^{}]+)\{([^{}]*)\}", bare):
    sel, body = block.group(1).strip(), block.group(2)
    if "backdrop-filter" not in body:
        continue
    if re.search(r"backdrop-filter\s*:\s*none", body):
        continue          # a fallback turning it off, which is the point
    flat = " ".join(sel.split())
    if flat in DECIDED:
        continue
    names = set(re.findall(r"\.[a-zA-Z0-9_-]+", sel))
    if not names:
        continue
    outside = names - FUNCTIONAL
    if outside:
        problems.append(
            f"`{sel.splitlines()[0].strip()}` applies glass to {', '.join(sorted(outside))} — "
            "the content layer. Glass belongs on bars, rails, sheets and controls "
            "over media; on cards and rows it flattens the hierarchy it exists to make")

# Restraint: the guide says a few of the most important functional elements, not
# a surface anywhere one would fit.
applied = len([1 for b in re.finditer(r"([^{}]+)\{([^{}]*)\}", bare)
               if "backdrop-filter" in b.group(2)
               and not re.search(r"backdrop-filter\s*:\s*none", b.group(2))])
if applied > 12:
    problems.append(f"{applied} rules apply a backdrop filter — glass stacked on glass "
                    "blurs the hierarchy; the guide asks for the few most important only")

# The states. A person who turns these on is asking for the effect to stop, and
# thinning the blur is not stopping.
for query, what in ((r"@media\s*\(\s*prefers-reduced-transparency\s*:\s*reduce",
                     "reduced transparency"),
                    (r"@media\s*\(\s*prefers-contrast\s*:\s*more", "increased contrast")):
    m = re.search(query + r"[^{]*\{", src)
    if not m:
        problems.append(f"nothing answers {what} — the material has no opaque fallback, "
                        "so a person who asked for less of it still gets all of it")
        continue
    # The block must actually switch the glass off, not merely exist.
    depth, i, body = 1, m.end(), []
    while i < len(src) and depth:
        if src[i] == "{": depth += 1
        elif src[i] == "}": depth -= 1
        if depth: body.append(src[i])
        i += 1
    body = "".join(body)
    for surface in (".topbar", ".sidebar"):
        if not re.search(re.escape(surface) + r"[^{]*\{[^}]*backdrop-filter\s*:\s*none", body):
            problems.append(f"the {what} fallback leaves {surface} translucent")

# The scroll edge effect: Apple asks for a fade where content meets a bar,
# INSTEAD of a solid fill painted under it.
if ".topbar::after" not in src:
    problems.append("the toolbar has no scroll edge effect — content collides with the bar "
                    "instead of fading into it")

print("=== liquid glass: %d problem(s) (%d glass rule(s), %d functional, %d decided) ==="
      % (len(problems), applied, len(FUNCTIONAL), len(DECIDED)))
for p in problems:
    print("  " + p)
sys.exit(1 if problems else 0)
