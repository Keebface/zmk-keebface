/* Ridgeline: scrolling terrain and perspective grid.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float t = TAU * cycle(frame);
    int horizon = KEEBFACE_H * 49 / 100;
    sky(fb, t, KEEBFACE_H / 4);
    for (int y = 0; y < horizon; y++) {
        for (int x = 0; x < KEEBFACE_W; x++) {
            float dx = x - CENTER_X, dy = y - KEEBFACE_H * .334f;
            if (dx * dx + dy * dy < KEEBFACE_W * KEEBFACE_W * .0576f &&
                (y < KEEBFACE_H * .33f || (horizon - y) % 4)) {
                keebface_px(fb, x, y);
            }
        }
    }
    for (int k = 0; k < 2; k++) {
        int last = 0;
        for (int x = 0; x < KEEBFACE_W; x++) {
            float u = (float)x / KEEBFACE_W, v = TAU * u + t * (1 + k);
            float z = .51f + .19f * cosine(2 * v) + .19f * wave(3 * v) + .09f * cosine(7 * v);
            int y = horizon -
                    nearest(KEEBFACE_H * (.035f + fabsf(u - .5f) * (.16f + .27f * z) - .038f * k));
            for (int j = y; j <= horizon; j++) {
                keebface_clear_px(fb, x, j);
            }
            if (x) {
                keebface_line(fb, x - 1, last, x, y);
            }
            last = y;
        }
    }
    keebface_line(fb, 0, horizon, KEEBFACE_W - 1, horizon);
    for (int i = -6; i <= 6; i++) {
        keebface_line(fb, nearest(CENTER_X + i * KEEBFACE_W * .067f), horizon,
                   nearest(CENTER_X + i * KEEBFACE_W * .53f), KEEBFACE_H);
    }
    for (int i = 0; i < 8; i++) {
        float q = (i + fraction(6 * cycle(frame))) / 8;
        int y = horizon + nearest(KEEBFACE_H * (.022f + .5f * q * q));
        keebface_line(fb, 0, y, KEEBFACE_W - 1, y);
    }
}
