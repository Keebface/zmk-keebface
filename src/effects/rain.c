/* Rain: falling streaks with splash rings on a sill. Never repeats.
 * SPDX-License-Identifier: MIT */
#include "panim.h"

#define DROPS 13
#define SPLASHES 6
#define SILL (PANIM_H - 3)

static struct {
    uint16_t x;
    int16_t y;
    uint8_t speed;
    uint8_t len;
} drops[DROPS];

static struct {
    uint16_t x;
    uint8_t age; /* 0 = inactive */
} splashes[SPLASHES];

static void respawn(int i) {
    drops[i].x = panim_rand() % PANIM_W;
    drops[i].y = -(int16_t)(panim_rand() % PANIM_H);
    drops[i].speed = 4 + (panim_rand() % 2) * 2;
    drops[i].len = 3 + panim_rand() % 3;
}

void panim_effect_init(void) {
    for (int i = 0; i < DROPS; i++) {
        respawn(i);
        drops[i].y = panim_rand() % PANIM_H;
    }
}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    for (int i = 0; i < DROPS; i++) {
        drops[i].y += drops[i].speed;
        if (drops[i].y >= SILL) {
            for (int s = 0; s < SPLASHES; s++) {
                if (!splashes[s].age) {
                    splashes[s].x = drops[i].x;
                    splashes[s].age = 1;
                    break;
                }
            }
            respawn(i);
        }
        for (int t = 0; t < drops[i].len; t++) {
            int yy = drops[i].y - t;
            if (yy >= 0 && yy < SILL) {
                panim_px(fb, drops[i].x, yy);
            }
        }
    }
    for (int s = 0; s < SPLASHES; s++) {
        if (!splashes[s].age) {
            continue;
        }
        int r = splashes[s].age;
        /* upper half-ring on the sill */
        panim_px(fb, splashes[s].x - r, SILL - r / 2);
        panim_px(fb, splashes[s].x + r, SILL - r / 2);
        panim_px(fb, splashes[s].x - r / 2, SILL - r);
        panim_px(fb, splashes[s].x + r / 2, SILL - r);
        splashes[s].age = splashes[s].age >= 3 ? 0 : splashes[s].age + 1;
    }
    panim_line(fb, 0, SILL + 1, PANIM_W - 1, SILL + 1);
}
