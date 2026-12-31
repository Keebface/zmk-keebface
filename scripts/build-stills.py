#!/usr/bin/env python3
"""Draws the built-in 1-bit still images and writes web/stills.json.

Every still is drawn procedurally and natively for each display size (no scaling), so the
output is reproducible: running this script again gives the same file. Standard library only.

Output: [{"id", "name", "sizes": {"68x160": hex, "32x128": hex}}, ...]
Bit format (matches web/image.js): width * height bits, row-major from the top-left pixel,
most significant bit first, no per-row padding, last byte zero-padded, lowercase hex. 1 = lit.

Usage: python3 scripts/build-stills.py [output.json]
"""
import json
import math
import sys
from pathlib import Path

SIZES = [(68, 160), (32, 128)]
BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]


def dither(level):
    """Ordered-dither pattern: lights roughly `level` (0..1) of the pixels."""
    return lambda x, y: BAYER[y % 4][x % 4] < level * 16


def solid(x, y):
    return True


class Rng:
    """Small deterministic linear congruential generator."""

    def __init__(self, seed):
        self.state = seed & 0xFFFFFFFF

    def next(self):
        self.state = (self.state * 1664525 + 1013904223) & 0xFFFFFFFF
        return self.state / 2**32

    def int(self, lo, hi):
        return lo + int(self.next() * (hi - lo + 1))


