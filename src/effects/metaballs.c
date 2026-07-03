/* Metaballs: three orbiting blobs fusing and splitting.
 * SPDX-License-Identifier: MIT */
#include "panim.h"

struct orbit {
    int r2;      /* ball radius squared */
    int amp;     /* orbit amplitude, pixels */
    int speed;   /* angle steps per frame */
    uint8_t ph;  /* phase offset */
    int cy;      /* orbit center y */
};

static struct orbit orbits[3];

void panim_effect_init(void) {
    orbits[0] = (struct orbit){49, PANIM_W / 4, 11, 0, PANIM_H * 2 / 5};
    orbits[1] = (struct orbit){64, PANIM_W / 3, 11, 85, PANIM_H * 3 / 5};
    orbits[2] = (struct orbit){36, PANIM_W / 4, 22, 170, PANIM_H / 2};
}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    int bx[3], by[3];
    for (int i = 0; i < 3; i++) {
        uint8_t a = (uint8_t)(frame * orbits[i].speed + orbits[i].ph);
        bx[i] = PANIM_W / 2 + orbits[i].amp * panim_sin((uint8_t)(a + 64)) / 158;
        by[i] = orbits[i].cy + orbits[i].amp * panim_sin(a) / 127;
    }
    for (int y = 0; y < PANIM_H; y++) {
        for (int x = 0; x < PANIM_W; x++) {
            int f = 0; /* fixed-point x256 */
            for (int i = 0; i < 3; i++) {
                int dx = x - bx[i], dy = y - by[i];
                int d2 = dx * dx + dy * dy + 1;
                f += orbits[i].r2 * 256 / d2;
            }
            if (f > 256) {
                panim_px(fb, x, y);
            }
        }
    }
}
