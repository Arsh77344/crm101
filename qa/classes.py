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

    print("=== classes: %d problem(s) (%d classes in use, %d defined in the stylesheet) ==="
          % (len(problems), len(used), len(known)))
    for p in problems:
        print("  " + p)
    for rel, frag in sorted(set(unresolved)):
        print("  (not resolvable here: %s in %s)" % (frag, rel))
    sys.exit(1 if problems else 0)


run()
