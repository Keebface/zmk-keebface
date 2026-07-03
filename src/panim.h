/*
 * zmk-peripheral-animations — runtime-rendered animation framework.
 *
 * Effects render in PORTRAIT coordinates (x: 0..PANIM_W, y: 0..PANIM_H,
 * y down), the way you look at a vertically mounted keyboard display.
 * The framework maps them onto the landscape screen (rotated 90 CW).
 *
 * Exactly one effect is compiled per build (Kconfig choice). An effect
 * implements panim_effect_init() and panim_effect_render(). Frame-based
 * sources can be added later as an alternative "effect" that plays
 * precomputed bitmaps; the render-method switch happens at build time.
 *
 * SPDX-License-Identifier: MIT
 */
#pragma once

#include <lvgl.h>
#include <stdint.h>

#define PANIM_W CONFIG_ZMK_PANIM_WIDTH
#define PANIM_H CONFIG_ZMK_PANIM_HEIGHT

struct panim_fb {
    lv_color_t *buf; /* landscape buffer, PANIM_H wide x PANIM_W tall */
};

/* Framework API (implemented in panim.c) */
lv_obj_t *panim_create(lv_obj_t *parent);
void panim_px(struct panim_fb *fb, int x, int y);
void panim_line(struct panim_fb *fb, int x0, int y0, int x1, int y1);
int8_t panim_sin(uint8_t angle); /* 256-step sine, amplitude 127 */
uint32_t panim_rand(void);       /* xorshift32 */

/* Effect contract (implemented by the selected effect) */
void panim_effect_init(void);
void panim_effect_render(struct panim_fb *fb, uint32_t frame);
