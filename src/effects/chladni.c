/* Chladni: standing-wave nodal patterns.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    /* Separate the x and y terms of the two standing-wave modes. */
    int phase = (frame % 80) * 256 / 80;
    int s = panim_sin(phase), c = panim_sin(phase + 64);
    for (int y = 0; y < PANIM_H; y++) {
        int v = (2 * y + 1) * 64 / PANIM_H;
        int a = c * panim_sin(6 * v + 64), b = c * panim_sin(4 * v + 64);
        int d = s * panim_sin(2 * v + 64), e = s * panim_sin(8 * v + 64);
        for (int x = 0; x < PANIM_W; x++) {
            int u = (2 * x + 1) * 64 / PANIM_W;
            int mode = a * panim_sin(2 * u + 64) - b * panim_sin(3 * u + 64) +
                       d * panim_sin(4 * u + 64) - e * panim_sin(u + 64);
            int threshold = WIDE ? 266000 : 389000;
            if (mode > -threshold && mode < threshold) {
                panim_px(fb, x, y);
            }
        }
    }
}
