/* Lissajous 3:2 weave with drifting phase.
 * SPDX-License-Identifier: MIT */
#include "panim.h"

#define POINTS 400

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    uint8_t phase = (uint8_t)(frame * 11);
    int ax = PANIM_W / 2 - 2, ay = PANIM_H / 2 - 3;
    int px = -1, py = -1;
    for (int i = 0; i <= POINTS; i++) {
        uint8_t t = (uint8_t)(i * 256 / POINTS);
        int x = PANIM_W / 2 + ax * panim_sin((uint8_t)(3 * t + phase)) / 127;
        int y = PANIM_H / 2 + ay * panim_sin((uint8_t)(2 * t)) / 127;
        if (px >= 0) {
            panim_line(fb, px, py, x, y);
        }
        px = x;
        py = y;
    }
}
