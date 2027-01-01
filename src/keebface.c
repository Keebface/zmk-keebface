/*
 * Framework: canvas + timer driving the selected effect.
 * SPDX-License-Identifier: MIT
 */
#include <zephyr/device.h>
#include <zephyr/drivers/display.h>
#include <zephyr/kernel.h>
#include <stdlib.h>
#include "keebface.h"

#ifdef CONFIG_ZMK_KEEBFACE_LAYOUT
#include "layout.h"
#endif

#include <zmk/activity.h>
#include <zmk/display.h>
#include <zmk/event_manager.h>
#include <zmk/events/activity_state_changed.h>

#ifdef CONFIG_ZMK_KEEBFACE_LIVE
/* Live mode: the rectangle, the effect and its options come from a design that can change
 * while running. */
#include "live.h"
static struct keebface_design design;
int keebface_width, keebface_height;
extern const uint8_t *keebface_image;
#define INVERT design.invert
#define INVERT_SCREEN design.invert_screen
#define FLIP design.flip
#define HIDE (design.effect == KEEBFACE_EFFECT_NONE)
#define STILL (design.effect == KEEBFACE_EFFECT_IMAGE)
#define LEFT design.x
#define TOP design.y
#define FRAME_MS (HIDE ? CONFIG_ZMK_KEEBFACE_FRAME_MS : design.frame_ms)

#define DECLARE(id, name)                                                                 \
    void keebface_fx_##name##_init(void);                                                    \
    void keebface_fx_##name##_render(struct keebface_fb *fb, uint32_t frame);
KEEBFACE_EFFECTS(DECLARE)
#define ENTRY(id, name) [KEEBFACE_EFFECT_##id] = {keebface_fx_##name##_init, keebface_fx_##name##_render},
static const struct {
    void (*init)(void);
    void (*render)(struct keebface_fb *fb, uint32_t frame);
} effects[] = {KEEBFACE_EFFECTS(ENTRY)};
#define effect_init() effects[design.effect].init()
#define effect_render(fb, frame) effects[design.effect].render(fb, frame)
#else
#define INVERT IS_ENABLED(CONFIG_ZMK_KEEBFACE_INVERT)
#define INVERT_SCREEN IS_ENABLED(CONFIG_ZMK_KEEBFACE_INVERT_SCREEN)
#define FLIP IS_ENABLED(CONFIG_ZMK_KEEBFACE_ROTATE_180)
#define HIDE IS_ENABLED(CONFIG_ZMK_KEEBFACE_HIDE_EFFECT)
/* A still image never changes: draw it once, then only the widgets, which repaint their
 * whole box every tick. */
#define STILL IS_ENABLED(CONFIG_ZMK_KEEBFACE_EFFECT_IMAGE)
#define FRAME_MS CONFIG_ZMK_KEEBFACE_FRAME_MS
#define effect_init() keebface_effect_init()
#define effect_render(fb, frame) keebface_effect_render(fb, frame)
#endif

/* Inverting the animation on an inverted screen gives it the normal polarity again. */
#define KEEBFACE_BG (!INVERT != !INVERT_SCREEN ? KEEBFACE_BLACK : KEEBFACE_WHITE)
#define KEEBFACE_FG (!INVERT != !INVERT_SCREEN ? KEEBFACE_WHITE : KEEBFACE_BLACK)

#ifdef CONFIG_ZMK_KEEBFACE_LAYOUT
/* INVERT applies to the animation rectangle only; INVERT_SCREEN to the background, the widgets
 * and the animation. Every pixel is drawn in one of these colours, so neither needs a pass
 * over the canvas. */
