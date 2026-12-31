/*
 * Framework: canvas + timer driving the selected effect.
 * SPDX-License-Identifier: MIT
 */
#include <zephyr/kernel.h>
#include <stdlib.h>
#include "panim.h"

#ifdef CONFIG_ZMK_PANIM_LAYOUT
#include "layout.h"
#endif

#ifdef CONFIG_ZMK_PANIM_LIVE
/* Live mode: the rectangle, the effect and its options come from a design that can change
 * while running. */
#include "live.h"
static struct panim_design design;
int panim_width, panim_height;
extern const uint8_t *panim_image;
#define INVERT design.invert
#define INVERT_SCREEN design.invert_screen
#define FLIP design.flip
#define HIDE (design.effect == PANIM_EFFECT_NONE)
#define STILL (design.effect == PANIM_EFFECT_IMAGE)
#define LEFT design.x
#define TOP design.y
#define FRAME_MS (HIDE ? CONFIG_ZMK_PANIM_FRAME_MS : design.frame_ms)

#define DECLARE(id, name)                                                                 \
    void panim_fx_##name##_init(void);                                                    \
    void panim_fx_##name##_render(struct panim_fb *fb, uint32_t frame);
PANIM_EFFECTS(DECLARE)
#define ENTRY(id, name) [PANIM_EFFECT_##id] = {panim_fx_##name##_init, panim_fx_##name##_render},
static const struct {
    void (*init)(void);
    void (*render)(struct panim_fb *fb, uint32_t frame);
} effects[] = {PANIM_EFFECTS(ENTRY)};
#define effect_init() effects[design.effect].init()
#define effect_render(fb, frame) effects[design.effect].render(fb, frame)
#else
#define INVERT IS_ENABLED(CONFIG_ZMK_PANIM_INVERT)
#define INVERT_SCREEN IS_ENABLED(CONFIG_ZMK_PANIM_INVERT_SCREEN)
#define FLIP IS_ENABLED(CONFIG_ZMK_PANIM_ROTATE_180)
#define HIDE IS_ENABLED(CONFIG_ZMK_PANIM_HIDE_EFFECT)
/* A still image never changes: draw it once, then only the widgets, which repaint their
 * whole box every tick. */
#define STILL IS_ENABLED(CONFIG_ZMK_PANIM_EFFECT_IMAGE)
#define FRAME_MS CONFIG_ZMK_PANIM_FRAME_MS
#define effect_init() panim_effect_init()
#define effect_render(fb, frame) panim_effect_render(fb, frame)
#endif

/* Inverting the animation on an inverted screen gives it the normal polarity again. */
#define PANIM_BG (!INVERT != !INVERT_SCREEN ? PANIM_BLACK : PANIM_WHITE)
#define PANIM_FG (!INVERT != !INVERT_SCREEN ? PANIM_WHITE : PANIM_BLACK)

#ifdef CONFIG_ZMK_PANIM_LAYOUT
/* INVERT applies to the animation rectangle only; INVERT_SCREEN to the background, the widgets
 * and the animation. Every pixel is drawn in one of these colours, so neither needs a pass
 * over the canvas. */
#define SCREEN_BG (INVERT_SCREEN ? PANIM_BLACK : PANIM_WHITE)
#define SCREEN_FG (INVERT_SCREEN ? PANIM_WHITE : PANIM_BLACK)
#define WIDTH PANIM_SCREEN_W
#define HEIGHT PANIM_SCREEN_H
#ifndef CONFIG_ZMK_PANIM_LIVE
#define LEFT CONFIG_ZMK_PANIM_LEFT
#define TOP CONFIG_ZMK_PANIM_TOP
#endif
BUILD_ASSERT(IS_ENABLED(CONFIG_ZMK_PANIM_HIDE_EFFECT) ||
             (CONFIG_ZMK_PANIM_LEFT >= 0 && CONFIG_ZMK_PANIM_TOP >= 0 &&
              CONFIG_ZMK_PANIM_LEFT + CONFIG_ZMK_PANIM_WIDTH <= WIDTH &&
              CONFIG_ZMK_PANIM_TOP + CONFIG_ZMK_PANIM_HEIGHT <= HEIGHT),
             "Animation does not fit portrait display");
#else
#define WIDTH PANIM_W
#define HEIGHT PANIM_H
#define LEFT 0
#define TOP 0
#define SCREEN_BG PANIM_BG
#endif
BUILD_ASSERT(CONFIG_ZMK_PANIM_WIDTH >= 4 && CONFIG_ZMK_PANIM_HEIGHT >= 6 &&
             CONFIG_ZMK_PANIM_FRAME_MS > 0);

