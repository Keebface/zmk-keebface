/* Starfield: three parallax layers streaming down the strip. Never repeats.
 * SPDX-License-Identifier: MIT */
#include "panim.h"

#define STARS 42

static struct {
    uint16_t x;
    int16_t y;
    uint8_t speed; /* 1..3 px per frame; streak length = 2 * speed */
} stars[STARS];

void panim_effect_init(void) {
    for (int i = 0; i < STARS; i++) {
        stars[i].x = panim_rand() % PANIM_W;
        stars[i].y = panim_rand() % PANIM_H;
        stars[i].speed = 1 + i % 3;
    }
}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    for (int i = 0; i < STARS; i++) {
        stars[i].y += stars[i].speed;
        if (stars[i].y - 2 * stars[i].speed > PANIM_H) {
            stars[i].y = 0;
            stars[i].x = panim_rand() % PANIM_W;
        }
        for (int t = 0; t < 2 * stars[i].speed; t++) {
            panim_px(fb, stars[i].x, stars[i].y - t);
        }
    }
}
