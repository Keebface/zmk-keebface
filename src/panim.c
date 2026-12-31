/*
 * Framework: canvas + timer driving the selected effect.
 * SPDX-License-Identifier: MIT
 */
#include <zephyr/kernel.h>
#include <stdlib.h>
#include "panim.h"

#if IS_ENABLED(CONFIG_ZMK_PANIM_INVERT)
#define PANIM_BG PANIM_BLACK
#define PANIM_FG PANIM_WHITE
#else
#define PANIM_BG PANIM_WHITE
#define PANIM_FG PANIM_BLACK
#endif

#ifdef CONFIG_ZMK_PANIM_LAYOUT
#include "layout.h"
/* Invert applies to the animation rectangle only; screen and widgets keep normal polarity. */
#define SCREEN_BG PANIM_WHITE
#define SCREEN_FG PANIM_BLACK
#define WIDTH PANIM_SCREEN_W
#define HEIGHT PANIM_SCREEN_H
#define LEFT CONFIG_ZMK_PANIM_LEFT
#define TOP CONFIG_ZMK_PANIM_TOP
BUILD_ASSERT(IS_ENABLED(CONFIG_ZMK_PANIM_HIDE_EFFECT) ||
             (LEFT >= 0 && TOP >= 0 && LEFT + PANIM_W <= WIDTH && TOP + PANIM_H <= HEIGHT),
             "Animation does not fit portrait display");
#else
#define WIDTH PANIM_W
#define HEIGHT PANIM_H
#define LEFT 0
#define TOP 0
#define SCREEN_BG PANIM_BG
#endif
BUILD_ASSERT(PANIM_W >= 4 && PANIM_H >= 6 && CONFIG_ZMK_PANIM_FRAME_MS > 0);

/* The canvas rows are HEIGHT pixels long: with one byte per pixel and LVGL's default stride
 * alignment of 1 a row needs no padding. */
BUILD_ASSERT(HEIGHT % LV_DRAW_BUF_STRIDE_ALIGN == 0, "Canvas rows would need padding");
static panim_pixel_t cbuf[WIDTH * HEIGHT] __aligned(LV_DRAW_BUF_ALIGN);
static struct panim_fb fb = {.buf = cbuf};
static lv_obj_t *canvas;
static uint32_t frame_no;

static void put_pixel(struct panim_fb *f, int x, int y, panim_pixel_t color) {
    if (x < 0 || x >= PANIM_W || y < 0 || y >= PANIM_H) {
        return;
    }
#if IS_ENABLED(CONFIG_ZMK_PANIM_ROTATE_180)
    x = PANIM_W - 1 - x;
    y = PANIM_H - 1 - y;
#endif
    /* portrait (x, y) -> landscape, rotated 90 degrees clockwise */
    f->buf[(LEFT + x) * HEIGHT + (HEIGHT - 1 - TOP - y)] = color;
}

void panim_px(struct panim_fb *f, int x, int y) {
    put_pixel(f, x, y, PANIM_FG);
}

void panim_clear_px(struct panim_fb *f, int x, int y) {
    put_pixel(f, x, y, PANIM_BG);
}

/* A still image never changes: draw it once, then only the widgets, which repaint their
 * whole box every tick. */
#define STILL IS_ENABLED(CONFIG_ZMK_PANIM_EFFECT_IMAGE)

static void panim_tick(lv_timer_t *timer) {
    if (STILL && frame_no) {
#ifdef CONFIG_ZMK_PANIM_LAYOUT
        panim_layout_draw(cbuf, SCREEN_FG, SCREEN_BG, k_uptime_get_32());
        lv_obj_invalidate(canvas);
#endif
        return;
    }
    for (int i = 0; i < WIDTH * HEIGHT; i++) {
        cbuf[i] = SCREEN_BG;
    }
    if (!IS_ENABLED(CONFIG_ZMK_PANIM_HIDE_EFFECT)) {
#if defined(CONFIG_ZMK_PANIM_LAYOUT) && IS_ENABLED(CONFIG_ZMK_PANIM_INVERT)
        for (int x = 0; x < PANIM_W; x++) {
            for (int y = 0; y < PANIM_H; y++) {
                panim_clear_px(&fb, x, y);
            }
        }
#endif
        panim_effect_render(&fb, frame_no++);
    }
#ifdef CONFIG_ZMK_PANIM_LAYOUT
    panim_layout_draw(cbuf, SCREEN_FG, SCREEN_BG, k_uptime_get_32());
#endif
    lv_obj_invalidate(canvas);
}

lv_obj_t *panim_create(lv_obj_t *parent) {
    canvas = lv_canvas_create(parent);
    /* landscape: the long portrait axis lies along the screen's width */
    lv_canvas_set_buffer(canvas, cbuf, HEIGHT, WIDTH, LV_COLOR_FORMAT_L8);
#ifdef CONFIG_ZMK_PANIM_LAYOUT
    lv_obj_align(canvas, LV_ALIGN_TOP_LEFT, 0, 0);
#else
    lv_obj_align(canvas, LV_ALIGN_TOP_LEFT, CONFIG_ZMK_PANIM_X, CONFIG_ZMK_PANIM_Y);
#endif

    panim_seed(k_uptime_get_32());
    if (!IS_ENABLED(CONFIG_ZMK_PANIM_HIDE_EFFECT)) panim_effect_init();
    panim_tick(NULL);
    /* Without widgets a still image needs no further frames. */
    if (!STILL || IS_ENABLED(CONFIG_ZMK_PANIM_LAYOUT)) {
        lv_timer_create(panim_tick, CONFIG_ZMK_PANIM_FRAME_MS, NULL);
    }
    return canvas;
}

/* Companion-mode entry point called by zmk-nice-oled when
 * CONFIG_NICE_OLED_EXTERNAL_WIDGET=y. Harmless when unused. */
int nice_oled_external_widget_init(lv_obj_t *parent) {
    panim_create(parent);
    return 0;
}
