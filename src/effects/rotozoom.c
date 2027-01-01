/* Rotozoomer: rotating, pulsing checkerboard.
 * SPDX-License-Identifier: MIT */
#include <math.h>
#include "keebface.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float th = frame * 0.13f;
    float zoom = 1.0f + 0.45f * sinf(2 * th);
    float c = cosf(th) * zoom, s = sinf(th) * zoom;
    for (int y = 0; y < KEEBFACE_H; y++) {
        for (int x = 0; x < KEEBFACE_W; x++) {
            float u = (x - KEEBFACE_W / 2) * c - (y - KEEBFACE_H / 2) * s;
            float v = (x - KEEBFACE_W / 2) * s + (y - KEEBFACE_H / 2) * c;
            if (((int)floorf(u / 7) + (int)floorf(v / 7)) & 1) {
                keebface_px(fb, x, y);
            }
        }
    }
}
