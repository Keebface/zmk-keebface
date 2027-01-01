/* Kaleidoscope: eightfold mirrored waves.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float t = TAU * cycle(frame);
    float scale = (WIDE ? 1.f : .6f) / KEEBFACE_W;
    for (int y = 0; y < (KEEBFACE_H + 1) / 2; y++) {
        for (int x = 0; x < (KEEBFACE_W + 1) / 2; x++) {
            /* Fold into a 22.5 degree wedge using diagonal reflections. */
            float a = (CENTER_X - x) * scale, b = (CENTER_Y - y) * scale;
            if (b > a) {
                float swap = a;
                a = b;
                b = swap;
            }
            if (b > .414214f * a) {
                float sum = a + b;
                b = (a - b) * .707107f;
                a = sum * .707107f;
            }
            float z = cosine(28 * a - 2 * t) + cosine(42 * b + t) + cosine(19 * a + 26 * b + t);
            if (fabsf(z) < .53f || z > 2.34f) {
                keebface_px(fb, x, y);
                keebface_px(fb, KEEBFACE_W - 1 - x, y);
                keebface_px(fb, x, KEEBFACE_H - 1 - y);
                keebface_px(fb, KEEBFACE_W - 1 - x, KEEBFACE_H - 1 - y);
            }
        }
    }
}
