"""Build the static editor with Zig 0.14.1. No JS package manager needed."""
import json
import os
from pathlib import Path
import re
import subprocess

os.chdir(Path(__file__).resolve().parents[1])
out = Path("web/wasm")
out.mkdir(exist_ok=True)
os.environ.setdefault("ZIG_GLOBAL_CACHE_DIR", str(Path("tmp/zig-cache").resolve()))
zig = os.environ.get("ZIG", "zig")


def compile_module(name, sources, exports, folder=out):
    subprocess.run([zig, "cc", "-target", "wasm32-wasi", "-mexec-model=reactor",
                    "-Oz", "-s", "-DKEEBFACE_WEB", "-Isrc", *sources,
                    *["-Wl,--export=" + sym for sym in exports],
                    "-o", folder / (name + ".wasm")], check=True)


effects = {}
# The designer draws still images itself from their bits.
for path in sorted(p for p in Path("src/effects").glob("*.c") if p.stem != "image"):
    compile_module(path.stem, ["scripts/preview.c", "src/raster.c", path], ["start", "render"])
    effects[path.stem] = path.stem.title()
for label, symbol in re.findall(r"^\| \[?([^\]|]+?)\]?(?:\(.*?\))? \| `ZMK_KEEBFACE_EFFECT_(\w+)`",
                                Path("README.md").read_text(), re.M):
    if symbol.lower() in effects:
        effects[symbol.lower()] = label
(out / "effects.json").write_text(json.dumps(effects, indent=2))

# Live mode: the firmware's effect ids, and its decoder, framing, relay and rate limits for the web
# tests.
ids = re.findall(r"^ +X\(\w+, (\w+)\)", Path("src/effects.h").read_text(), re.M)
assert sorted(ids) == sorted([*effects, "image"]), "src/effects.h must list every file in src/effects"
(out / "live.json").write_text(json.dumps({"effects": {name: i for i, name in enumerate(ids)}}, indent=2))
compile_module("live", ["scripts/live-shim.c", "src/design.c", "src/wire.c", "src/relay.c",
                          "src/limit.c"],
               ["input", "output", "frame_bytes", "wire_payload", "effect_count", "widget_count", "reencode",
                "decode", "wire_reset", "wire_feed", "wire_type", "wire_length", "wire_frame", "crc",
                "relay_out", "relay_blob", "relay_count", "relay_message", "relay_reset", "relay_feed",
                "relay_len", "relay_flags", "wire_frame_in_place", "relay_pace", "bucket_reset",
                "bucket_take"],
               Path("web/test"))
compile_module("widgets", ["src/widgets.c"], ["widget", "style", "label", "layers"])
compile_module("canvas", ["scripts/canvas-shim.c", "src/canvas.c"], ["buffer", "keebface_fill_area", "keebface_hash"],
               Path("web/test"))

header = Path("src/widgets.h").read_text()
styles = {}
for widget, index, key, label, w, h in re.findall(
        r'S\((\w+), (\d+), (\w+), "([^"]+)", (\d+), (\d+)\)', header):
    styles.setdefault(widget, []).append(dict(id=key.lower(), name=label, w=int(w), h=int(h)))
    assert int(index) == len(styles[widget]) - 1, widget + " style indexes must count from 0"


def entry(i, key, label, w, h, remote):
    item = dict(id=i, name=label, w=int(w), h=int(h), central=bool(int(remote)))
    if key in styles:
        item.update(w=styles[key][0]["w"], h=styles[key][0]["h"], styles=styles[key])
    return item


widgets = re.findall(r'X\((\w+), "([^"]+)", (\d+), (\d+), ([01]), \w+\)', header)
(out / "widgets.json").write_text(json.dumps({
    key.lower(): entry(i, key, label, w, h, remote) for i, (key, label, w, h, remote) in enumerate(widgets)
}, indent=2))
