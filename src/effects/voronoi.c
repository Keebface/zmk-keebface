/* Voronoi: moving cells and seed points.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

#define SEEDS (WIDE ? 17 : 13)

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    float t = TAU * cycle(frame);
    int sx[SEEDS], sy[SEEDS];
    for (int k = 0; k < SEEDS; k++) {
        sx[k] = nearest(PANIM_W * (.5f + .48f * wave(k * 2.4f + t)));
        sy[k] = nearest(PANIM_H * ((k + .5f) / SEEDS + .123f * cosine(k * 8 - 2 * t)));
        disk(fb, sx[k], sy[k], WIDE ? 1 : 0);
    }
    /* Only the previous row and the current left neighbour are needed. */
    uint8_t row[PANIM_W];
    for (int y = 0; y < PANIM_H; y++) {
        for (int x = 0; x < PANIM_W; x++) {
            int best = INT32_MAX, cell = 0;
            for (int k = 0; k < SEEDS; k++) {
                int dx = x - sx[k], dy = y - sy[k];
                int d = dx * dx + dy * dy;
                if (d < best) {
                    best = d;
                    cell = k;
                }
            }
            if ((x && row[x - 1] != cell) || (y && row[x] != cell)) {
                panim_px(fb, x, y);
            }
            row[x] = cell;
        }
    }
}
