/* Chladni: standing-wave nodal patterns.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    /* Separate the x and y terms of the two standing-wave modes. */
    int phase = (frame % 80) * 256 / 80;
    int s = keebface_sin(phase), c = keebface_sin(phase + 64);
    for (int y = 0; y < KEEBFACE_H; y++) {
        int v = (2 * y + 1) * 64 / KEEBFACE_H;
        int a = c * keebface_sin(6 * v + 64), b = c * keebface_sin(4 * v + 64);
        int d = s * keebface_sin(2 * v + 64), e = s * keebface_sin(8 * v + 64);
        for (int x = 0; x < KEEBFACE_W; x++) {
            int u = (2 * x + 1) * 64 / KEEBFACE_W;
            int mode = a * keebface_sin(2 * u + 64) - b * keebface_sin(3 * u + 64) +
                       d * keebface_sin(4 * u + 64) - e * keebface_sin(u + 64);
            int threshold = WIDE ? 266000 : 389000;
            if (mode > -threshold && mode < threshold) {
                keebface_px(fb, x, y);
            }
        }
    }
}