#define SCREEN_BG (INVERT_SCREEN ? KEEBFACE_BLACK : KEEBFACE_WHITE)
#define SCREEN_FG (INVERT_SCREEN ? KEEBFACE_WHITE : KEEBFACE_BLACK)
#define WIDTH KEEBFACE_SCREEN_W
#define HEIGHT KEEBFACE_SCREEN_H
#ifndef CONFIG_ZMK_KEEBFACE_LIVE
#define LEFT CONFIG_ZMK_KEEBFACE_LEFT
#define TOP CONFIG_ZMK_KEEBFACE_TOP
#endif
BUILD_ASSERT(IS_ENABLED(CONFIG_ZMK_KEEBFACE_HIDE_EFFECT) ||
             (CONFIG_ZMK_KEEBFACE_LEFT >= 0 && CONFIG_ZMK_KEEBFACE_TOP >= 0 &&
              CONFIG_ZMK_KEEBFACE_LEFT + CONFIG_ZMK_KEEBFACE_WIDTH <= WIDTH &&
              CONFIG_ZMK_KEEBFACE_TOP + CONFIG_ZMK_KEEBFACE_HEIGHT <= HEIGHT),
             "Animation does not fit portrait display");
#else
#define WIDTH KEEBFACE_W
#define HEIGHT KEEBFACE_H
#define LEFT 0
#define TOP 0
#define SCREEN_BG KEEBFACE_BG
#endif
BUILD_ASSERT(CONFIG_ZMK_KEEBFACE_WIDTH >= 4 && CONFIG_ZMK_KEEBFACE_HEIGHT >= 6 &&
             CONFIG_ZMK_KEEBFACE_FRAME_MS > 0);

/* The canvas rows are HEIGHT pixels long: with one byte per pixel and LVGL's default stride
 * alignment of 1 a row needs no padding. */
BUILD_ASSERT(HEIGHT % LV_DRAW_BUF_STRIDE_ALIGN == 0, "Canvas rows would need padding");
static keebface_pixel_t cbuf[WIDTH * HEIGHT] __aligned(LV_DRAW_BUF_ALIGN);
static struct keebface_fb fb = {.buf = cbuf};
static lv_obj_t *canvas;
static lv_timer_t *timer;
static uint32_t frame_no;
/* The canvas as last handed to LVGL: a tick that leaves it unchanged sends nothing to the
 * display. */
static uint32_t shown_hash;

#if CONFIG_ZMK_KEEBFACE_DISPLAY_SLEEP_TIMEOUT > 0
/* Display sleep: after this long without a key press the screen is cleared and, where the
 * display can, switched off; the next key press brings the animation back. The timer keeps
 * running slowly while asleep, only to notice a design pushed in live mode. Display work
 * queue only. */
#define SLEEPS 1
#define ASLEEP_MS 1000
static bool asleep;
static const struct device *const display = DEVICE_DT_GET(DT_CHOSEN(zephyr_display));
/* The countdown starts when ZMK reports the keyboard idle, CONFIG_ZMK_IDLE_TIMEOUT after the
 * last key press. */
#define SLEEP_AFTER_IDLE_MS MAX(0, CONFIG_ZMK_KEEBFACE_DISPLAY_SLEEP_TIMEOUT - CONFIG_ZMK_IDLE_TIMEOUT)
static void fall_asleep(struct k_work *work);
static K_WORK_DELAYABLE_DEFINE(sleep_work, fall_asleep);
#define PERIOD (asleep ? MAX(ASLEEP_MS, FRAME_MS) : FRAME_MS)
#else
#define SLEEPS 0
#define asleep false
#define PERIOD FRAME_MS
#endif

static void put_pixel(struct keebface_fb *f, int x, int y, keebface_pixel_t color) {
    if (x < 0 || x >= KEEBFACE_W || y < 0 || y >= KEEBFACE_H) {
        return;
    }
    if (FLIP) {
        x = KEEBFACE_W - 1 - x;
        y = KEEBFACE_H - 1 - y;
    }
    /* portrait (x, y) -> landscape, rotated 90 degrees clockwise */
    f->buf[(LEFT + x) * HEIGHT + (HEIGHT - 1 - TOP - y)] = color;
}