class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.px = bytearray(w * h)

    def set(self, x, y, on=1):
        x, y = int(round(x)), int(round(y))
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[y * self.w + x] = 1 if on else 0

    def get(self, x, y):
        return self.px[y * self.w + x] if 0 <= x < self.w and 0 <= y < self.h else 0

    def line(self, x0, y0, x1, y1, on=1):
        x0, y0, x1, y1 = (int(round(v)) for v in (x0, y0, x1, y1))
        dx, sx = abs(x1 - x0), 1 if x0 < x1 else -1
        dy, sy = -abs(y1 - y0), 1 if y0 < y1 else -1
        err = dx + dy
        while True:
            self.set(x0, y0, on)
            if x0 == x1 and y0 == y1:
                return
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                x0 += sx
            if e2 <= dx:
                err += dx
                y0 += sy

    def fill(self, inside, pattern=solid, on=1):
        """Sets every pixel whose centre satisfies inside(x, y) and the pattern."""
        for y in range(self.h):
            for x in range(self.w):
                if inside(x, y) and pattern(x, y):
                    self.set(x, y, on)

    def disc(self, cx, cy, r, pattern=solid, on=1):
        self.fill(lambda x, y: (x - cx) ** 2 + (y - cy) ** 2 <= r * r, pattern, on)

    def ring(self, cx, cy, r, on=1):
        steps = max(16, int(r * 8))
        for i in range(steps):
            a = 2 * math.pi * i / steps
            self.set(cx + r * math.cos(a), cy + r * math.sin(a), on)

    def rect(self, x0, y0, x1, y1, pattern=solid, on=1):
        self.fill(lambda x, y: x0 <= x <= x1 and y0 <= y <= y1, pattern, on)

    def polygon(self, points, pattern=solid, on=1):
        def inside(x, y):
            hit, n = False, len(points)
            for i in range(n):
                (ax, ay), (bx, by) = points[i], points[(i + 1) % n]
                if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
                    hit = not hit
            return hit
        self.fill(inside, pattern, on)

    def outline(self, points, on=1):
        for i in range(len(points)):
            self.line(*points[i], *points[(i + 1) % len(points)], on)

    def star(self, x, y, big):
        self.set(x, y)
        if big:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                self.set(x + dx, y + dy)

    def hex(self):
        out = bytearray((self.w * self.h + 7) // 8)
        for i, p in enumerate(self.px):
            if p:
                out[i >> 3] |= 0x80 >> (i & 7)
        return out.hex()


def starry(c, rng, count, y_max, keep_out=lambda x, y: False, big_share=0.15):
    for _ in range(count):
        x, y = rng.int(1, c.w - 2), rng.int(1, int(y_max))
        if not keep_out(x, y):
            c.star(x, y, rng.next() < big_share)


def ridge(points, w):
    """Piecewise-linear height function through (x fraction, y) points."""
    def at(x):
        f = x / (w - 1)
        for (fa, ya), (fb, yb) in zip(points, points[1:]):
            if fa <= f <= fb:
                return ya + (yb - ya) * (f - fa) / (fb - fa)
        return points[-1][1]
    return at


# --- the stills ---------------------------------------------------------------------------


def peaks(w, h):
    c, s = Canvas(w, h), w / 68
    mx, my, mr = w * 0.68, h * 0.16, max(4, 9 * s)
    c.disc(mx, my, mr)
    c.disc(mx - mr * 0.35, my - mr * 0.2, mr * 0.22, on=0)
    c.disc(mx + mr * 0.3, my + mr * 0.35, mr * 0.15, on=0)
    starry(c, Rng(11), int(40 * s), h * 0.45, lambda x, y: (x - mx) ** 2 + (y - my) ** 2 < (mr + 3) ** 2)
    back = ridge([(0, h * .52), (.18, h * .40), (.34, h * .50), (.55, h * .33), (.78, h * .47), (1, h * .38)], w)
    c.fill(lambda x, y: y >= back(x), dither(0.25))
    for x in range(w):
        c.set(x, back(x))
    front = ridge([(0, h * .62), (.28, h * .45), (.5, h * .63), (.74, h * .50), (1, h * .66)], w)
    c.fill(lambda x, y: y >= front(x), on=0)
    c.fill(lambda x, y: y >= front(x) and y <= h * .80, lambda x, y: (x + y) % 3 == 0)
    c.fill(lambda x, y: y >= front(x) and y < front(x) + 5 * s + 2)  # snow caps and ridge line
    lake = h * .80
    c.rect(0, lake, w - 1, lake)
    for i, y in enumerate(range(int(lake) + 3, h, 4)):
        for x in range(w):
            if (x + i * 5) % 11 < 6 and abs(x - mx) < (mr + 2 + i):
                c.set(x, y)
            elif (x + i * 7) % 17 == 0:
                c.set(x, y)
    return c


def crescent(w, h):
    c, s = Canvas(w, h), w / 68
    cx, cy, r = w * 0.5, h * 0.30, 24 * s
    c.disc(cx, cy, r)
    c.disc(cx + r * 0.45, cy - r * 0.25, r * 0.85, on=0)
    starry(c, Rng(7), int(70 * s), h * 0.82, lambda x, y: (x - cx) ** 2 + (y - cy) ** 2 < (r + 3) ** 2, 0.2)
    for fx, fy in ((.82, .12), (.18, .58), (.72, .66)):
        x, y, a = w * fx, h * fy, max(2, round(4 * s))
        c.line(x - a, y, x + a, y)
        c.line(x, y - a, x, y + a)
        c.set(x - 1, y - 1, 0), c.set(x + 1, y + 1, 0), c.set(x + 1, y - 1, 0), c.set(x - 1, y + 1, 0)
    hills = lambda x: h * 0.90 - 6 * s * math.sin(x / w * math.pi * 1.6 + 0.4) - 3 * math.sin(x / 5)
    c.fill(lambda x, y: y >= hills(x))
    return c


def rocket(w, h):
    c, s = Canvas(w, h), w / 68
    cx, half = w / 2, 11 * s + 1
    top, body_top, body_bot = h * 0.08, h * 0.24, h * 0.60
    starry(c, Rng(3), int(45 * s), h - 2, lambda x, y: abs(x - cx) < half + 3 * s + 3, 0.2)
    c.fill(lambda x, y: top <= y <= body_top and abs(x - cx) <= half * math.sqrt((y - top) / (body_top - top)))
    c.rect(cx - half, body_top, cx + half, body_bot)
    for y in (body_top + 1, body_bot - 4 * s - 1):  # bands
        c.rect(cx - half + 2, y, cx + half - 2, y + max(1, s * 2), on=0)
    wy, wr = h * 0.36, 6 * s + 0.5
    c.disc(cx, wy, wr, on=0)
    c.ring(cx, wy, wr - 1)
    c.disc(cx - wr * 0.3, wy - wr * 0.3, max(0.8, wr * 0.25))
    fin_top, fin_bot, reach = h * 0.48, h * 0.66, 11 * s + 2
    for d in (-1, 1):
        c.polygon([(cx + d * half, fin_top), (cx + d * (half + reach), fin_bot),
                   (cx + d * (half + reach), fin_bot + 3 * s), (cx + d * half, body_bot)])
    nozzle = body_bot + 4 * s + 1
    c.polygon([(cx - half * 0.6, body_bot), (cx + half * 0.6, body_bot),
               (cx + half * 0.75, nozzle), (cx - half * 0.75, nozzle)], on=1)
    flame_len = h * 0.22
    def flame(x, y):
        t = (y - nozzle) / flame_len
        return 0 <= t <= 1 and abs(x - cx) <= half * 0.75 * (1 - t) ** 0.7 * (1 + 0.15 * math.sin(y * 1.3))
    c.fill(flame, dither(0.5))
    c.fill(lambda x, y: flame(x, y) and (y - nozzle) < flame_len * 0.35 and abs(x - cx) < half * 0.3)
    for i, (fx, fr) in enumerate(((.25, 7), (.75, 8), (.5, 9))):
        c.ring(w * fx, h - 4 * s - fr * s * 0.5 - i, max(2.5, fr * s))
    return c


def lighthouse(w, h):
    c, s = Canvas(w, h), w / 68
    cx, lamp_y = w / 2, h * 0.20
    starry(c, Rng(5), int(35 * s), h * 0.55, lambda x, y: abs(x - cx) < 10 * s + 4 or abs(y - lamp_y) < 12 * s + 4)
    for d in (-1, 1):  # light beams
        c.polygon([(cx + d * 6 * s, lamp_y - 1), (cx + d * w, lamp_y - 12 * s - 4), (cx + d * w, lamp_y + 12 * s + 4)],
                  dither(0.25))
    base, top = h * 0.80, h * 0.29
    hw_top, hw_bot = 7 * s + 1, 12 * s + 2
    hw = lambda y: hw_top + (hw_bot - hw_top) * (y - top) / (base - top)
    band = (base - top) / 6
    c.fill(lambda x, y: top <= y <= base and abs(x - cx) <= hw(y) and int((y - top) / band) % 2 == 0)
    c.fill(lambda x, y: top <= y <= base and abs(abs(x - cx) - hw(y)) < 0.8)
    c.rect(cx - hw_top - 3 * s, top - 2 * s - 1, cx + hw_top + 3 * s, top - 1)  # gallery
    c.rect(cx - 6 * s, lamp_y - 6 * s, cx + 6 * s, lamp_y + 6 * s, on=0)
    c.outline([(cx - 6 * s, lamp_y - 6 * s), (cx + 6 * s, lamp_y - 6 * s), (cx + 6 * s, lamp_y + 6 * s), (cx - 6 * s, lamp_y + 6 * s)])
    c.disc(cx, lamp_y, 3 * s + 0.6)
    roof = lamp_y - 6 * s
    c.polygon([(cx - 8 * s - 1, roof), (cx + 8 * s + 1, roof), (cx, roof - 9 * s - 2)])
    c.set(cx, roof - 9 * s - 4)
    door = 4 * s + 1
    c.rect(cx - door / 2, base - 7 * s - 2, cx + door / 2, base, on=0)
    rocks = lambda x: base - 2 + 4 * s * abs(math.sin(x / (9 * s + 2)))
    c.fill(lambda x, y: y >= rocks(x) and y <= base + 8 * s + 3)
    for i, y in enumerate(range(int(base + 12 * s + 6), h, max(4, int(5 * s)))):
        for x in range(w):
            if math.sin((x + i * 4) / (2.2 + s)) > 0.55:
                c.set(x, y + (1 if math.sin((x + i * 4) / (2.2 + s)) > 0.85 else 0))
    return c


def tree(w, h):
    c, s = Canvas(w, h), w / 68
    ground = h * 0.88
    rng = Rng(21)
    leaves = []

    def branch(x, y, angle, length, depth):
        x2, y2 = x + length * math.cos(angle), y - length * math.sin(angle)
        thick = max(0, depth - 4) * s
        for o in range(-int(thick), int(thick) + 1):
            c.line(x + o * 0.5, y, x2 + o * 0.5, y2)
        if depth == 0:
            leaves.append((x2, y2))
            return
        spread = 0.42 + 0.08 * rng.next()
        branch(x2, y2, angle + spread, length * 0.74, depth - 1)
        branch(x2, y2, angle - spread, length * 0.74, depth - 1)

    trunk = h * 0.17
    c.rect(w / 2 - 2 * s - 0.5, ground - trunk, w / 2 + 2 * s + 0.5, ground)
    branch(w / 2, ground - trunk, math.pi / 2, h * 0.12, 7)
    for x, y in leaves:
        c.disc(x, y, 2.6 * s + 0.6, dither(0.6))
        c.set(x, y)
    c.rect(0, ground, w - 1, ground)
    for x in range(0, w, 3):
        c.line(x, ground, x + 1, ground - 2 - (x * 7 % 3))
    c.fill(lambda x, y: y > ground + 2, dither(0.25))
    moon = (w * 0.82, h * 0.07, 4 * s + 1.5)
    c.disc(*moon)
    c.disc(moon[0] - 2 * s - 1, moon[1] - 1, moon[2], on=0)
    return c


def tiles(w, h):
    c = Canvas(w, h)
    t = w // 4  # four tiles across
    rows = h // t
    oy = (h - rows * t) // 2

    def lit(x, y):
        if y < oy or y >= oy + rows * t:
            return False
        tx, ty = x % t, (y - oy) % t
        d = abs(tx - (t - 1) / 2) + abs(ty - (t - 1) / 2)
        k = int(d) // 2
        return k % 2 == 0 or ((x // t + (y - oy) // t) % 2 and int(d) % 2 == 0)
    c.fill(lit)
    for x in range(w):
        c.set(x, oy - 2), c.set(x, oy + rows * t + 1)
    return c


def sunset(w, h):
    c, s = Canvas(w, h), w / 68
    horizon, cx, r = h * 0.45, w / 2, 24 * s + 1
    c.fill(lambda x, y: y < horizon and (x - cx) ** 2 + (y - horizon) ** 2 <= r * r
           and not (y > horizon - r * 0.55 and int(horizon - y) % max(3, int(4 * s) + 1) == 0))
    for i, fy in enumerate((.10, .16, .22)):  # clouds
        x0 = w * (.15 + .3 * i)
        c.line(x0, h * fy, x0 + 18 * s + 4, h * fy)
        c.line(x0 + 3, h * fy - 1, x0 + 10 * s + 2, h * fy - 1)
    birds = [(.2, .30), (.28, .27), (.75, .33)]
    for fx, fy in birds:
        x, y = w * fx, h * fy
        c.set(x, y), c.set(x - 1, y - 1), c.set(x + 1, y - 1)
        if s > .6:
            c.set(x - 2, y - 1), c.set(x + 2, y - 1)
    c.rect(0, horizon, w - 1, horizon)
    y, gap, i = horizon + 2, 1.6, 0
    while y < h:
        for x in range(w):
            near_sun = abs(x - cx) < r * (1 - (y - horizon) / (h - horizon) * 0.4) * 0.8
            wave = math.sin(x / (2 + gap) + i * 1.7) > (0.2 if near_sun else 0.6)
            if wave:
                c.set(x, y)
        i += 1
        gap *= 1.12
        y += gap
    return c


def skyline(w, h):
    c, s = Canvas(w, h), w / 68
    rng = Rng(42)
    c.disc(w * 0.25, h * 0.10, 6 * s + 1, dither(0.75))
    c.ring(w * 0.25, h * 0.10, 6 * s + 1)
    starry(c, Rng(9), int(30 * s), h * 0.35, lambda x, y: (x - w * .25) ** 2 + (y - h * .10) ** 2 < (8 * s + 3) ** 2)
    ground = h * 0.90
    x = -2
    back = []
    while x < w:  # back row: dithered silhouettes
        bw = rng.int(int(6 * s) + 3, int(12 * s) + 4)
        back.append((x, x + bw, ground - h * (0.30 + 0.25 * rng.next())))
        x += bw
    for x0, x1, top in back:
        c.rect(x0, top, x1, ground, dither(0.25))
    x = 0
    while x < w:  # front row: outlined towers with lit windows
        bw = rng.int(int(9 * s) + 4, int(16 * s) + 5)
        top = ground - h * (0.18 + 0.35 * rng.next())
        x1 = min(w - 1, x + bw - 2)
        c.rect(x, top, x1, ground, on=0)
        c.outline([(x, ground), (x, top), (x1, top), (x1, ground)])
        for wy in range(int(top) + 3, int(ground) - 2, 4):
            for wx in range(x + 2, x1 - 1, 3):
                if rng.next() < 0.45:
                    c.set(wx, wy), c.set(wx, wy + 1)
        if bw > 12 * s + 4 and rng.next() < 0.6:
            c.line((x + x1) / 2, top, (x + x1) / 2, top - 6 * s - 2)
        x += bw
    c.rect(0, ground, w - 1, h - 1, dither(0.5))
    c.rect(0, ground, w - 1, ground)
    return c


def constellation(w, h):
    c, s = Canvas(w, h), w / 68
    starry(c, Rng(13), int(90 * s), h - 2, big_share=0)
    pts = [(.20, .14), (.42, .22), (.70, .12), (.62, .36), (.34, .44), (.50, .58), (.80, .64),
           (.28, .74), (.58, .88)]
    edges = [(0, 1), (1, 2), (1, 3), (3, 4), (4, 1), (4, 5), (5, 6), (5, 7), (7, 8), (6, 8)]
    xy = [(w * 0.08 + fx * w * 0.84, fy * h) for fx, fy in pts]
    for a, b in edges:
        (x0, y0), (x1, y1) = xy[a], xy[b]
        n = int(max(abs(x1 - x0), abs(y1 - y0)))
        for i in range(n + 1):
            if i % 2 == 0:
                c.set(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)
    for i, (x, y) in enumerate(xy):
        r = (2.5 if i in (1, 5, 8) else 1.6) * max(s, 0.75)
        c.disc(x, y, r + 1.4, on=0)
        c.disc(x, y, r)
        if i in (1, 5, 8):
            a = r + 2.5
            c.line(x - a, y, x + a, y), c.line(x, y - a, x, y + a)
    return c


def balloon(w, h):
    c, s = Canvas(w, h), w / 68
    cx, cy, r = w / 2, h * 0.27, 27 * s + 1
    tip = cy + r * 1.55

    def half(y):  # envelope half-width at row y
        if y <= cy:
            return math.sqrt(max(0, r * r - (y - cy) ** 2))
        t = (y - cy) / (tip - cy)
        return r * (1 - t ** 1.6) * (1 - 0.3 * t) if t <= 1 else -1

    def env(x, y):
        return y >= cy - r and half(y) >= abs(x - cx)

    gores = 6
    def gore(x, y):
        hw = half(y)
        u = (x - cx) / hw if hw > 0 else 0
        k = int((math.asin(max(-1, min(1, u))) / math.pi + 0.5) * gores)
        return k % 2 == 0
    c.fill(lambda x, y: env(x, y) and gore(x, y))
    c.fill(lambda x, y: env(x, y) and not gore(x, y), dither(0.25))
    c.fill(lambda x, y: env(x, y) and not env(x - 1, y) or env(x, y) and not env(x + 1, y) or env(x, y) and not env(x, y - 1))
    mouth = tip - 2
    by, bw, bh = tip + 13 * s + 4, 6 * s + 1, 7 * s + 2
    for d in (-1, 1):
        c.line(cx + d * half(mouth), mouth, cx + d * bw * 0.9, by)
    c.rect(cx - bw, by, cx + bw, by + bh)
    c.fill(lambda x, y: abs(x - cx) < bw and by < y < by + bh and (x + y) % 2 == 0, on=0)
    for fx, fy, n in ((.2, .70, 3), (.72, .82, 4), (.12, .92, 3)):  # clouds: outlined puffs
        x, y, pr = w * fx, h * fy, 3 * s + 1.5
        puffs = [(x + i * (pr * 1.4), y - (pr * 0.6 if i % 2 else 0), pr * (1.25 if i % 2 else 1)) for i in range(n)]
        cloud = lambda px, py: py <= y + pr * 0.5 and any((px - a) ** 2 + (py - b) ** 2 <= r * r for a, b, r in puffs)
        c.fill(lambda px, py: cloud(px, py) and not (cloud(px - 1, py) and cloud(px + 1, py)
                                                     and cloud(px, py - 1) and cloud(px, py + 1)))
    sx, sy, sr = w * 0.84, h * 0.66, 4 * s + 1.2  # a small balloon far away
    c.disc(sx, sy, sr)
    c.polygon([(sx - sr, sy + 0.5), (sx + sr, sy + 0.5), (sx, sy + sr * 1.8)])
    c.line(sx, sy + sr * 1.8, sx, sy + sr * 2.4)
    return c


STILLS = [
    ("peaks", "Mountain peaks", peaks),
    ("crescent", "Crescent moon", crescent),
    ("rocket", "Rocket", rocket),
    ("lighthouse", "Lighthouse", lighthouse),
    ("tree", "Tree", tree),
    ("tiles", "Diamond tiles", tiles),
    ("sunset", "Sunset sea", sunset),
    ("skyline", "City skyline", skyline),
    ("constellation", "Constellation", constellation),
    ("balloon", "Hot-air balloon", balloon),
]


def canvases():
    """Yields (id, name, {"WxH": Canvas}) for every still."""
    for key, name, draw in STILLS:
        yield key, name, {f"{w}x{h}": draw(w, h) for w, h in SIZES}


def main():
    root = Path(__file__).resolve().parent.parent
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "web" / "stills.json"
    stills = [{"id": key, "name": name, "sizes": {size: c.hex() for size, c in sizes.items()}}
              for key, name, sizes in canvases()]
    out.write_text(json.dumps(stills, indent=1) + "\n")
    print(f"wrote {len(stills)} stills to {out}")


if __name__ == "__main__":
    main()
