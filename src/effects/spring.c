/* Spring: compression wave down a coil.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    int px = 0, py = 0;
    for (int i = 0; i <= 640; i++) {
        float u = i / 640.f;
        float shift = .047f * wave(TAU * (2 * u - cycle(frame)));
        int x = nearest(CENTER_X + .405f * PANIM_W * cosine(TAU * 10 * u));
        int y = nearest(PANIM_H * (.07f + .86f * u + shift) + .105f * PANIM_W * wave(TAU * 10 * u));
        if (i) {
            panim_line(fb, px, py, x, y);
        }
        px = x;
        py = y;
    }
}
