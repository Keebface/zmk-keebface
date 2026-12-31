#!/usr/bin/env python3
"""Build web/layouts.json from the physical layouts in a ZMK checkout.

Usage: scripts/build-layouts.py <path-to-zmk-checkout> [output.json]

The designer draws a 2D top view of each keyboard half around its displays.
ZMK (v0.3 and later) describes key positions in `zmk,physical-layout` device
tree nodes; this script reads those for the keyboards in web/hardware.json,
splits every layout into a left and a right half, and adds where the
controller and the display sit. Those last two are hand-authored below from
photos and build guides, not from ZMK, so they are marked approximate.

Units: ZMK uses centi-key-units (100 = one 19.05 mm key) and centi-degrees.
The output is in millimetres and degrees.
"""

import json
import re
import sys
from pathlib import Path

UNIT_MM = 19.05
ROOT = Path(__file__).resolve().parent.parent

# nice!nano v2 / Pro Micro footprint, mm (long axis vertical on every board here).
CONTROLLER_MM = (18.0, 33.3)

# Display active areas. Pitch = mm per pixel, used to size the slot the
# editor canvas is laid over. Portrait orientation as used in the designer.
DISPLAYS = {
    "nice!view": {
        "panel": "Sharp LS011B7DH03",
        "px": [68, 160],
        "activeMm": [13.3, 31.2],
        "pitch": 0.195,
    },
    "OLED": {
        "panel": "0.91 inch SSD1306 128x32",
        "px": [32, 128],
        "activeMm": [5.6, 22.4],
        "pitch": 0.175,
    },
    "Custom": {"panel": "unknown", "pitch": 0.18},
}

# Per keyboard: which layout to use and where the controller sits on the LEFT
# half, in ZMK centi-units of the full layout (centre x, top y). The right
# half is the mirror image. On all of these boards the display module is
# mounted over the controller, long axis vertical, so the display is centred
# on the controller.
#
# `layout` is the node label; None means "the shield's chosen layout, else the
# one with most keys".
KEYBOARDS = {
    "corne": {
        "layout": None,
        "controller": (650, 24),
        "note": "6 column layout (the shield default); the 5 column layout "
                "is the same board with the outer column removed.",
    },
    "lily58": {"layout": None, "controller": (650, 25), "note": ""},
    "sofle": {"layout": None, "controller": (650, 24),
              "note": "The inner key in the bottom alpha row is the encoder "
                      "position on many builds."},
    "jorne": {"layout": None, "controller": (750, 24),
              "note": "Full layout (with the extra pinky key)."},
    "jian": {"layout": None, "controller": (750, 37),
             "note": "Full layout (with the extra pinky key)."},
    # No physical layout in ZMK v0.3 and no source precise enough to draw
    # one faithfully: the designer falls back to bare displays.
    "microdox": None,
    "elephant42": None,
}

NODE_RE = re.compile(
    r"(\w+)\s*:\s*[\w@,-]+\s*\{([^{}]*?compatible\s*=\s*\"zmk,physical-layout\"[^{}]*?)\}",
    re.S,
)
KEY_RE = re.compile(r"&key_physical_attrs((?:\s+\(?-?\d+\)?){7})")
NAME_RE = re.compile(r"display-name\s*=\s*\"([^\"]*)\"")
INCLUDE_RE = re.compile(r"#include\s*<(layouts/[^>]+)>")
CHOSEN_RE = re.compile(r"zmk,physical-layout\s*=\s*&(\w+)")


def strip_comments(text):
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return re.sub(r"//[^\n]*", "", text)


def parse_layouts(path):
    """Return {label: {"name", "keys": [[w,h,x,y,rot,rx,ry], ...]}} for a file."""
    text = strip_comments(path.read_text())
    found = {}
    for label, body in NODE_RE.findall(text):
        keys = [[int(v.strip("()")) for v in m.split()] for m in KEY_RE.findall(body)]
        name = NAME_RE.search(body)
        found[label] = {"name": name.group(1) if name else label, "keys": keys}
    return found


