/*
 * Framework: canvas + timer driving the selected effect.
 * SPDX-License-Identifier: MIT
 */
#include <zephyr/kernel.h>
#include <stdlib.h>
#include "panim.h"

#if IS_ENABLED(CONFIG_ZMK_PANIM_INVERT)
#define PANIM_BG lv_color_black()
#define PANIM_FG lv_color_white()
#else
#define PANIM_BG lv_color_white()
#define PANIM_FG lv_color_black()
#endif

static lv_color_t cbuf[PANIM_W * PANIM_H];
static struct panim_fb fb = {.buf = cbuf};
static lv_obj_t *canvas;
static uint32_t frame_no;

void panim_px(struct panim_fb *f, int x, int y) {
    if (x < 0 || x >= PANIM_W || y < 0 || y >= PANIM_H) {
        return;
    }
#if IS_ENABLED(CONFIG_ZMK_PANIM_ROTATE_180)
    x = PANIM_W - 1 - x;
    y = PANIM_H - 1 - y;
#endif
    /* portrait (x, y) -> landscape, rotated 90 degrees clockwise */
    f->buf[x * PANIM_H + (PANIM_H - 1 - y)] = PANIM_FG;
}

void panim_line(struct panim_fb *f, int x0, int y0, int x1, int y1) {
    int dx = abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    int dy = -abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    int err = dx + dy;
    while (1) {
        panim_px(f, x0, y0);
        if (x0 == x1 && y0 == y1) {
            break;
        }
        int e2 = 2 * err;
        if (e2 >= dy) {
            err += dy;
            x0 += sx;
        }
        if (e2 <= dx) {
            err += dx;
            y0 += sy;
        }
    }
}

/* quarter-wave sine table, amplitude 127 */
static const int8_t sin_q[65] = {
    0,   3,   6,   9,   12,  16,  19,  22,  25,  28,  31,  34,  37,  40,  43,  46, 49,
    51,  54,  57,  60,  63,  65,  68,  71,  73,  76,  78,  81,  83,  85,  88,  90, 92,
    94,  96,  98,  100, 102, 104, 106, 107, 109, 111, 112, 113, 115, 116, 117, 118,
    120, 121, 122, 122, 123, 124, 125, 125, 126, 126, 126, 127, 127, 127, 127};

int8_t panim_sin(uint8_t a) {
    if (a < 64) {
        return sin_q[a];
    }
    if (a < 128) {
        return sin_q[128 - a];
    }
    if (a < 192) {
        return -sin_q[a - 128];
    }
    return -sin_q[256 - a];
}

static uint32_t rng_state = 0x12345678;

uint32_t panim_rand(void) {
    rng_state ^= rng_state << 13;
    rng_state ^= rng_state >> 17;
    rng_state ^= rng_state << 5;
    return rng_state;
}

static void panim_tick(lv_timer_t *timer) {
    for (int i = 0; i < PANIM_W * PANIM_H; i++) {
        cbuf[i] = PANIM_BG;
    }
    panim_effect_render(&fb, frame_no++);
    lv_obj_invalidate(canvas);
}

lv_obj_t *panim_create(lv_obj_t *parent) {
    canvas = lv_canvas_create(parent);
    /* landscape: the long portrait axis lies along the screen's width */
    lv_canvas_set_buffer(canvas, cbuf, PANIM_H, PANIM_W, LV_IMG_CF_TRUE_COLOR);
    lv_obj_align(canvas, LV_ALIGN_TOP_LEFT, CONFIG_ZMK_PANIM_X, CONFIG_ZMK_PANIM_Y);

    rng_state = k_uptime_get_32() | 1;
    panim_effect_init();
    lv_timer_create(panim_tick, CONFIG_ZMK_PANIM_FRAME_MS, NULL);
    return canvas;
}

/* Companion-mode entry point called by zmk-nice-oled when
 * CONFIG_NICE_OLED_EXTERNAL_WIDGET=y. Harmless when unused. */
int nice_oled_external_widget_init(lv_obj_t *parent) {
    panim_create(parent);
    return 0;
}
