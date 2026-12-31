/* One instance per animation, so even identical effects have independent state.
 * SPDX-License-Identifier: MIT */
#include <string.h>
#include "panim.h"

int panim_width, panim_height;
static uint8_t pixels[PANIM_MAX * PANIM_MAX];

void panim_px(struct panim_fb *fb, int x, int y) {
    if ((unsigned)x < PANIM_W && (unsigned)y < PANIM_H) pixels[y * PANIM_W + x] = 1;
}

void panim_clear_px(struct panim_fb *fb, int x, int y) {
    if ((unsigned)x < PANIM_W && (unsigned)y < PANIM_H) pixels[y * PANIM_W + x] = 0;
}

uint8_t *start(int w, int h) {
    if (w < 8 || h < 8 || w > PANIM_MAX || h > PANIM_MAX) return NULL;
    panim_width = w;
    panim_height = h;
    panim_seed(12345);
    panim_effect_init();
    return pixels;
}

void render(uint32_t frame) {
    memset(pixels, 0, PANIM_W * PANIM_H);
    panim_effect_render(NULL, frame);
}
