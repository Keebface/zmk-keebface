/* One instance per animation, so even identical effects have independent state.
 * SPDX-License-Identifier: MIT */
#include <string.h>
#include "keebface.h"

int keebface_width, keebface_height;
static uint8_t pixels[KEEBFACE_MAX * KEEBFACE_MAX];

void keebface_px(struct keebface_fb *fb, int x, int y) {
    if ((unsigned)x < KEEBFACE_W && (unsigned)y < KEEBFACE_H) pixels[y * KEEBFACE_W + x] = 1;
}

void keebface_clear_px(struct keebface_fb *fb, int x, int y) {
    if ((unsigned)x < KEEBFACE_W && (unsigned)y < KEEBFACE_H) pixels[y * KEEBFACE_W + x] = 0;
}

uint8_t *start(int w, int h) {
    if (w < 8 || h < 8 || w > KEEBFACE_MAX || h > KEEBFACE_MAX) return NULL;
    keebface_width = w;
    keebface_height = h;
    keebface_seed(12345);
    keebface_effect_init();
    return pixels;
}

void render(uint32_t frame) {
    memset(pixels, 0, KEEBFACE_W * KEEBFACE_H);
    keebface_effect_render(NULL, frame);
}
