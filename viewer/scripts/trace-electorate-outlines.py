"""Trace the outline of each electorate (header banner + painted map area) from the board image.

Writes src/electorate-outlines.json: { electorateId: [[x, y], ...] } in board pixel coordinates.
Run from the viewer folder:  python scripts/trace-electorate-outlines.py [debug.png]
Needs Pillow only.
"""
import json
import sys
from PIL import Image, ImageDraw, ImageFilter

BOARD = 'pic153824.webp'
REGIONS = 'pic153824-regions.json'
OUT = 'src/electorate-outlines.json'

# Search rectangle per electorate (x0, y0, x1, y1): keeps neighbouring maps and the side scrolls out.
RECTS = {
    'trier':       (262, 215, 552, 540),
    'koln':        (552, 215, 842, 540),
    'mainz':       (842, 215, 1118, 540),
    'rhein':       (0, 540, 318, 864),
    'saxony':      (318, 540, 638, 864),
    'brandenburg': (638, 540, 952, 864),
    'bohemia':     (952, 540, 1248, 864),
}
CLOSE = 13  # size of the closing filter that bridges the gap between banner and map


def trace(mask, w, h):
    """Moore-neighbour trace of the outer boundary of the 255-valued component."""
    px = mask.load()
    inside = lambda x, y: 0 <= x < w and 0 <= y < h and px[x, y] == 255
    start = next((x, y) for y in range(h) for x in range(w) if inside(x, y))
    dirs = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
    pts = [start]
    cur, d = start, 6  # we came from above-ish
    while True:
        for i in range(8):
            nd = (d + 6 + i) % 8  # start left of the previous direction
            nx, ny = cur[0] + dirs[nd][0], cur[1] + dirs[nd][1]
            if inside(nx, ny):
                cur, d = (nx, ny), nd
                break
        else:
            break
        if cur == start:
            break
        pts.append(cur)
    return pts


def rdp(pts, eps):
    if len(pts) < 3:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    norm = (dx * dx + dy * dy) ** 0.5 or 1e-9
    best, idx = 0.0, 0
    for i in range(1, len(pts) - 1):
        x0, y0 = pts[i]
        dist = abs(dy * x0 - dx * y0 + x2 * y1 - y2 * x1) / norm
        if dist > best:
            best, idx = dist, i
    if best <= eps:
        return [pts[0], pts[-1]]
    return rdp(pts[:idx + 1], eps)[:-1] + rdp(pts[idx:], eps)


def main():
    board = Image.open(BOARD).convert('RGB')
    regions = json.load(open(REGIONS, encoding='utf-8'))['regions']
    outlines = {}
    debug = board.copy() if len(sys.argv) > 1 else None

    for eid, (x0, y0, x1, y1) in RECTS.items():
        w, h = x1 - x0, y1 - y0
        crop = board.crop((x0, y0, x1, y1)).load()
        mask = Image.new('L', (w, h), 0)
        mp = mask.load()
        for y in range(h):
            for x in range(w):
                r, g, _ = crop[x, y]
                if r and g / r < 0.84:  # banner + map are orange/pink/purple, background is yellow-green
                    mp[x, y] = 255
        draw = ImageDraw.Draw(mask)
        own = [r for r in regions if r['id'].startswith(eid + '-')]
        for r in own:
            draw.polygon([(px - x0, py - y0) for px, py in r['points']], fill=255)

        # Closing (dilate then erode) on a padded canvas, so shapes touching the edge do not erode away.
        pad = CLOSE
        padded = Image.new('L', (w + 2 * pad, h + 2 * pad), 0)
        padded.paste(mask, (pad, pad))
        padded = padded.filter(ImageFilter.MaxFilter(CLOSE)).filter(ImageFilter.MinFilter(CLOSE))
        # Drop the speckle: open with a small filter.
        padded = padded.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))
        mask = padded.crop((pad, pad, pad + w, pad + h))

        # Keep only the component that holds the elector space.
        elector = next(r for r in own if r['id'] == f'{eid}-elector')
        seed = (int(elector['centroid']['x'] - x0), int(elector['centroid']['y'] - y0))
        ImageDraw.floodfill(mask, seed, 128)
        mask = mask.point(lambda v: 255 if v == 128 else 0)

        # Fill holes: flood the outside from a padded border, everything else is inside.
        border = Image.new('L', (w + 2, h + 2), 0)
        border.paste(mask, (1, 1))
        ImageDraw.floodfill(border, (0, 0), 64)
        mask = border.crop((1, 1, w + 1, h + 1)).point(lambda v: 0 if v == 64 else 255)

        pts = trace(mask, w, h)
        # Simplify the closed loop as two open halves split at the point farthest from the start.
        far = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)
        simple = rdp(pts[:far + 1], 1.5)[:-1] + rdp(pts[far:] + [pts[0]], 1.5)[:-1]
        outlines[eid] = [[x + x0, y + y0] for x, y in simple]
        print(f'{eid}: {len(pts)} boundary px -> {len(simple)} points')
        if debug:
            ImageDraw.Draw(debug).polygon([tuple(p) for p in outlines[eid]], outline=(255, 0, 255), width=3)

    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(outlines, f, separators=(',', ':'))
    if debug:
        debug.save(sys.argv[1])


if __name__ == '__main__':
    main()
