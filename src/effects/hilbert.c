/* Hilbert: tracers following a space-filling curve.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    int n = WIDE ? 16 : 8, tiles = WIDE ? 2 : 3;
    int px = 0, py = 0;
    for (int i = 0; i < n * n * tiles; i++) {
        /* Decode successive pairs of bits into oriented quadrants. */
        int x = 0, y = 0, d = i % (n * n);
        for (int s = 1; s < n; s *= 2) {
            int rx = (d / 2) & 1, ry = (d ^ rx) & 1;
            if (!ry) {
                if (rx) {
                    x = s - 1 - x;
                    y = s - 1 - y;
                }
                int tmp = x;
                x = y;
                y = tmp;
            }
            x += rx * s;
            y += ry * s;
            d >>= 2;
        }
        int nx = (2 * y + 1) * KEEBFACE_W / (2 * n),
            ny = (2 * (i / (n * n) * n + x) + 1) * KEEBFACE_H / (2 * n * tiles);
        int period = WIDE ? 64 : 48;
        int age = ((frame % 80) * period + 80 * (period - i % period)) % (80 * period);
        if (i && age < 49 * period) {
            keebface_line(fb, px, py, nx, ny);
            if (age < 2 * period) {
                disk(fb, nx, ny, WIDE ? 2 : 1);
            }
        }
        px = nx;
        py = ny;
    }
}
