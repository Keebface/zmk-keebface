/* Truchet: scrolling quarter-circle tiles.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

/* Each bit selects the pair of opposite corners carrying arcs. */
static const uint8_t tiles[] = {0x19, 0x0b, 0x16, 0x08, 0x1d, 0x13, 0x04, 0x1a};

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    int size = WIDE ? 16 : 10;
    for (int y = 0; y < KEEBFACE_H; y++) {
        int v = (y + frame % 80) % 80;
        for (int x = 0; x < KEEBFACE_W; x++) {
            /* Measure squared distances in half pixels from the two corners. */
            int dx = 2 * (x % size) + 1, dy = 2 * (v % size) + 1;
            if (tiles[v / size] & (1 << ((x / size) % 5))) {
                dx = 2 * size - dx;
            }
            if (dx + dy > 2 * size) {
                dx = 2 * size - dx;
                dy = 2 * size - dy;
            }
            int r2 = dx * dx + dy * dy;
            if (r2 * 100 > 62 * size * size && r2 * 100 < 146 * size * size) {
                keebface_px(fb, x, y);
            }
        }
    }
}
