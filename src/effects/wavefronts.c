/* Wavefronts: expanding rings from two moving sources.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    for (int side = -1; side <= 1; side += 2) {
        int x = nearest(CENTER_X + side * .14f * KEEBFACE_W * wave(TAU * cycle(frame)));
        int y = nearest(CENTER_Y + side * .238f * KEEBFACE_H);
        float shift = fraction(3 * cycle(frame) + (side == 1 ? .5f : 0.f));
        disk(fb, x, y, WIDE ? 2 : 1);
        for (int i = 0; i < 6; i++) {
            int r = nearest((i + shift) * KEEBFACE_H * .122f);
            ellipse(fb, x, y, r, r);
        }
    }
}
