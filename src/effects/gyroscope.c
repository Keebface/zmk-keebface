/* Gyroscope: independently rotating gimbal rings.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float t = TAU * cycle(frame);
    for (int j = 0; j < 4; j++) {
        float radius = (.44f - .095f * j) * KEEBFACE_W;
        float tilt = cosine((j + 1) * t * .5f + .3f * j);
        float c = cosine(.9f * j + t), s = wave(.9f * j + t);
        int px = 0, py = 0;
        for (int i = 0; i <= 96; i++) {
            float x = radius * cosine(TAU * i / 96), y = radius * wave(TAU * i / 96) * tilt;
            int nx = nearest(CENTER_X + x * c - y * s), ny = nearest(CENTER_Y + y * c + x * s);
            if (i) {
                keebface_line(fb, px, py, nx, ny);
            }
            if (i % 48 == 0) {
                disk(fb, nx, ny, WIDE ? 2 : 1);
            }
            px = nx;
            py = ny;
        }
    }
    disk(fb, KEEBFACE_W / 2, KEEBFACE_H / 2, WIDE ? 3 : 1);
}
