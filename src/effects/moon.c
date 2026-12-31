/* Moon phase: lunar phases above rippling water.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    float t = TAU * cycle(frame), r = PANIM_W * .322f;
    float s = wave(t + .9f), c = cosine(t + .9f);
    sky(fb, t, PANIM_H * 61 / 100);
    for (int y = 0; y < PANIM_H * 62 / 100; y++) {
        for (int x = 0; x < PANIM_W; x++) {
            float u = (x - CENTER_X) / r, v = (y - PANIM_H * .33f) / r, d = u * u + v * v;
            if (d <= 1 && (u * s + sqrtf(1 - d) * c > 0 || d > 1 - 1.6f / r)) {
                panim_px(fb, x, y);
            } else if (d < 1.22f) {
                panim_clear_px(fb, x, y);
            }
        }
    }
    panim_line(fb, 0, PANIM_H * 5 / 8, PANIM_W - 1, PANIM_H * 5 / 8);
    for (int j = 0; j < PANIM_H * .35f; j += 2) {
        float q = j / (.36f * PANIM_H), u = t * 3 + j * .63f;
        float x = CENTER_X + PANIM_W * (.12f * wave(u) + .065f * wave(4 * t - j * 1.6f));
        float w =
            PANIM_W * (.27f - .16f * q) * (.64f + .36f * c) * (1 + .68f * wave(u * 1.6f + .2f * t));
        if (j % 6 == 0) {
            w *= .51f;
        }
        int y = PANIM_H * 65 / 100 + j;
        panim_line(fb, nearest(x - w), y, nearest(x + w), y);
    }
}
