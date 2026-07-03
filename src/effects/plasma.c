/* Plasma: three interfering sine fields, thresholded to 1-bit.
 * SPDX-License-Identifier: MIT */
#include "panim.h"

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    uint8_t t = (uint8_t)(frame * 11);
    for (int y = 0; y < PANIM_H; y++) {
        for (int x = 0; x < PANIM_W; x++) {
            int v = panim_sin((uint8_t)(x * 9 + t)) + panim_sin((uint8_t)(y * 6 - t)) +
                    panim_sin((uint8_t)((x + y) * 5 + 2 * t));
            if (v > 0) {
                panim_px(fb, x, y);
            }
        }
    }
}
