/* Pendulum: phase-shifted pendulum wave.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    int count = WIDE ? 16 : 14;
    for (int i = 0; i < count; i++) {
        int y = (2 * i + 1) * KEEBFACE_H / (2 * count);
        for (int j = 5; j >= 0; j--) {
            float t = TAU * cycle(frame) - j * .018f;
            float phase = 4 * t + (i - 7) * (.73f + .91f * wave(t));
            int x = nearest(CENTER_X + .4f * KEEBFACE_W * cosine(phase));
            disk(fb, x, y, j ? 0 : (WIDE ? 2 : 1));
            if (!j && WIDE) {
                keebface_clear_px(fb, x, y);
            }
        }
    }
}
