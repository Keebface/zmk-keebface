/* Vortex: rotating logarithmic spiral.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float phase = 3 * TAU * cycle(frame);
    /* Reflect the polar coordinates into all four quadrants. */
    for (int y = 0; y < (KEEBFACE_H + 1) / 2; y++) {
        for (int x = 0; x < (KEEBFACE_W + 1) / 2; x++) {
            float dx = CENTER_X - x, dy = CENTER_Y - y, r2 = dx * dx + dy * dy;
            if (r2 < KEEBFACE_W * KEEBFACE_W * .0064f) {
                continue;
            }
            float a = 5 * atan2f(dy, dx), b = 4 * logf(r2) + phase;
            float forward = cosine(b + a), backward = cosine(b - a);
            if (forward > .39f) {
                keebface_px(fb, KEEBFACE_W - 1 - x, KEEBFACE_H - 1 - y);
            }
            if (forward < -.39f) {
                keebface_px(fb, x, y);
            }
            if (backward > .39f) {
                keebface_px(fb, KEEBFACE_W - 1 - x, y);
            }
            if (backward < -.39f) {
                keebface_px(fb, x, KEEBFACE_H - 1 - y);
            }
        }
    }
    disk(fb, KEEBFACE_W / 2, KEEBFACE_H / 2, WIDE ? 2 : 1);
}