void keebface_px(struct keebface_fb *f, int x, int y) {
    put_pixel(f, x, y, KEEBFACE_FG);
}

void keebface_clear_px(struct keebface_fb *f, int x, int y) {
    put_pixel(f, x, y, KEEBFACE_BG);
}

#ifdef CONFIG_ZMK_KEEBFACE_LIVE
/* The Kconfig choice enables exactly one effect. */
#define CHOSEN(id, name) +(IS_ENABLED(CONFIG_ZMK_KEEBFACE_EFFECT_##id) ? KEEBFACE_EFFECT_##id : 0)

void keebface_default_design(struct keebface_design *d) {
    *d = (struct keebface_design){
        .effect = IS_ENABLED(CONFIG_ZMK_KEEBFACE_HIDE_EFFECT) ? KEEBFACE_EFFECT_NONE
                                                           : (0 KEEBFACE_EFFECTS(CHOSEN)),
        .x = CONFIG_ZMK_KEEBFACE_LEFT,
        .y = CONFIG_ZMK_KEEBFACE_TOP,
        .w = CONFIG_ZMK_KEEBFACE_WIDTH,
        .h = CONFIG_ZMK_KEEBFACE_HEIGHT,
        .invert = IS_ENABLED(CONFIG_ZMK_KEEBFACE_INVERT),
        .flip = IS_ENABLED(CONFIG_ZMK_KEEBFACE_ROTATE_180),
        .invert_screen = IS_ENABLED(CONFIG_ZMK_KEEBFACE_INVERT_SCREEN),
        .frame_ms = CONFIG_ZMK_KEEBFACE_FRAME_MS,
    };
    keebface_layout_default(d->widgets);
}

/* Makes `design` the one on screen. */
static void show_design(void) {
    keebface_width = design.w;
    keebface_height = design.h;
    keebface_image = design.image;
    keebface_layout_apply(design.widgets);
    frame_no = 0;
    if (!HIDE) effect_init();
    if (timer) lv_timer_set_period(timer, PERIOD);
}
#endif

#if SLEEPS
static void fall_asleep(struct k_work *work) {
    if (asleep || !canvas || zmk_activity_get_state() == ZMK_ACTIVITY_ACTIVE) return;
    asleep = true;
    for (int i = 0; i < WIDTH * HEIGHT; i++) {
        cbuf[i] = SCREEN_BG;
    }
    /* Sent before the display goes off: a display that cannot switch off (a memory LCD without
     * an enable pin) then shows an empty screen instead of a stopped animation. */
    lv_obj_invalidate(canvas);
    lv_refr_now(NULL);
    display_blanking_on(display);
    if (timer) lv_timer_set_period(timer, PERIOD);
}

/* The next tick draws the whole picture again. */
static void wake(void) {
    if (!asleep) return;
    asleep = false;
    display_blanking_off(display);
    /* A still image is drawn in the first frame only. */
    if (STILL) frame_no = 0;
    lv_obj_invalidate(canvas);
}
#endif

