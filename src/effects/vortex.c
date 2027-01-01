/* Vortex: rotating logarithmic spiral.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    float phase = 3 * TAU * cycle(frame);
    /* Reflect the polar coordinates into all four quadrants. */
    for (int y = 0; y < (PANIM_H + 1) / 2; y++) {
        for (int x = 0; x < (PANIM_W + 1) / 2; x++) {
            float dx = CENTER_X - x, dy = CENTER_Y - y, r2 = dx * dx + dy * dy;
            if (r2 < PANIM_W * PANIM_W * .0064f) {
                continue;
            }
            float a = 5 * atan2f(dy, dx), b = 4 * logf(r2) + phase;
            float forward = cosine(b + a), backward = cosine(b - a);
            if (forward > .39f) {
                panim_px(fb, PANIM_W - 1 - x, PANIM_H - 1 - y);
            }
            if (forward < -.39f) {
                panim_px(fb, x, y);
            }
            if (backward > .39f) {
                panim_px(fb, PANIM_W - 1 - x, y);
            }
            if (backward < -.39f) {
                panim_px(fb, x, PANIM_H - 1 - y);
            }
        }
    }
    disk(fb, PANIM_W / 2, PANIM_H / 2, WIDE ? 2 : 1);
}
