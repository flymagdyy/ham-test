#!/usr/bin/env python3
"""Find the best on-screen node whose text or content-desc contains LABEL.

Usage: find_node.py LABEL SCREEN_HEIGHT [ui.xml]
Prints "X Y" (tap point, device pixels) or nothing when there is no match.
Among matches it prefers nodes fully inside the screen and takes the widest one,
because WebView wraps a button's label in several nested nodes.
"""
import re
import sys

label = sys.argv[1]
screen_h = int(sys.argv[2]) if len(sys.argv) > 2 else 100000
path = sys.argv[3] if len(sys.argv) > 3 else "ui.xml"

try:
    xml = open(path, encoding="utf-8", errors="replace").read()
except OSError:
    sys.exit(0)

node_re = re.compile(r"<node\b[^>]*>")
bounds_re = re.compile(r'bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"')

best = None
for m in node_re.finditer(xml):
    node = m.group(0)
    text = re.search(r'text="([^"]*)"', node)
    desc = re.search(r'content-desc="([^"]*)"', node)
    hay = " ".join(x.group(1) for x in (text, desc) if x)
    if label not in hay:
        continue
    b = bounds_re.search(node)
    if not b:
        continue
    x1, y1, x2, y2 = (int(v) for v in b.groups())
    if y2 > screen_h - 40 or x2 <= x1 or y2 <= y1:
        continue
    area = (x2 - x1) * (y2 - y1)
    if best is None or area > best[0]:
        best = (area, (x1 + x2) // 2, (y1 + y2) // 2)

if best:
    print(best[1], best[2])