def shield_layouts(app, kb):
    """Collect the layouts a shield includes or defines, and its chosen one."""
    shield = app / "boards" / "shields" / kb
    files = sorted(shield.glob("*.dtsi")) + sorted(shield.glob("*.overlay"))
    layouts, chosen = {}, None
    for f in files:
        text = strip_comments(f.read_text())
        for inc in INCLUDE_RE.findall(text):
            p = app / "dts" / inc
            if p.exists():
                for label, lay in parse_layouts(p).items():
                    layouts[label] = dict(lay, source=str(p.relative_to(app.parent)))
        for label, lay in parse_layouts(f).items():
            layouts[label] = dict(lay, source=str(f.relative_to(app.parent)))
        m = CHOSEN_RE.search(text)
        chosen = chosen or (m.group(1) if m else None)
    return layouts, chosen


def rotate(px, py, deg, cx, cy):
    import math
    a = math.radians(deg)
    dx, dy = px - cx, py - cy
    return cx + dx * math.cos(a) - dy * math.sin(a), cy + dx * math.sin(a) + dy * math.cos(a)


def centre(key):
    w, h, x, y, rot, rx, ry = key
    return rotate(x + w / 2, y + h / 2, rot / 100, rx, ry) if rot else (x + w / 2, y + h / 2)


def mm(v):
    return round(v * UNIT_MM / 100, 2)


def key_mm(index, key):
    w, h, x, y, rot, rx, ry = key
    return {"index": index, "x": mm(x), "y": mm(y), "w": mm(w), "h": mm(h),
            "rot": rot / 100, "rx": mm(rx), "ry": mm(ry)}


def build_keyboard(app, kb, spec):
    layouts, chosen = shield_layouts(app, kb)
    if not layouts:
        raise SystemExit(f"{kb}: no zmk,physical-layout found; set it to None")
    label = spec["layout"] or (chosen if chosen in layouts else
                               max(layouts, key=lambda k: len(layouts[k]["keys"])))
    lay = layouts[label]
    keys = lay["keys"]
    xs = [k[2] for k in keys] + [k[2] + k[0] for k in keys]
    axis = (min(xs) + max(xs)) / 2
    left = [i for i, k in enumerate(keys) if centre(k)[0] < axis]
    right = [i for i, k in enumerate(keys) if centre(k)[0] >= axis]
    if len(left) != len(right):
        raise SystemExit(f"{kb}: halves differ ({len(left)} vs {len(right)} keys)")

    cx, top = spec["controller"]
    cw, ch = CONTROLLER_MM
    halves = []
    for n, idx in enumerate((left, right)):
        x = cx if n == 0 else 2 * axis - cx
        ctrl = {"x": round(mm(x) - cw / 2, 2), "y": mm(top), "w": cw, "h": ch,
                "approximate": True}
        halves.append({
            "keys": [key_mm(i, keys[i]) for i in idx],
            "controller": ctrl,
            "display": {"cx": round(ctrl["x"] + cw / 2, 2),
                        "cy": round(ctrl["y"] + ch / 2, 2),
                        "approximate": True},
        })
    others = sorted(k for k in layouts if k != label)
    return {
        "provenance": "zmk",
        "layout": label,
        "layoutName": lay["name"],
        "source": lay["source"],
        "otherLayouts": others,
        "note": spec["note"],
        "halves": halves,
    }


def main(argv):
    if len(argv) < 2:
        raise SystemExit(__doc__)
    zmk = Path(argv[1])
    app = zmk / "app" if (zmk / "app").is_dir() else zmk
    out = Path(argv[2]) if len(argv) > 2 else ROOT / "web" / "layouts.json"
    hardware = json.loads((ROOT / "web" / "hardware.json").read_text())
    keyboards, missing = {}, []
    for kb in (k["id"] for k in hardware["keyboards"]):
        spec = KEYBOARDS.get(kb)
        if spec is None:
            missing.append(kb)
            continue
        keyboards[kb] = build_keyboard(app, kb, spec)
    data = {
        "about": "Generated by scripts/build-layouts.py from ZMK physical "
                 "layouts. Millimetres, y down, rotation in degrees clockwise "
                 "around (rx, ry). Controller and display positions are "
                 "hand-authored and approximate.",
        "zmk": hardware.get("zmk"),
        "unitMm": UNIT_MM,
        "displays": DISPLAYS,
        "missing": missing,
        "keyboards": keyboards,
    }
    out.write_text(json.dumps(data, indent=1) + "\n")
    for kb, v in keyboards.items():
        print(f"{kb}: {v['layout']} ({len(v['halves'][0]['keys'])}+{len(v['halves'][1]['keys'])} keys)")
    print("missing:", ", ".join(missing) or "none")


if __name__ == "__main__":
    main(sys.argv)
