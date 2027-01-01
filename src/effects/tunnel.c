/* Tunnel: twisting octagonal gates.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float f = cycle(frame), t = TAU * f;
    int count = WIDE ? 10 : 7;
    for (int i = 0; i < count; i++) {
        float h = fraction((i + 4 * f) / count);
        float radius = .071f * powf(12.f, h);
        float x = CENTER_X + KEEBFACE_W * .18f * (1 - h) * wave(2 * t + 3 * h);
        float y = CENTER_Y + KEEBFACE_H * .17f * (1 - h) * cosine(t + 3 * h);
        int px = 0, py = 0;
        for (int k = 0; k <= 8; k++) {
            float angle = TAU * k / 8 + 1.15f * h + t / 8;
            int nx = nearest(x + KEEBFACE_W * radius * cosine(angle)),
                ny = nearest(y + KEEBFACE_H * radius * wave(angle));
            if (k) {
                keebface_line(fb, px, py, nx, ny);
            }
            px = nx;
            py = ny;
        }
    }
}
