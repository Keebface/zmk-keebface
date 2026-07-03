/* Sierpinski triangle infinite zoom: the (u & v) == 0 pattern is exactly
 * self-similar under doubling, so a x2 zoom loops seamlessly.
 * SPDX-License-Identifier: MIT */
#include <math.h>
#include "panim.h"

#define ZOOM_STEPS 16

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    float z = exp2f((float)(frame % ZOOM_STEPS) / ZOOM_STEPS);
    float w0 = 2.0f * PANIM_W / z;
    float h0 = 2.0f * PANIM_H / z;
    for (int y = 0; y < PANIM_H; y++) {
        unsigned v = (unsigned)(y * h0 / PANIM_H);
        for (int x = 0; x < PANIM_W; x++) {
            unsigned u = (unsigned)(x * w0 / PANIM_W);
            if ((u & v) == 0) {
                panim_px(fb, x, y);
            }
        }
    }
}