static void keebface_tick(lv_timer_t *t) {
#ifdef CONFIG_ZMK_KEEBFACE_LIVE
    if (keebface_live_take(&design)) {
#if SLEEPS
        /* Someone editing in Keebface Studio watches the keyboard without typing on it: a
         * design that arrives wakes the display and starts the countdown again. */
        wake();
        if (zmk_activity_get_state() != ZMK_ACTIVITY_ACTIVE) {
            k_work_reschedule_for_queue(zmk_display_work_q(), &sleep_work,
                                        K_MSEC(CONFIG_ZMK_KEEBFACE_DISPLAY_SLEEP_TIMEOUT));
        }
#endif
        show_design();
    }
#endif
    if (asleep) return;
    /* A still image is drawn once; after that only the widgets, which repaint their whole
     * box, are drawn over it. */
    if (STILL && frame_no) {
#ifdef CONFIG_ZMK_KEEBFACE_LAYOUT
        keebface_layout_draw(cbuf, SCREEN_FG, SCREEN_BG, k_uptime_get_32());
#endif
    } else {
        for (int i = 0; i < WIDTH * HEIGHT; i++) {
            cbuf[i] = SCREEN_BG;
        }
        if (!HIDE) {
#ifdef CONFIG_ZMK_KEEBFACE_LAYOUT
            if (INVERT) keebface_fill_area(cbuf, HEIGHT, LEFT, TOP, KEEBFACE_W, KEEBFACE_H, KEEBFACE_BG);
#endif
            effect_render(&fb, frame_no++);
        }
#ifdef CONFIG_ZMK_KEEBFACE_LAYOUT
        keebface_layout_draw(cbuf, SCREEN_FG, SCREEN_BG, k_uptime_get_32());
#endif
    }
    uint32_t hash = keebface_hash(cbuf, sizeof(cbuf));
    if (hash != shown_hash) {
        shown_hash = hash;
        lv_obj_invalidate(canvas);
    }
#if SLEEPS
    /* Back to the frame rate after a live design woke the display. */
    if (t) lv_timer_set_period(t, PERIOD);
#endif
}

/* Reads the state when it runs, not when it was queued: a second event while this work is
 * still pending does not queue it again. */
static void apply_activity(struct k_work *work) {
    bool active = zmk_activity_get_state() == ZMK_ACTIVITY_ACTIVE;
    /* A display blanked while idle (CONFIG_ZMK_DISPLAY_BLANK_ON_IDLE) may not keep its
     * picture, and an unchanged canvas is not sent again: send it once on wake. */
    if (active && canvas) lv_obj_invalidate(canvas);
#if SLEEPS
    if (!active) {
        k_work_reschedule_for_queue(zmk_display_work_q(), &sleep_work,
                                    K_MSEC(SLEEP_AFTER_IDLE_MS));
        return;
    }
    k_work_cancel_delayable(&sleep_work);
    if (!asleep) return;
    wake();
    /* Drawn at once, not at the end of the slow period the timer is still in. */
    keebface_tick(NULL);
    if (timer) lv_timer_set_period(timer, PERIOD);
#endif
}
static K_WORK_DEFINE(activity_work, apply_activity);

/* LVGL belongs to the display work queue; the event arrives on another thread. */
static int on_activity(const zmk_event_t *eh) {
    k_work_submit_to_queue(zmk_display_work_q(), &activity_work);
    return ZMK_EV_EVENT_BUBBLE;
}
ZMK_LISTENER(keebface_activity, on_activity);
ZMK_SUBSCRIPTION(keebface_activity, zmk_activity_state_changed);

lv_obj_t *keebface_create(lv_obj_t *parent) {
    canvas = lv_canvas_create(parent);
    /* landscape: the long portrait axis lies along the screen's width */
    lv_canvas_set_buffer(canvas, cbuf, HEIGHT, WIDTH, LV_COLOR_FORMAT_L8);
#ifdef CONFIG_ZMK_KEEBFACE_LAYOUT
    lv_obj_align(canvas, LV_ALIGN_TOP_LEFT, 0, 0);
#else
    lv_obj_align(canvas, LV_ALIGN_TOP_LEFT, CONFIG_ZMK_KEEBFACE_X, CONFIG_ZMK_KEEBFACE_Y);
#endif

    keebface_seed(k_uptime_get_32());
#ifdef CONFIG_ZMK_KEEBFACE_LIVE
    /* A design stored in flash is already waiting; otherwise start with the built-in one. */
    if (!keebface_live_take(&design)) keebface_default_design(&design);
    show_design();
    keebface_live_start();
#else
    if (!HIDE) effect_init();
#endif
    keebface_tick(NULL);
    /* Without widgets a still image needs no further frames. */
    if (!STILL || IS_ENABLED(CONFIG_ZMK_KEEBFACE_LAYOUT)) {
        timer = lv_timer_create(keebface_tick, PERIOD, NULL);
    }
    return canvas;
}
