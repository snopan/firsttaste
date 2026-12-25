#!/usr/bin/env python3
"""Stamp each page's own scripts and stylesheets with a hash of their content.

GitHub Pages caches files for up to 10 minutes, so right after a push a phone
can get the new index.html with the old app.js, and break. With every local
<script src> and <link href> written as app.js?v=<hash>, a page that changed
asks for files by a name the cache has never seen.

Run it before committing a change to any .js or .css:

    python3 stamp.py          # rewrite the pages
    python3 stamp.py --check  # only say whether they are stale (CI runs this)
"""

import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PAGES = ["index.html", "order/index.html", "takeaway/index.html"]

# src="app.js" or href="../order/style.css", with or without ?v=…; never
# an absolute or external URL.
ASSET = re.compile(r'(<(?:script|link)\b[^>]*?\b(?:src|href)=")((?![a-z]+:|/|#)[^"?]+\.(?:js|css))(?:\?v=[0-9a-f]*)?(")')


def stamped(page: Path) -> str:
    def stamp(m: re.Match) -> str:
        asset = (page.parent / m.group(2)).resolve()
        digest = hashlib.sha256(asset.read_bytes()).hexdigest()[:10]
        return f"{m.group(1)}{m.group(2)}?v={digest}{m.group(3)}"

    return ASSET.sub(stamp, page.read_text(encoding="utf-8"))


def main() -> int:
    check = "--check" in sys.argv[1:]
    stale = []
    for name in PAGES:
        page = ROOT / name
        old = page.read_text(encoding="utf-8")
        new = stamped(page)
        if new == old:
            continue
        stale.append(name)
        if not check:
            page.write_text(new, encoding="utf-8")
    if check and stale:
        print("stale asset stamps in " + ", ".join(stale) + ": run python3 stamp.py and commit", file=sys.stderr)
        return 1
    for name in stale:
        print("stamped " + name)
    return 0


if __name__ == "__main__":
    sys.exit(main())
