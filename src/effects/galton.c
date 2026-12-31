/* Galton board: balls bouncing down a triangular pegboard.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

#define ROWS (WIDE ? 8 : 5)
#define BALLS 7
static uint8_t path[BALLS];

void panim_effect_init(void) {
    for (int i = 0; i < BALLS; i++) {
        path[i] = panim_rand();
    }
}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    float d = (PANIM_W - 3.f) / ROWS, h = PANIM_H * .81f / ROWS;
    for (int j = 0; j < ROWS; j++) {
        for (int i = 0; i <= j; i++) {
            panim_px(fb, nearest(CENTER_X + (i - j * .5f) * d), nearest(PANIM_H * .12f + j * h));
        }
    }
    for (int i = 0; i <= ROWS; i++) {
        int x = nearest(CENTER_X + (i - .5f * ROWS) * d);
        panim_line(fb, x, PANIM_H * 95 / 100, x, PANIM_H - 1);
    }
    for (int i = 0; i < BALLS; i++) {
        float q = fraction(cycle(frame) + i / (float)BALLS + .06f) * (ROWS + 1);
        int k = (int)q - 1;
        float v = fraction(q), x = CENTER_X;
        for (int j = 0; j <= k; j++) {
            float step = path[i] & (1 << j) ? .5f : -.5f;
            x += step * d * (j == k ? v : 1);
        }
        float y = PANIM_H * .12f + (k + v * (1.52f * v - .52f)) * h;
        disk(fb, nearest(x), nearest(y - SCALE * 1.6f), WIDE ? 2 : 1);
    }
}