/* The canvas rows are HEIGHT pixels long: with one byte per pixel and LVGL's default stride
 * alignment of 1 a row needs no padding. */
BUILD_ASSERT(HEIGHT % LV_DRAW_BUF_STRIDE_ALIGN == 0, "Canvas rows would need padding");
static panim_pixel_t cbuf[WIDTH * HEIGHT] __aligned(LV_DRAW_BUF_ALIGN);
static struct panim_fb fb = {.buf = cbuf};
static lv_obj_t *canvas;
static lv_timer_t *timer;
static uint32_t frame_no;

static void put_pixel(struct panim_fb *f, int x, int y, panim_pixel_t color) {
    if (x < 0 || x >= PANIM_W || y < 0 || y >= PANIM_H) {
        return;
    }
    if (FLIP) {
        x = PANIM_W - 1 - x;
        y = PANIM_H - 1 - y;
    }
    /* portrait (x, y) -> landscape, rotated 90 degrees clockwise */
    f->buf[(LEFT + x) * HEIGHT + (HEIGHT - 1 - TOP - y)] = color;
}

void panim_px(struct panim_fb *f, int x, int y) {
    put_pixel(f, x, y, PANIM_FG);
}

void panim_clear_px(struct panim_fb *f, int x, int y) {
    put_pixel(f, x, y, PANIM_BG);
}

#ifdef CONFIG_ZMK_PANIM_LIVE
/* The Kconfig choice enables exactly one effect. */
#define CHOSEN(id, name) +(IS_ENABLED(CONFIG_ZMK_PANIM_EFFECT_##id) ? PANIM_EFFECT_##id : 0)

void panim_default_design(struct panim_design *d) {
    *d = (struct panim_design){
        .effect = IS_ENABLED(CONFIG_ZMK_PANIM_HIDE_EFFECT) ? PANIM_EFFECT_NONE
                                                           : (0 PANIM_EFFECTS(CHOSEN)),
        .x = CONFIG_ZMK_PANIM_LEFT,
        .y = CONFIG_ZMK_PANIM_TOP,
        .w = CONFIG_ZMK_PANIM_WIDTH,
        .h = CONFIG_ZMK_PANIM_HEIGHT,
        .invert = IS_ENABLED(CONFIG_ZMK_PANIM_INVERT),
        .flip = IS_ENABLED(CONFIG_ZMK_PANIM_ROTATE_180),
        .invert_screen = IS_ENABLED(CONFIG_ZMK_PANIM_INVERT_SCREEN),
        .frame_ms = CONFIG_ZMK_PANIM_FRAME_MS,
    };
    panim_layout_default(d->widgets);
}

/* Makes `design` the one on screen. */
static void show_design(void) {
    panim_width = design.w;
    panim_height = design.h;
    panim_image = design.image;
    panim_layout_apply(design.widgets);
    frame_no = 0;
    if (!HIDE) effect_init();
    if (timer) lv_timer_set_period(timer, FRAME_MS);
}
#endif

static void panim_tick(lv_timer_t *t) {
#ifdef CONFIG_ZMK_PANIM_LIVE
    if (panim_live_take(&design)) show_design();
#endif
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
    if (!HIDE) {
#ifdef CONFIG_ZMK_PANIM_LAYOUT
        if (INVERT) {
            for (int x = 0; x < PANIM_W; x++) {
                for (int y = 0; y < PANIM_H; y++) {
                    panim_clear_px(&fb, x, y);
                }
            }
        }
#endif
        effect_render(&fb, frame_no++);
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
#ifdef CONFIG_ZMK_PANIM_LIVE
    /* A design stored in flash is already waiting; otherwise start with the built-in one. */
    if (!panim_live_take(&design)) panim_default_design(&design);
    show_design();
    panim_live_start();
#else
    if (!HIDE) effect_init();
#endif
    panim_tick(NULL);
    /* Without widgets a still image needs no further frames. */
    if (!STILL || IS_ENABLED(CONFIG_ZMK_PANIM_LAYOUT)) {
        timer = lv_timer_create(panim_tick, FRAME_MS, NULL);
    }
    return canvas;
}

/* Companion-mode entry point called by zmk-nice-oled when
 * CONFIG_NICE_OLED_EXTERNAL_WIDGET=y. Harmless when unused. */
int nice_oled_external_widget_init(lv_obj_t *parent) {
    panim_create(parent);
    return 0;
}
