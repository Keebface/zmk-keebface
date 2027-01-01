/* Voronoi: moving cells and seed points.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

#define SEEDS (WIDE ? 17 : 13)

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float t = TAU * cycle(frame);
    int sx[SEEDS], sy[SEEDS];
    for (int k = 0; k < SEEDS; k++) {
        sx[k] = nearest(KEEBFACE_W * (.5f + .48f * wave(k * 2.4f + t)));
        sy[k] = nearest(KEEBFACE_H * ((k + .5f) / SEEDS + .123f * cosine(k * 8 - 2 * t)));
        disk(fb, sx[k], sy[k], WIDE ? 1 : 0);
    }
    /* Only the previous row and the current left neighbour are needed. */
    uint8_t row[KEEBFACE_W];
    for (int y = 0; y < KEEBFACE_H; y++) {
        for (int x = 0; x < KEEBFACE_W; x++) {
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
                keebface_px(fb, x, y);
            }
            row[x] = cell;
        }
    }
}
