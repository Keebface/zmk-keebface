/* Lissajous 3:2 weave with drifting phase.
 * SPDX-License-Identifier: MIT */
#include "keebface.h"

#define POINTS 400

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    uint8_t phase = (uint8_t)(frame * 11);
    int ax = KEEBFACE_W / 2 - 2, ay = KEEBFACE_H / 2 - 3;
    int px = -1, py = -1;
    for (int i = 0; i <= POINTS; i++) {
        uint8_t t = (uint8_t)(i * 256 / POINTS);
        int x = KEEBFACE_W / 2 + ax * keebface_sin((uint8_t)(3 * t + phase)) / 127;
        int y = KEEBFACE_H / 2 + ay * keebface_sin((uint8_t)(2 * t)) / 127;
        if (px >= 0) {
            keebface_line(fb, px, py, x, y);
        }
        px = x;
        py = y;
    }
}
