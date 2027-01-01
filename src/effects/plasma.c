/* Plasma: three interfering sine fields, thresholded to 1-bit.
 * SPDX-License-Identifier: MIT */
#include "keebface.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    uint8_t t = (uint8_t)(frame * 11);
    for (int y = 0; y < KEEBFACE_H; y++) {
        for (int x = 0; x < KEEBFACE_W; x++) {
            int v = keebface_sin((uint8_t)(x * 9 + t)) + keebface_sin((uint8_t)(y * 6 - t)) +
                    keebface_sin((uint8_t)((x + y) * 5 + 2 * t));
            if (v > 0) {
                keebface_px(fb, x, y);
            }
        }
    }
}
