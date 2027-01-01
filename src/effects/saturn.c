/* Saturn: tilted globe with rings and an orbiting moon.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float t = TAU * cycle(frame), r = KEEBFACE_W * .354f;
    float tilt = .26f * cosine(t), ca = cosine(tilt), sa = wave(tilt);
    float cr = cosine(-.55f), sr = wave(-.55f);
    sky(fb, t, KEEBFACE_H);
    for (int y = -r; y <= r; y++) {
        for (int x = -r; x <= r; x++) {
            if (x * x + y * y <= r * r) {
                keebface_clear_px(fb, KEEBFACE_W / 2 + x, KEEBFACE_H / 2 + y);
            }
        }
    }
    ellipse(fb, KEEBFACE_W / 2, KEEBFACE_H / 2, nearest(r), nearest(r));
    /* Rotate parallels and meridians, discarding the far hemisphere. */
    for (int j = 0; j < 15; j++) {
        for (int i = 0; i < 128; i++) {
            float u = (j < 10 ? TAU * j / 10 : TAU * i / 128) + t;
            float v = j < 10 ? TAU * (i - 64) / 256 : TAU * (j - 12) / 12;
            float x = cosine(v) * cosine(u), y = wave(v), z = cosine(v) * wave(u);
            if (y * sa + z * ca <= 0) {
                continue;
            }
            float h = y * ca - z * sa;
            keebface_px(fb, nearest(CENTER_X + r * (x * cr - h * sr)),
                     nearest(CENTER_Y + r * (x * sr + h * cr)));
        }
    }
    /* Leave a narrow gap around the front of the ring. */
    for (int pass = 0; pass < 2; pass++) {
        for (int i = 0; i < 256; i++) {
            float x = 1.45f * r * cosine(TAU * i / 256), y = .38f * r * wave(TAU * i / 256);
            if (y < 0 && x * x + y * y < r * r) {
                continue;
            }
            int a = nearest(CENTER_X + x * cr - y * sr), b = nearest(CENTER_Y + x * sr + y * cr);
            if (pass) {
                disk(fb, a, b, WIDE ? 1 : 0);
            } else {
                for (int j = -2; j <= 2; j++) {
                    keebface_clear_px(fb, a, b + j);
                }
            }
        }
    }
    disk(fb, nearest(CENTER_X + .39f * KEEBFACE_W * cosine(t - .9f)),
         nearest(CENTER_Y + .39f * KEEBFACE_H * wave(t - .9f)), WIDE ? 3 : 2);
}
