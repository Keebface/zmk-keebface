/* Koch snow: drifting snowflake fractals.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

/* One Koch refinement replaces a segment with four equal steps. */
static void side(struct keebface_fb *fb, float x, float y, float a, float length, int depth) {
    static const int offsets[] = {0, -1, 1, 0};
    for (int i = 0; i < 4; i++) {
        float angle = a + offsets[i] * TAU / 6;
        float nx = x + length * cosine(angle) / 3, ny = y + length * wave(angle) / 3;
        if (depth == 2) {
            side(fb, x, y, angle, length / 3, 1);
        } else {
            keebface_line(fb, nearest(x), nearest(y), nearest(nx), nearest(ny));
        }
        x = nx;
        y = ny;
    }
}

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float f = cycle(frame), t = TAU * f;
    for (int j = 0; j < 3; j++) {
        float r = (j == 0 ? .33f : j == 1 ? .18f : .24f) * KEEBFACE_W;
        float x = CENTER_X +
                  KEEBFACE_W * (j == 0   ? 0.f
                             : j == 1 ? .22f
                                      : -.2f) +
                  .07f * KEEBFACE_W * wave(2 * t + j);
        float y = (KEEBFACE_H + KEEBFACE_W * .7f) * fraction(f + j / 3.f + .43f) - .35f * KEEBFACE_W;
        for (int i = 0; i < 3; i++) {
            float angle = (TAU * i + (j == 1 ? -t : t)) / 3;
            side(fb, x + r * cosine(angle), y + r * wave(angle), angle + TAU * 5 / 12, 1.73205f * r,
                 r > 12 ? 2 : 1);
        }
    }
    for (int i = 0; i < 29; i++) {
        keebface_px(fb, (17 * i + nearest(2 * wave(i + t))) % KEEBFACE_W,
                 nearest(KEEBFACE_H * fraction(i * .37f + f * (1 + i % 2))));
    }
}
