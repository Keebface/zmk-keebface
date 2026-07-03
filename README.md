> [!WARNING]
> This repo is a work in progress.
> The animations and positioning still need to be tested on physical devices and need to be finetuned.

---

# zmk-peripheral-animations

Procedural animations for ZMK split-keyboard peripheral displays, **computed
live on the MCU** — no stored frames. Each effect is ~1–2 KB of code instead
of 5–30 KB of bitmaps, most never repeat (no loop seam), and CPU cost is
about 1% at the default 8 fps on an nRF52840.

Effects render in portrait coordinates (the way you look at a vertically
mounted display) and are mapped to the landscape screen automatically.

## Effects

| Effect | Config | Character |
|--------|--------|-----------|
| Plasma | `ZMK_PANIM_EFFECT_PLASMA` (default) | flowing sine interference bands |
| Rule 30 | `ZMK_PANIM_EFFECT_RULE30` | cellular-automaton waterfall, never repeats |
| Sierpinski zoom | `ZMK_PANIM_EFFECT_SIERPINSKI` | infinite self-similar dive |
| Lissajous | `ZMK_PANIM_EFFECT_LISSAJOUS` | 3:2 curve weave |
| Metaballs | `ZMK_PANIM_EFFECT_METABALLS` | blobs orbiting, fusing, splitting |
| Starfield | `ZMK_PANIM_EFFECT_STARFIELD` | three parallax layers, never repeats |
| Matrix rain | `ZMK_PANIM_EFFECT_MATRIX` | glyph streams, never repeats |
| Wireframe cube | `ZMK_PANIM_EFFECT_CUBE` | true 3D spin |
| Rotozoomer | `ZMK_PANIM_EFFECT_ROTOZOOM` | rotating pulsing checkerboard |
| Rain | `ZMK_PANIM_EFFECT_RAIN` | streaks and splash rings, never repeats |

Previews (rendered at the display's native resolution): see
[docs/previews](docs/previews).

## Installation

Add the module to `config/west.yml` of your zmk-config:

```yaml
manifest:
  remotes:
    - name: zmkfirmware
      url-base: https://github.com/zmkfirmware
    - name: delneet
      url-base: https://github.com/delneet
  projects:
    - name: zmk
      remote: zmkfirmware
      revision: v0.3.0
      import: app/west.yml
    - name: zmk-peripheral-animations
      remote: delneet
      revision: main
  self:
    path: config
```

Miryoku users: add `"delneet/zmk-peripheral-animations/main"` to the
`modules:` list of your build workflow. Local builds: add the checkout to
`-DZMK_EXTRA_MODULES`.

## Usage

### With zmk-nice-oled (companion mode)

Requires a zmk-nice-oled version with the external-widget hook
(`CONFIG_NICE_OLED_EXTERNAL_WIDGET`). The animation draws on the peripheral
screen next to the battery/output widgets:

```ini
# peripheral animation module
CONFIG_ZMK_PANIM=y
CONFIG_ZMK_PANIM_EFFECT_STARFIELD=y

# hand the peripheral widget slot to this module
CONFIG_NICE_OLED_EXTERNAL_WIDGET=y
CONFIG_NICE_OLED_WIDGET_ANIMATION_PERIPHERAL=n
CONFIG_NICE_OLED_WIDGET_STATIC_IMAGE_PERIPHERAL=n

# on a 128x32 OLED, nice-oled's peripheral BT/battery widgets land at
# screen x 93..127 (its portrait canvas is rotated with
# screen_x = 159 - portrait_y), so give the animation the x 0..92 area:
CONFIG_ZMK_PANIM_X=0
CONFIG_ZMK_PANIM_HEIGHT=92
```

### Standalone (no zmk-nice-oled)

The module provides the whole status screen, showing only the animation:

```ini
CONFIG_ZMK_DISPLAY=y
CONFIG_ZMK_DISPLAY_STATUS_SCREEN_CUSTOM=y
CONFIG_ZMK_PANIM=y
CONFIG_ZMK_PANIM_STANDALONE=y
CONFIG_ZMK_PANIM_EFFECT_MATRIX=y
```

Do not combine `ZMK_PANIM_STANDALONE` with another module that provides the
custom status screen.

## Tuning

```ini
CONFIG_ZMK_PANIM_WIDTH=30      # portrait width; max 32 on a 128x32 OLED
CONFIG_ZMK_PANIM_HEIGHT=80     # portrait height (along the long axis)
CONFIG_ZMK_PANIM_X=24          # canvas position, landscape screen coords
CONFIG_ZMK_PANIM_Y=1
CONFIG_ZMK_PANIM_FRAME_MS=125  # larger = less CPU and display traffic
CONFIG_ZMK_PANIM_INVERT=n
```

RAM cost: one `WIDTH x HEIGHT` canvas buffer (2.4 KB at defaults) plus a few
hundred bytes of effect state.

## Adding effects

An effect is one C file implementing two functions:

```c
void panim_effect_init(void);
void panim_effect_render(struct panim_fb *fb, uint32_t frame);
```

Draw with `panim_px(fb, x, y)` / `panim_line(...)` in portrait coordinates;
`panim_sin()` (256-step integer sine) and `panim_rand()` (xorshift32) are
provided. Add a Kconfig choice entry and a CMake line, and send a PR.

Frame-based (precomputed bitmap) animations are a planned second source
type behind the same interface — the render method is selected at build
time, so runtime cost stays zero either way.
