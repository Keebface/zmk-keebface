/* Rotozoomer: rotating, pulsing checkerboard.
 * SPDX-License-Identifier: MIT */
#include <math.h>
#include "panim.h"

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    float th = frame * 0.13f;
    float zoom = 1.0f + 0.45f * sinf(2 * th);
    float c = cosf(th) * zoom, s = sinf(th) * zoom;
    for (int y = 0; y < PANIM_H; y++) {
        for (int x = 0; x < PANIM_W; x++) {
            float u = (x - PANIM_W / 2) * c - (y - PANIM_H / 2) * s;
            float v = (x - PANIM_W / 2) * s + (y - PANIM_H / 2) * c;
            if (((int)floorf(u / 7) + (int)floorf(v / 7)) & 1) {
                panim_px(fb, x, y);
            }
        }
    }
}
