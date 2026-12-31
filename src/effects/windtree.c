/* Wind tree: swaying fractal branches and falling leaves.
 * SPDX-License-Identifier: MIT */
#include <stdlib.h>
#include "drawing.h"

/* Traverse the binary tree in heap order. Recompute the short path to each
 * node so stack usage is independent of branch depth. */

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    float t = TAU * cycle(frame);
    int levels = WIDE ? 7 : 6;
    for (int node = 1; node < (1 << levels); node++) {
        int bit = 1;
        while (bit * 2 <= node) {
            bit *= 2;
        }
        float x = CENTER_X, y = .9f * PANIM_H, a = 0, length = .229f * PANIM_H;
        for (;;) {
            a += .064f * wave(2 * t + .071f * y) + .055f * cosine(t + 3 * x / PANIM_W);
            float nx = x + length * wave(a) * PANIM_W / PANIM_H * 1.52f,
                  ny = y - length * cosine(a);
            if (bit == 1) {
                int width = node < 4 ? 1 : 0;
                for (int k = -width; k <= width; k++) {
                    panim_line(fb, nearest(x) + k, nearest(y), nearest(nx) + k, nearest(ny));
                }
                if (WIDE && node >= (1 << (levels - 1))) {
                    disk(fb, nearest(nx), nearest(ny), 1);
                }
                break;
            }
            x = nx;
            y = ny;
            bit >>= 1;
            if (node & bit) {
                a += .48f + .045f * cosine(t);
                length *= .75f;
            } else {
                a += -.46f + .058f * wave(t);
                length *= .74f;
            }
        }
    }
    for (int i = -2; i <= 2; i++) {
        panim_line(fb, PANIM_W / 2, PANIM_H * 86 / 100, nearest(CENTER_X + i * .09f * PANIM_W),
                   nearest(PANIM_H * (.93f - .013f * abs(i))));
    }
    for (int i = 0; i < 9; i++) {
        float q = fraction(i * .62f + cycle(frame));
        panim_px(fb,
                 nearest(PANIM_W * (.5f + .45f * wave(i * 7 + q * 3) + .05f * cosine(t * 3 + i))),
                 nearest(PANIM_H * (.24f + .74f * q)));
    }
}
