/*
 * zmk-keebface — runtime-rendered animation framework.
 *
 * Effects render in PORTRAIT coordinates (x: 0..KEEBFACE_W, y: 0..KEEBFACE_H,
 * y down), the way you look at a vertically mounted keyboard display.
 * The framework maps them onto the landscape screen (rotated 90 CW).
 *
 * An effect implements keebface_effect_init() and keebface_effect_render().
 * Normally exactly one effect is compiled per build (Kconfig choice) and
 * its size is fixed. In live mode (CONFIG_ZMK_KEEBFACE_LIVE) every effect is
 * compiled, under its own names, and the size is set at runtime.
 *
 * SPDX-License-Identifier: MIT
 */
#pragma once

#include <stddef.h>
#include <stdint.h>

#ifdef KEEBFACE_WEB
#define KEEBFACE_MAX 400
extern int keebface_width, keebface_height;
#define KEEBFACE_W keebface_width
#define KEEBFACE_H keebface_height
#define KEEBFACE_CAPACITY(n) KEEBFACE_MAX
struct keebface_fb;
#else
#include <lvgl.h>
#if LVGL_VERSION_MAJOR < 9
#error "zmk-keebface needs ZMK main (Zephyr 4.1, LVGL 9); ZMK v0.3 is not supported"
#endif
#define KEEBFACE_CAPACITY(n) (n)

/* One byte per pixel in LV_COLOR_FORMAT_L8, the format ZMK's own nice!view widgets draw in;
 * LVGL reduces it to the 1-bit display. */
typedef uint8_t keebface_pixel_t;
#define KEEBFACE_BLACK ((keebface_pixel_t)0x00)
#define KEEBFACE_WHITE ((keebface_pixel_t)0xFF)

#ifdef CONFIG_ZMK_KEEBFACE_LIVE
#include <zephyr/devicetree.h>
#include <zephyr/sys/util.h>
extern int keebface_width, keebface_height;
#define KEEBFACE_W keebface_width
#define KEEBFACE_H keebface_height
/* Static effect state is sized for the longest side of the display. */
#undef KEEBFACE_CAPACITY
#define KEEBFACE_CAPACITY(n)                                                                 \
    MAX(DT_PROP(DT_CHOSEN(zephyr_display), width), DT_PROP(DT_CHOSEN(zephyr_display), height))
#else
#define KEEBFACE_W CONFIG_ZMK_KEEBFACE_WIDTH
#define KEEBFACE_H CONFIG_ZMK_KEEBFACE_HEIGHT
#endif

struct keebface_fb {
    keebface_pixel_t *buf; /* landscape buffer, KEEBFACE_H wide x KEEBFACE_W tall */
};

lv_obj_t *keebface_create(lv_obj_t *parent);
#endif

void keebface_seed(uint32_t seed);
void keebface_px(struct keebface_fb *fb, int x, int y);
void keebface_clear_px(struct keebface_fb *fb, int x, int y);
void keebface_line(struct keebface_fb *fb, int x0, int y0, int x1, int y1);
int8_t keebface_sin(uint8_t angle); /* 256-step sine, amplitude 127 */
uint32_t keebface_rand(void);       /* xorshift32 */

/* Fills a portrait rectangle of a landscape buffer whose rows are `rows_h` bytes long, the way
 * keebface.c maps pixels, with one memset per row. */
void keebface_fill_area(uint8_t *buf, int rows_h, int left, int top, int w, int h, uint8_t color);
/* A cheap fingerprint of a buffer, to tell whether the picture changed. */
uint32_t keebface_hash(const uint8_t *buf, size_t len);

/* Effect contract (implemented by the selected effect) */
void keebface_effect_init(void);
void keebface_effect_render(struct keebface_fb *fb, uint32_t frame);
