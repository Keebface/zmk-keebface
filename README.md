> [!WARNING]
> This repo is a work in progress.
> The animations and positioning still need to be tested on physical devices and need to be finetuned.

---

# zmk-keebface

Procedural animations for ZMK split-keyboard peripheral displays, **computed
live on the MCU**. Choose one of 25 effects at build time. Only the selected
effect is linked into the firmware. The GIFs in this repository are previews.

Effects render in portrait coordinates (the way you look at a vertically
mounted display) and are mapped to the landscape screen automatically.

The module provides ZMK's status screen itself: the animation alone, or with
its own status widgets placed around it (layout mode). See [Usage](#usage).

## Keebface Studio

Keebface Studio is a browser editor in [`web/`](web) for layout mode. You place status widgets and one animation on the left and right
display of a split keyboard, see a live preview, and export a zmk-config folder
that builds the firmware in your own GitHub repository. The preview runs the
same C renderers as the firmware, compiled to WebAssembly.

The editor is published from the `main` branch at
<https://studio.keebface.com/>. You can also run it locally as described
below. Keebface Studio is an independent project: it is not ZMK Studio, the
keymap editor of ZMK, and it is not affiliated with ZMK.

### Ways to get firmware

**Get firmware** first shows three ways side by side, each with who it is
for, what you need, how long it takes and what happens to your keymap:

1. **Ready-made firmware** (the easiest): files built by Keebface for common
   keyboards, copied onto each half. You need only the keyboard and a USB
   cable. It replaces the keymap on the keyboard with the stock keymap or
   Miryoku.
2. **Add Keebface to my build**: for a build you already have. Keebface is
   two additions to it: the module, and the word `keebface` at the end of
   the shield list (see [Installation](#installation)). Keebface Studio
   shows the lines for **My zmk-config** and for **My Miryoku fork**. Keeps
   your keymap.
3. **Start a new build**: Keebface Studio makes a complete folder. **Build
   on GitHub** builds it in a repository of your own, **Build on my
   computer** with the folder's `build-local.sh`, without GitHub.

The **Help** button at the top right explains the header buttons, the words
they use (firmware, flash, bootloader, central half and so on) and what to do
when something goes wrong. The texts are in [`web/help.js`](web/help.js).

### Using the designer

1. Pick the display for each half with the button under it: nice!view
   (68 × 160), 128 × 32 OLED (32 × 128 in portrait) or a custom resolution.
   The same dialog sets which half is central.
2. Select the left or right display, then click or drag a library tile onto
   it. Each half holds any number of widgets and at most one animation. Drag
   items to move them and drag the corners of an animation to resize it. The
   help button lists the keyboard shortcuts.
3. Open Simulation to set sample values (typing speed, layer, battery,
   Bluetooth profile and connection, modifiers). They drive the browser
   preview only.
4. Save design downloads the design as JSON. Open loads it again.
5. Get firmware opens a chooser with the ways to get firmware (see above).
   The build routes open the export, which has three modes. **New repository** shows the generated
   files: choose keyboard, controller and keymap, then download
   `zmk-config.zip`. **Add to my zmk-config** is for a zmk-config you already
   build from, with your own keymap: it lists what to add, each with a Copy
   button (see below). **Add to my Miryoku fork** does the same for a fork of
   `manna-harbour/miryoku_zmk` that builds with Miryoku's own workflow (see
   below).
6. Upload the contents of the zip, including the hidden `.github` folder, to a
   new GitHub repository. GitHub Actions builds one `.uf2` file per half. The
   README inside the zip lists the remaining steps. Or build on your own
   computer with `sh build-local.sh` (see below).

The zip contains `build.yaml`, `config/west.yml`, a shared `.conf` file, one
`.conf` file per half, a `.keymap` file (except for the stock keymap), the
build workflow, `build-local.sh`, a `.gitignore` for the local build's
folders and `design.json`. Every shield list in `build.yaml` ends with
`keebface`, the module's own shield, which turns on everything the module
needs. The `.conf` file of each half holds the design; with live mode it is
the design the keyboard shows until you store one from the editor. The
shared `.conf` file holds only what differs from the shield:
`CONFIG_ZMK_POINTING=y` for Miryoku, `CONFIG_ZMK_KEEBFACE_LIVE=n` with live
mode off, and the ZMK Studio settings.

**Change keys with ZMK Studio**, off by default, builds the central half
with [ZMK Studio](https://zmk.dev/docs/features/studio): the export adds
`snippet: studio-rpc-usb-uart` to the central half's entry in `build.yaml`
and `CONFIG_ZMK_STUDIO=y` to the shared `.conf` file. The stock keymap and
the generated Miryoku keymap have no `&studio_unlock` key, so for them the
export also sets `CONFIG_ZMK_STUDIO_LOCKING=n`: anyone who can reach the
keyboard over USB, or over Bluetooth once paired, can then change its keys.
A keymap of your own keeps ZMK's lock; the README in the zip says what to
add. With live mode on as well, the central half has two USB serial ports
with the same name, one for ZMK Studio and one for live mode. Picking the
wrong one in the browser does no harm: connect again and pick the other
one. ZMK Studio costs about 25 KB of flash and 14 KB of RAM on the central
half (Corne, nice!view, nice!nano v2, with live mode). It builds, but has
not run on a keyboard next to live mode yet.

**Build on your computer.** `build-local.sh` in the zip builds the firmware
without GitHub (on Windows: in WSL). It picks one of two ways by itself:
with a ZMK build environment already on the computer (`west`, `cmake` and
`ninja` on `PATH`; `dtc` is optional, ZMK's own build container has none,
and a missing Zephyr toolchain is left to `west build` to report) it builds
directly; otherwise, with `docker` or
`podman` present, it runs the same build in ZMK's build container (the image
the Pages workflow pins). With neither it says what is missing and links
[ZMK's native setup](https://zmk.dev/docs/development/local-toolchain/setup/native)
and Docker. `--native` and `--docker` choose explicitly. Both ways run one
`build` function: it creates a west workspace in `build-cache/` inside the
unzipped folder, builds every entry of the folder's `build.yaml` and writes
`firmware/<shield>.uf2` per half, for example `firmware/corne_left.uf2`.

Measured on an Apple M3 (Docker Desktop, 6 CPUs) for a Corne with nice!view,
live mode and ZMK Studio. The container is a 0.7 GB download (3 GB on disk).
The first run downloaded about 350 MB of ZMK and Zephyr into a 3.1 GB
`build-cache/` and took 9 minutes through Docker, with the container already
present. A run with nothing changed took 3 to 4 seconds; after a change to
both `.conf` files, 78 seconds to 7 minutes over four runs, nearly all of it
compiler cache hits: the build reads its files through Docker Desktop's
shared folder on macOS. The native way was run for real inside the build
container, a Linux environment with `west` (the script found it by
itself): 9 minutes for the first run, 3 seconds for an unchanged one, same
firmware sizes. It has not run on macOS, which had no `west`, `ninja` or
`dtc`, and Podman has not been tried. Delete `build-cache/`
to free the space.

**Add to my zmk-config** shows, with a note on where each goes:

- the remote and the projects for `config/west.yml`: this module, and ZMK at
  the build-tested commit. ZMK must be at `main` (see below), and the build
  workflow must use `build-user-config.yml` at the same revision;
- `build.yaml` with the word `keebface` at the end of the shield list of
  each half; with ZMK Studio on, the central half's entry has the snippet;
- lines for the shared `.conf` file only when there are any: ZMK Studio
  (which keeps its lock, as the keymap is yours), or
  `CONFIG_ZMK_KEEBFACE_LIVE=n` with live mode off;
- with live mode off, the `.conf` lines of each half, which are then the
  design. With live mode on the design is not part of the build: **Connect
  keyboard** and **Save to keyboard** store it on the keyboard.

File names use the ZMK shield, not the keyboard: Corne 5 and Corne 6 both use
`config/corne.conf`, `config/corne_left.conf` and so on. The pieces leave your
keymap alone. Copy uses the browser's Clipboard API; where it is not
available (a page not served over HTTPS or from localhost), the text is
selected so that you can copy it by hand.

**Add to my Miryoku fork** lists, each with a note and a Copy button:

- `.github/workflows/build-keebface.yml`, a new workflow that calls the
  fork's `.github/workflows/main.yml` once per half, with the board, the
  shields ending in `keebface`, this module in Miryoku's `owner/repo/ref`
  form and ZMK `main`. It runs from the Actions tab (`workflow_dispatch`)
  with a read-only token. In a workflow of your own the same two things do
  it: the module in `modules`, and `keebface` at the end of each shield
  list;
- the one required change in Miryoku's `main.yml`: board ids on ZMK main
  contain `/` (`nice_nano//zmk`), which artifact names do not allow, so
  ``run_name=`echo $run_name | tr ' ' '-'` `` becomes
  ``run_name=`echo $run_name | tr ' /' '--'` ``;
- with live mode on: `CONFIG_ZMK_POINTING=y` for `config/<shield>.conf`, for
  Miryoku's mouse layer. The design is not part of the build;
- with live mode off: the `kconfig` block of each half, which holds the
  design, to replace after a design change.

Miryoku's workflow clones modules with `git clone -b`, which takes a branch
or tag but not a commit, so this route builds the module at the head of
`main`, not at the commit the published Studio pins. It has no input for a
snippet either, so ZMK Studio is not available through this route. The
route is generated from a working fork, but the generated workflow itself
has not been run.

The designer does not build firmware itself. A one-click build from the web
page is a possible later addition.

### Flashing ready-made firmware

**Get firmware** walks you through putting firmware on the keyboard without
a GitHub account or a build:

1. It checks the keyboard, controller, displays and keymap of the design
   against the ready-made firmware files that the published Studio serves from
   `firmware/index.json`. Each file is downloaded and checked against the size
   and SHA-256 in that list before it is offered.
2. For each half, right first: double-tap the reset button so that the half
   shows up as a USB drive (NICENANO on a nice!nano), then drag the
   downloaded `.uf2` file onto it. In Chrome and Edge on a computer, **Copy to
   the drive** writes the file straight onto the drive instead, after checking
   that the picked folder is a UF2 bootloader drive. This path is marked
   experimental: it has not been tried on a keyboard yet.
3. With the left half plugged in, **Connect keyboard** sends the design to it
   over USB (Web Serial), and **Save to keyboard** stores it. The left half
   passes the right half's design on, so the right half needs no cable.

When the design does not fit a ready-made file (a custom display size,
different displays per half, the right half as central, a keymap of your own,
changed Miryoku options, or hardware without ready-made firmware), the wizard
says why and leads to the export instead. A settings reset file for halves
that do not pair is in the last step.

The ready-made files exist only on the published site: a Studio served from a
local checkout has no `firmware/` folder and offers the export only. The
wizard's keyboard and drive actions are off when the Studio is shown inside
another site's frame.

### Supported hardware

The export dialog offers these keyboards and controllers
([web/hardware.json](web/hardware.json)). Only Corne with nice!nano v2 has
been build-tested. The other entries generate a configuration that has not
been built yet, and the dialog marks them as untested.

| Type | Entries |
|------|---------|
| Keyboards | Corne 5 and Corne 6 (build-tested), Lily58 (build-tested), Sofle, Jorne |
| Controllers | nice!nano v2 (build-tested), nice!nano v1, nRFMicro 1.3 / 1.4, Puchi-BLE v1 |
| Displays | nice!view, 128 × 32 OLED |

The generated `west.yml` pins ZMK `main` at a build-tested commit (Zephyr 4.1,
LVGL 9). The module does not build on ZMK v0.3 or older. For a custom display resolution, add
the display shield to `build.yaml` yourself.

### Live mode (experimental)

With `CONFIG_ZMK_KEEBFACE_LIVE=y` on both halves, the designer's **Connect
keyboard** button shows the design on the keyboard while you edit, over USB
(Web Serial: Chrome or Edge on a computer). Plug in the central half only:
it keeps the peripheral half's design and passes it on over the split link,
so the peripheral half never needs a cable. **Save to keyboard** stores both
designs in flash; without it the keyboard returns to its stored or built-in
designs after a restart. The layout set through Kconfig stays the built-in
design of each half. Live mode compiles every effect. Measured on a Corne
with nice!view and nice!nano v2, it costs 29 KB of flash and 22 KB of RAM
on the central half and 23 KB of flash and 12 KB of RAM on the peripheral
half.

The central half is the source of truth for the peripheral's design,
because nothing comes back over the split link to confirm a message. It
sends the design again after every change and every time the peripheral
connects, repeating each transfer so a lost message is filled in; the
peripheral takes a design only when it arrived whole with a matching
checksum. The peripheral stores a design that the central stored, so it
shows it from power-on, and writes its flash only when that design changed.
A peripheral with firmware from before the relay ignores the messages. The
editor gets the peripheral's design from the central's copy and cannot see
what the peripheral really shows; a design made for another screen size is
ignored by the peripheral. The relay talks to the first peripheral (ZMK's
source 0) and is meant for a keyboard of two halves.

The `keebface` shield (see [Installation](#installation)) turns live mode
on for both halves and gives the central half its USB serial port. The
peripheral half has no USB device, so the port does nothing there. Without
the shield, set `CONFIG_ZMK_KEEBFACE_LIVE=y` on both halves and add the port
to the devicetree of the central half (or of a keyboard that is not split),
for example in `config/<shield>_left.overlay`:

```dts
/ { chosen { keebface,live-uart = &keebface_live_uart; }; };
&zephyr_udc0 {
    keebface_live_uart: kbf_live_uart {
        compatible = "zephyr,cdc-acm-uart";
    };
};
```

The export dialog has the option **Live editing over USB (experimental)**.
With it off, the export writes `CONFIG_ZMK_KEEBFACE_LIVE=n` to the shared
`.conf` file; the firmware then has no USB serial port, and is about 30 KB
of flash and 22 KB of RAM smaller on the central half. The USB link
of the central half has run on a keyboard; the relay to the peripheral half
builds but has not run on a keyboard yet.

### Prebuilt firmware

The Pages workflow also builds ready-made firmware and publishes it next to
the editor under `firmware/`. Each variant is exactly what the export dialog
produces for the editor's default design with live mode on, so after one
flash you change the design from the editor over USB without another build.

| Keyboards | Controller | Display (both halves) | Keymap |
|-----------|------------|-----------------------|--------|
| Corne 5, Corne 6, Lily58 | nice!nano v2 | nice!view or 128 × 32 OLED | Stock keymap or Miryoku (upstream defaults) |

Every variant has a `.uf2` file per half; the left half is central. The
variants are built without ZMK Studio: the stock keymaps have no
`&studio_unlock` key, so it could only run with its lock off. ZMK's
`settings_reset` firmware is built once per controller, to clear the pairing
when the halves do not find each other after a flash. For a custom keymap,
Miryoku options or a fork, other hardware, or live mode or ZMK Studio off,
use the export route above.

The variants are listed in
[`scripts/firmware-variants.json`](scripts/firmware-variants.json). Each line
is a group whose keyboards, controllers, displays and keymaps are combined;
the ids are those of [`web/hardware.json`](web/hardware.json). The builds
compile the module at the commit being built, not `main`.

To build them on your own machine with Docker, in the same container and
with the same script as CI:

```sh
python3 scripts/build-web.py                  # once: the widget list comes from this build
scripts/build-firmware-docker.sh              # every variant
scripts/build-firmware-docker.sh corne-nice_nano_v2-oled-miryoku   # or only some
```

The `.uf2` files land in `tmp/firmware/`. The first run downloads ZMK and
Zephyr into `tmp/zmk-workspace/` (several GB); later runs reuse it, the
compiler cache in `tmp/ccache/` and one build folder per file.
`ZMK_WORKSPACE`, `CCACHE_DIR` and `FIRMWARE_OUT` move these folders.

`firmware/index.json` describes the files; paths are relative to it. `zmk`,
`zephyr` and `module` are the commits the files were built from (ZMK takes
Zephyr from a branch, so the build records the commit it used), and
`sha256` is the hex SHA-256 of each file. `studio` says whether the variant
has ZMK Studio; a list without it, from before ZMK Studio, reads as without:

```json
{
  "version": 1,
  "zmk": "<ZMK commit>",
  "zephyr": "<Zephyr commit>",
  "module": "<commit of this repository>",
  "variants": [
    {
      "id": "corne-nice_nano_v2-nice_view-miryoku",
      "keyboard": "corne", "controller": "nice_nano_v2", "display": "nice!view", "keymap": "miryoku",
      "studio": true,
      "halves": {
        "left": {"path": "corne-nice_nano_v2-nice_view-miryoku-left.uf2", "size": 769536, "sha256": "<hex>"},
        "right": {"path": "corne-nice_nano_v2-nice_view-miryoku-right.uf2", "size": 606720, "sha256": "<hex>"}
      }
    }
  ],
  "settingsReset": {"nice_nano_v2": {"path": "settings_reset-nice_nano_v2.uf2", "size": 105472, "sha256": "<hex>"}}
}
```

The published editor's `hardware.json` pins this module to the commit the
site was built from, so an exported `west.yml` builds exactly the module the
editor previews. The repository file keeps `main`.

### Keymaps

- **Stock keymap**: the keymap that ships with the keyboard in ZMK.
- **Miryoku**: includes [Miryoku](https://github.com/manna-harbour/miryoku)
  from upstream `manna-harbour/miryoku_zmk` at a pinned revision. Selects set
  the base, extra and tap layer alphas, navigation, clipboard keys and layer
  thumbs. Each select defaults to the Miryoku default. A fork can be given
  as repository and revision instead of upstream. A fork can set these
  options itself in its `custom_config.h`, which the generated keymap
  includes before the options of the selects. The dialog and the generated
  README then warn that a select away from its default may have no effect.
- **From a GitHub repository**: a `.keymap` file in another repository, by
  owner/name, revision and path. West checks it out at build time.
- **My own keymap: paste or upload**: paste the text of your `.keymap` file,
  pick the file, or drop it on the text field. The export writes it unchanged
  as `config/<shield>.keymap`. The text is saved in the browser, and in a
  saved or exported `design.json` only while this keymap option is chosen, so
  that a keymap you are not using does not travel with a shared design. It can
  be up to 64 KiB; binary files are refused. The
  dialog warns, without blocking the download, when the text has no
  `compatible = "zmk,keymap"` node, or when it includes files other than
  ZMK's own headers (`<behaviors.dtsi>`, `<dt-bindings/...>`,
  `<input/processors.dtsi>`): those must be added to the folder, or their
  module to `west.yml`, by hand. With nothing pasted, the export has no
  `.keymap` file and the README asks you to add one. Opening a design that
  contains a keymap asks whether to keep it, as for keymap repositories.

### Widgets on the peripheral

The peripheral half only knows its own battery and Bluetooth state. Widgets
that need data from the central half (layer, Bluetooth profile, typing speed,
WPM graph, modifiers, pixel pup, drum cat) show dashes on the peripheral. The
editor marks them, and the exported `.conf` file contains a comment for each.

### Running locally

The WebAssembly renderers are build output (`web/wasm/` is not committed).
Build them with [Zig](https://ziglang.org) 0.14.1, then serve `web/` over
HTTP. Opening `index.html` as a file does not work because browsers do not
load modules and WebAssembly from `file://` URLs.

```sh
python3 scripts/build-web.py          # set ZIG=/path/to/zig if zig is not on PATH
python3 -m http.server --directory web
# open http://localhost:8000/
```

The editor logic has dependency-free tests for Node.js:

```sh
node --test web/test/
```

The workflow in [`.github/workflows/pages.yml`](.github/workflows/pages.yml)
runs the tests, builds the WebAssembly and the prebuilt firmware, and deploys
both to GitHub Pages on every push to `main` that changes the editor, the
module or the scripts. Pull requests run the same tests and firmware builds
without deploying.

### Credits

Widget concepts and performance guidance come from Marcos Chow Castro's
[zmk-nice-oled](https://github.com/mctechnology17/zmk-nice-oled). The sprites
and renderers in this repository are original.

## Effects

Set `CONFIG_ZMK_KEEBFACE=y` and enable one effect, for example
`CONFIG_ZMK_KEEBFACE_EFFECT_TREFOIL=y`. To change effects, replace that setting
and rebuild the peripheral. There is no runtime selector.

| Effect | Config | Character |
|--------|--------|-----------|
| Plasma | `ZMK_KEEBFACE_EFFECT_PLASMA` (default) | flowing sine interference bands |
| Lissajous | `ZMK_KEEBFACE_EFFECT_LISSAJOUS` | 3:2 curve weave |
| Metaballs | `ZMK_KEEBFACE_EFFECT_METABALLS` | blobs orbiting, fusing, splitting |
| Starfield | `ZMK_KEEBFACE_EFFECT_STARFIELD` | three parallax layers, never repeats |
| Matrix rain | `ZMK_KEEBFACE_EFFECT_MATRIX` | glyph streams, never repeats |
| Wireframe cube | `ZMK_KEEBFACE_EFFECT_CUBE` | true 3D spin |
| Rotozoomer | `ZMK_KEEBFACE_EFFECT_ROTOZOOM` | rotating pulsing checkerboard |
| [Double helix](docs/previews/helix.gif) | `ZMK_KEEBFACE_EFFECT_HELIX` | rotating strands with connecting rungs |
| [Pendulum](docs/previews/pendulum.gif) | `ZMK_KEEBFACE_EFFECT_PENDULUM` | phase-shifted pendulum wave |
| [Chladni](docs/previews/chladni.gif) | `ZMK_KEEBFACE_EFFECT_CHLADNI` | standing-wave nodal patterns |
| [Wavefronts](docs/previews/wavefronts.gif) | `ZMK_KEEBFACE_EFFECT_WAVEFRONTS` | expanding rings from two moving sources |
| [Trefoil](docs/previews/trefoil.gif) | `ZMK_KEEBFACE_EFFECT_TREFOIL` | spinning knot with hidden crossings |
| [Saturn](docs/previews/saturn.gif) | `ZMK_KEEBFACE_EFFECT_SATURN` | tilted globe with rings and an orbiting moon |
| [Tunnel](docs/previews/tunnel.gif) | `ZMK_KEEBFACE_EFFECT_TUNNEL` | twisting octagonal gates |
| [Ridgeline](docs/previews/ridgeline.gif) | `ZMK_KEEBFACE_EFFECT_RIDGELINE` | scrolling terrain and perspective grid |
| [Gyroscope](docs/previews/gyroscope.gif) | `ZMK_KEEBFACE_EFFECT_GYROSCOPE` | independently rotating gimbal rings |
| [Koch snow](docs/previews/koch.gif) | `ZMK_KEEBFACE_EFFECT_KOCH` | drifting snowflake fractals |
| [Hilbert](docs/previews/hilbert.gif) | `ZMK_KEEBFACE_EFFECT_HILBERT` | tracers following a space-filling curve |
| [Vortex](docs/previews/vortex.gif) | `ZMK_KEEBFACE_EFFECT_VORTEX` | rotating logarithmic spiral |
| [Moiré](docs/previews/moire.gif) | `ZMK_KEEBFACE_EFFECT_MOIRE` | interference between two circular gratings |
| [Voronoi](docs/previews/voronoi.gif) | `ZMK_KEEBFACE_EFFECT_VORONOI` | moving cells and seed points |
| [Truchet](docs/previews/truchet.gif) | `ZMK_KEEBFACE_EFFECT_TRUCHET` | scrolling quarter-circle tiles |
| [Kaleidoscope](docs/previews/kaleidoscope.gif) | `ZMK_KEEBFACE_EFFECT_KALEIDOSCOPE` | eightfold mirrored waves |
| [Moon phase](docs/previews/moon.gif) | `ZMK_KEEBFACE_EFFECT_MOON` | lunar phases above rippling water |
| [Shoal](docs/previews/shoal.gif) | `ZMK_KEEBFACE_EFFECT_SHOAL` | swimming fish and rising bubbles |

The [previews](docs/previews) show the default 30 × 80 animation area enlarged
4×. The 18 effects from Double helix through Shoal loop every 80 frames
(10 seconds at the default 8 fps).

### Still image

`CONFIG_ZMK_KEEBFACE_EFFECT_IMAGE=y` takes the place of an effect and shows a
fixed 1-bit bitmap from `CONFIG_ZMK_KEEBFACE_IMAGE_DATA`. The image is
`CONFIG_ZMK_KEEBFACE_WIDTH` × `CONFIG_ZMK_KEEBFACE_HEIGHT` pixels. The data format
is:

- one bit per pixel, row by row from the top left in portrait orientation;
- the most significant bit of each byte first;
- rows are not padded to a byte boundary, only the final byte is padded with
  zero bits;
- written as lowercase hex, two characters per byte.

A set bit is a lit pixel. Missing or invalid characters count as unlit. A
68 × 160 image needs 2720 characters. An 8 × 8 hollow square:

```ini
CONFIG_ZMK_KEEBFACE_EFFECT_IMAGE=y
CONFIG_ZMK_KEEBFACE_WIDTH=8
CONFIG_ZMK_KEEBFACE_HEIGHT=8
CONFIG_ZMK_KEEBFACE_IMAGE_DATA="ff818181818181ff"
```

Keebface Studio writes these settings for an image placed in the
animation slot of a half.

## Installation

Add the module to `config/west.yml` of your zmk-config:

```yaml
manifest:
  remotes:
    - name: zmkfirmware
      url-base: https://github.com/zmkfirmware
    - name: keebface
      url-base: https://github.com/keebface
  projects:
    - name: zmk
      remote: zmkfirmware
      revision: 603bc3c75759ae59ead26d7e772f91157833a2e8
      import: app/west.yml
    - name: zmk-keebface
      remote: keebface
      revision: main
  self:
    path: config
```

Miryoku users: add `"keebface/zmk-keebface/main"` to the
`modules:` list of your build workflow. Local builds: add the checkout to
`-DZMK_EXTRA_MODULES`.

Then add the word `keebface` at the end of the shield list of each half,
after the display shields, in `build.yaml` (or wherever your build names
its shields):

```yaml
include:
  - board: nice_nano//zmk
    shield: corne_left nice_view_adapter nice_view keebface
  - board: nice_nano//zmk
    shield: corne_right nice_view_adapter nice_view keebface
```

`keebface` is a shield of this module, in
[`boards/shields/keebface`](boards/shields/keebface). It describes no
hardware: it turns on the display, the custom status screen on a thread of
its own, layout mode and live mode with its USB serial port, and it turns
off ZMK's display blanking and the nice!view's own status screen. Nothing
else is needed: after flashing, the design comes from Keebface Studio over
USB. A setting in your own `config/<shield>.conf` is read later and wins,
for example `CONFIG_ZMK_KEEBFACE_LIVE=n`. Without `keebface` in the shield
list the module does nothing: the firmware is the same as without it.

Only one module can draw the status screen. Built together with Keebface
on ZMK 603bc3c (compile checks, not run on a keyboard):

| With | Result |
|------|--------|
| `nice_view_gem` (nice-view-gem) | Does not link: both define the status screen. Use `nice_view` with `keebface`, or leave `keebface` out. |
| `dongle_display` (zmk-dongle-display) | Does not link, for the same reason. Use one of the two. |
| `nice_oled` (zmk-nice-oled) | Builds with `CONFIG_NICE_OLED_WIDGET_STATUS=n`; Keebface then draws the screen. |
| zmk-rgbled-widget, zmk-helpers, RGB underglow, pointing, ZMK Studio, the `zmk-usb-logging` snippet | Build. Studio and USB logging each add a second USB serial port. |

`keebface` works anywhere in the shield list with ZMK's own display
shields; last is the safe place, because a later shield's settings win.

The sections below set the same things by hand, without the shield.

## Usage

### Animation only

The module provides the whole status screen, showing only the animation:

```ini
CONFIG_ZMK_DISPLAY=y
CONFIG_ZMK_DISPLAY_STATUS_SCREEN_CUSTOM=y
# Draw on a thread of its own, below ZMK's Bluetooth and split threads (5), so a
# heavy frame never delays a keystroke
CONFIG_ZMK_DISPLAY_WORK_QUEUE_DEDICATED=y
CONFIG_ZMK_DISPLAY_DEDICATED_THREAD_PRIORITY=7
CONFIG_ZMK_KEEBFACE=y
CONFIG_ZMK_KEEBFACE_EFFECT_MATRIX=y
```

Do not combine the module with another one that provides the custom status
screen.

### Layout mode (status widgets)

`CONFIG_ZMK_KEEBFACE_LAYOUT=y` composes status widgets
and the animation on the full display. Coordinates are in portrait
orientation, starting at the top left. Keebface Studio generates these
settings; you can also write them by hand:

```ini
CONFIG_ZMK_KEEBFACE_LAYOUT=y
CONFIG_ZMK_KEEBFACE_LEFT=1         # animation position
CONFIG_ZMK_KEEBFACE_TOP=36
CONFIG_ZMK_KEEBFACE_WIDTH=30       # animation size
CONFIG_ZMK_KEEBFACE_HEIGHT=92
CONFIG_ZMK_KEEBFACE_BATTERY_X=1    # widget position; X=-1 (default) omits it
CONFIG_ZMK_KEEBFACE_BATTERY_Y=18
# CONFIG_ZMK_KEEBFACE_HIDE_EFFECT=y  # show widgets only
# CONFIG_ZMK_KEEBFACE_INVERT_SCREEN=y  # swap black and white on the whole display
```

`CONFIG_ZMK_KEEBFACE_INVERT_SCREEN=y` inverts the background, the widgets and the
animation of that half, for example for dark graphics on a light nice!view.
`CONFIG_ZMK_KEEBFACE_INVERT` inverts only the animation rectangle. In the designer
the first is in the display dialog (the button under each display).

Each widget has an `_X` and `_Y` option: `BATTERY`, `LINK` (Bluetooth),
`LAYER`, `PROFILE` (Bluetooth profile), `WPM` (typing speed), `GRAPH` (WPM
graph), `MODS` (modifiers), `PUP` (pixel pup) and `CAT` (drum cat). See
[Kconfig.layout](Kconfig.layout) and the examples in
[examples/designer](examples/designer).

Sizes are width × height in portrait pixels. A widget marked "central" needs
data from the central half (see
[Widgets on the peripheral](#widgets-on-the-peripheral)).

| Widget | Option prefix | Size | Needs central | Styles |
|--------|---------------|------|---------------|--------|
| Battery | `ZMK_KEEBFACE_BATTERY` | 30 × 10 | no | `PERCENT` (default): icon with percentage, 30 × 10. `ICON`: icon only, 16 × 10 |
| Bluetooth | `ZMK_KEEBFACE_LINK` | 12 × 14 | no | none |
| Layer | `ZMK_KEEBFACE_LAYER` | 30 × 12 | central | `NUMBER` (default): layer number, 30 × 12. `DOTS`: one dot per layer, up to 10, 29 × 11. `NAME`: layer name from the keymap, 30 × 12 |
| BT profile | `ZMK_KEEBFACE_PROFILE` | 14 × 12 | central | `NUMBER` (default): P and the profile number, 14 × 12. `DOTS`: one bar per profile, 27 × 7 |
| Typing speed | `ZMK_KEEBFACE_WPM` | 32 × 10 | central | none |
| WPM graph | `ZMK_KEEBFACE_GRAPH` | 32 × 16 | central | none |
| Modifiers | `ZMK_KEEBFACE_MODS` | 31 × 9 | central | none |
| Pixel pup | `ZMK_KEEBFACE_PUP` | 30 × 24 | central | none |
| Drum cat | `ZMK_KEEBFACE_CAT` | 30 × 24 | central | none |

Select a style with `CONFIG_ZMK_KEEBFACE_<WIDGET>_STYLE_<ID>=y`, for example
`CONFIG_ZMK_KEEBFACE_LAYER_STYLE_DOTS=y`. Without a style setting the widget uses
its default style.

The `NAME` style of the layer widget shows the `display-name` of the active
layer from the keymap in an uppercase pixel font: up to four characters in
the wide font, otherwise up to seven in a narrow font. A layer without a name
shows its layer number.

## Tuning

```ini
CONFIG_ZMK_KEEBFACE_WIDTH=30      # portrait width; max 32 on a 128x32 OLED
CONFIG_ZMK_KEEBFACE_HEIGHT=80     # portrait height (along the long axis)
CONFIG_ZMK_KEEBFACE_X=24          # canvas position, landscape screen coords
CONFIG_ZMK_KEEBFACE_Y=1
CONFIG_ZMK_KEEBFACE_FRAME_MS=125  # larger = less CPU and display traffic
CONFIG_ZMK_KEEBFACE_INVERT=n
CONFIG_ZMK_KEEBFACE_DISPLAY_SLEEP_TIMEOUT=300000  # ms without a key press; 0 never sleeps
```

The animation keeps running until the display sleeps: after five minutes
without a key press on that half the screen is cleared and the animation and
widgets stop, to save battery. An SSD1306 OLED is switched off; a nice!view
shows an empty screen. The next key press wakes it, and so does a design
pushed in live mode, so the keyboard stays awake while you edit in Keebface
Studio without typing. ZMK switches an OLED off after 30 seconds by itself;
set `CONFIG_ZMK_DISPLAY_BLANK_ON_IDLE=n`, as the Studio's export does, to let
this timeout decide. The display is only redrawn when the picture changed.

The canvas uses one `lv_color_t` per pixel. With 1-byte colors this takes
2,400 bytes at the defaults, 2,760 bytes at 30 × 92 and 8,160 bytes at
68 × 120. Effect state varies. For example, Trefoil stores 768 bytes of
projected points. CPU cost varies with the effect and canvas size.

## Adding effects

An effect is one C file implementing two functions:

```c
void keebface_effect_init(void);
void keebface_effect_render(struct keebface_fb *fb, uint32_t frame);
```

Draw with `keebface_px(fb, x, y)` and `keebface_line(...)` in portrait coordinates.
Use `keebface_clear_px(fb, x, y)` to erase a pixel. All three respect inversion
and rotation. Shared geometry helpers are in [drawing.h](src/effects/drawing.h).
`keebface_sin()` (256-step integer sine) and `keebface_rand()` (xorshift32) are
provided. Add a Kconfig choice entry and a CMake line, and send a PR.

Frame-based (precomputed bitmap) playback is planned.

## Support

Keebface is free and open source, and stays that way. If you enjoy it and
want to say thanks, you can leave a tip on Ko-fi.

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/B4E22DLEHJ)
