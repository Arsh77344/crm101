#!/usr/bin/env python3
"""Every class a page writes has a rule behind it.

This exists because of a real one. The competitors page shipped with
`className="t"` on two tables, and the project's table class is `.table` --
there is no `.t` rule anywhere. Both tables rendered as bare unstyled markup,
and every check passed, because the browser suites assert on text and a class
with no rule produces no error, no warning and no visible failure other than
looking wrong.

So: read the class vocabulary out of the stylesheet, read every class the app
writes, and report the difference. Literal tokens only -- a class assembled at
runtime cannot be resolved here and is reported as unresolvable rather than
guessed at.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSS = os.path.join(ROOT, "app", "globals.css")

# Written by the framework or the platform rather than by the stylesheet.
ALLOWED = {
    "dark",            # the theme flag on <html>
    "sr-only",
}

# Bare class names defined more than once at the top level before this check
# existed. Not approved, just known: each is a later rule quietly winning over
# an earlier one, and whether that was intended has not been looked at.
KNOWN_DUPES = {
    "bar": 2, "card": 3, "card-head": 2, "content": 2, "legend-row": 2,
    "page-sub": 3, "page-title": 2, "shell": 2, "sidebar": 2, "signal-pair": 2,
    "stat": 2, "t-wrap": 2, "topbar": 2, "topbar-acts": 2,
}

problems = []


def defined():
    css = open(CSS, encoding="utf-8").read()
    names = set(re.findall(r"\.([a-z][a-zA-Z0-9_-]*)", css))
    if len(names) < 100:
        raise SystemExit("classes.py read only %d classes out of globals.css, which cannot be "
                         "right -- the selector pattern has stopped matching." % len(names))
    return names | ALLOWED


def files():
    out = []
    for base in ("app", "components"):
        for dirpath, _, names in os.walk(os.path.join(ROOT, base)):
            if "node_modules" in dirpath:
                continue
            for n in names:
                if n.endswith((".jsx", ".js")):
                    out.append(os.path.join(dirpath, n))
    return sorted(out)


def run():
    known = defined()
    used = {}        # class -> set of files
    unresolved = []

    for path in files():
        src = open(path, encoding="utf-8").read()
        rel = os.path.relpath(path, ROOT)

        # className="a b c"
        for m in re.finditer(r'className="([^"]*)"', src):
            for tok in m.group(1).split():
                used.setdefault(tok, set()).add(rel)

        # className={`a b ${expr} c`} -- the literal parts are checkable, the
        # interpolations are not.
        for m in re.finditer(r"className=\{`([^`]*)`\}", src):
            body = m.group(1)
            for piece in re.split(r"\$\{[^}]*\}", body):
                for tok in piece.split():
                    used.setdefault(tok, set()).add(rel)
            # A class built by joining a prefix to an expression cannot be
            # resolved from the source, so say so rather than passing it.
            for frag in re.findall(r"([a-z][a-z0-9-]*)\$\{", body):
                unresolved.append((rel, frag + "${…}"))

        # className={'a'} and className={"a"}
        for m in re.finditer(r"""className=\{['"]([^'"]*)['"]\}""", src):
            for tok in m.group(1).split():
                used.setdefault(tok, set()).add(rel)

    if len(used) < 40:
        raise SystemExit("classes.py found only %d classes in use across the app, which cannot be "
                         "right -- the className patterns have stopped matching." % len(used))

    for name, where in sorted(used.items()):
        if name not in known:
            problems.append("`%s` has no rule in globals.css — used in %s"
                            % (name, ", ".join(sorted(where)[:3])))

    # A bare single-class selector defined twice. The second wins, so writing
    # `.look-thumb` for a new component silently reskins every older one -- and
    # nothing reports it, because both classes exist and both pages render.
    # Variants (`.look-card.on`, `.btn:hover`) are not this: they are meant to
    # layer, so only selectors that are exactly one plain class count.
    css_text = open(CSS, encoding="utf-8").read()
    css_text = re.sub(r"/\*.*?\*/", " ", css_text, flags=re.S)
    # Only the top level. A class redefined inside @media or @supports is meant
    # to be overridden -- that is what those blocks are for -- so counting
    # across them reports every responsive rule and every feature fallback in
    # the file as a clash.
    out, skip, level = [], 0, 0
    for tok in re.split(r"(@(?:media|supports|container)[^{]*\{|\{|\})", css_text):
        if tok.startswith("@"):
            skip += 1
            level += 1
            continue
        if tok == "{":
            level += 1
            if not skip:
                out.append("{")        # kept: the selector scan looks for it
            continue
        if tok == "}":
            level -= 1
            if skip and level < skip:
                skip = 0
            elif not skip:
                out.append("}")
            continue
        if not skip:
            out.append(tok)
    css_text = "".join(out)

    bare = {}
    for block in re.findall(r"([^{}]+)\{", css_text):
        for sel in block.split(","):
            sel = sel.strip()
            m = re.fullmatch(r"\.([a-z][a-zA-Z0-9_-]*)", sel)
            if m:
                bare[m.group(1)] = bare.get(m.group(1), 0) + 1
    # Fourteen of these were already here when the check was written, and
    # going through them is its own piece of work. They are recorded with the
    # count they had, so the check fails on a NEW clash or on one of these
    # getting worse, rather than printing a wall of old news nobody reads.
    for name, n in sorted(bare.items()):
        if n <= 1:
            continue
        was = KNOWN_DUPES.get(name)
        if was is None:
            problems.append(f"`.{name}` is defined {n} times as a bare class — the later rule "
                            f"wins everywhere, including on whatever the earlier one was for")
        elif n > was:
            problems.append(f"`.{name}` is now defined {n} times as a bare class, up from {was}")
    for name, was in KNOWN_DUPES.items():
        if bare.get(name, 0) < was:
            print(f"  (one fewer `.{name}` rule than recorded — tighten KNOWN_DUPES)")

    print("=== classes: %d problem(s) (%d classes in use, %d defined in the stylesheet) ==="
          % (len(problems), len(used), len(known)))
    for p in problems:
        print("  " + p)
    for rel, frag in sorted(set(unresolved)):
        print("  (not resolvable here: %s in %s)" % (frag, rel))
    sys.exit(1 if problems else 0)


run()
