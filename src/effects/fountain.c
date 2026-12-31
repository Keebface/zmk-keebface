/* Fountain: parabolic water jets.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

#define JETS 36
static uint16_t rise[JETS], spread[JETS];

void panim_effect_init(void) {
    for (int i = 0; i < JETS; i++) {
        rise[i] = PANIM_H * 53 / 100 + panim_rand() % (1 + PANIM_H * 35 / 100);
        spread[i] = PANIM_W * 11 / 100 + panim_rand() % (1 + PANIM_W * 39 / 100);
    }
}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    for (int i = 0; i < JETS; i++) {
        float v = fraction(i / (float)JETS + cycle(frame));
        for (int j = 0; j < 3; j++) {
            float p = v - j * .005f;
            if (p < 0) {
                break;
            }
            int x = nearest(CENTER_X + (i % 2 ? 1 : -1) * p * spread[i]);
            int y = nearest(.934f * PANIM_H - 4 * rise[i] * p * (1 - p));
            disk(fb, x, y, !j && WIDE);
        }
    }
    ellipse(fb, PANIM_W / 2, PANIM_H * 94 / 100, PANIM_W * 37 / 100, PANIM_H * 33 / 1000);
}
