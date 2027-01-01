/* Shoal: swimming fish and rising bubbles.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float f = cycle(frame), t = TAU * f;
    for (int i = 0; i < 11; i++) {
        int y = nearest(KEEBFACE_H * fraction(1 + i * .36f - f));
        int x = (i * 17 + KEEBFACE_W + nearest(KEEBFACE_W * .05f * wave(t * 2 + i))) % KEEBFACE_W;
        int r = i % 3 == 0 ? (WIDE ? 2 : 1) : 0;
        ellipse(fb, x, y, r, r);
    }
    for (int i = 0; i < 6; i++) {
        int direction = i % 2 ? 1 : -1;
        float m = (i % 3 == 1 ? 1.14f : .84f) * SCALE;
        int x = nearest((KEEBFACE_W + 22 * m) * fraction(f + .38f * i) - 11 * m);
        if (direction < 0) {
            x = KEEBFACE_W - 1 - x;
        }
        int y = nearest(KEEBFACE_H * (i + .58f) / 6 + KEEBFACE_H * .034f * wave(2 * t + i));
        int wag = nearest(wave(7 * t + i) * 2 * m);
        for (int j = -(int)(5 * m); j <= 5 * m; j++) {
            float u = j / (5.2f * m);
            int h = nearest(2.8f * m * (1 - u * u));
            keebface_line(fb, x + j, y - h, x + j, y + h);
        }
        keebface_clear_px(fb, x + direction * nearest(2.5f * m), y - 1);
        for (int j = -(int)(2 * m); j <= 2 * m; j++) {
            keebface_line(fb, x - direction * nearest(4 * m), y, x - direction * nearest(8 * m),
                       y + wag + j);
        }
    }
}
