/*
 * zmk-peripheral-animations — runtime-rendered animation framework.
 *
 * Effects render in PORTRAIT coordinates (x: 0..PANIM_W, y: 0..PANIM_H,
 * y down), the way you look at a vertically mounted keyboard display.
 * The framework maps them onto the landscape screen (rotated 90 CW).
 *
 * An effect implements panim_effect_init() and panim_effect_render().
 * Normally exactly one effect is compiled per build (Kconfig choice) and
 * its size is fixed. In live mode (CONFIG_ZMK_PANIM_LIVE) every effect is
 * compiled, under its own names, and the size is set at runtime.
 *
 * SPDX-License-Identifier: MIT
 */
#pragma once

#include <stddef.h>
#include <stdint.h>

#ifdef PANIM_WEB
#define PANIM_MAX 400
extern int panim_width, panim_height;
#define PANIM_W panim_width
#define PANIM_H panim_height
#define PANIM_CAPACITY(n) PANIM_MAX
struct panim_fb;
#else
#include <lvgl.h>
#if LVGL_VERSION_MAJOR < 9
#error "zmk-peripheral-animations needs ZMK main (Zephyr 4.1, LVGL 9); ZMK v0.3 is not supported"
#endif
#define PANIM_CAPACITY(n) (n)

/* One byte per pixel in LV_COLOR_FORMAT_L8, the format ZMK's own nice!view widgets draw in;
 * LVGL reduces it to the 1-bit display. */
typedef uint8_t panim_pixel_t;
#define PANIM_BLACK ((panim_pixel_t)0x00)
#define PANIM_WHITE ((panim_pixel_t)0xFF)

#ifdef CONFIG_ZMK_PANIM_LIVE
#include <zephyr/devicetree.h>
#include <zephyr/sys/util.h>
extern int panim_width, panim_height;
#define PANIM_W panim_width
#define PANIM_H panim_height
/* Static effect state is sized for the longest side of the display. */
#undef PANIM_CAPACITY
#define PANIM_CAPACITY(n)                                                                 \
    MAX(DT_PROP(DT_CHOSEN(zephyr_display), width), DT_PROP(DT_CHOSEN(zephyr_display), height))
#else
#define PANIM_W CONFIG_ZMK_PANIM_WIDTH
#define PANIM_H CONFIG_ZMK_PANIM_HEIGHT
#endif

struct panim_fb {
    panim_pixel_t *buf; /* landscape buffer, PANIM_H wide x PANIM_W tall */
};

lv_obj_t *panim_create(lv_obj_t *parent);
#endif

void panim_seed(uint32_t seed);
void panim_px(struct panim_fb *fb, int x, int y);
void panim_clear_px(struct panim_fb *fb, int x, int y);
void panim_line(struct panim_fb *fb, int x0, int y0, int x1, int y1);
int8_t panim_sin(uint8_t angle); /* 256-step sine, amplitude 127 */
uint32_t panim_rand(void);       /* xorshift32 */

/* Fills a portrait rectangle of a landscape buffer whose rows are `rows_h` bytes long, the way
 * panim.c maps pixels, with one memset per row. */
void panim_fill_area(uint8_t *buf, int rows_h, int left, int top, int w, int h, uint8_t color);
/* A cheap fingerprint of a buffer, to tell whether the picture changed. */
uint32_t panim_hash(const uint8_t *buf, size_t len);

/* Effect contract (implemented by the selected effect) */
void panim_effect_init(void);
void panim_effect_render(struct panim_fb *fb, uint32_t frame);
