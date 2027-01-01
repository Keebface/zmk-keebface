/* Metaballs: three orbiting blobs fusing and splitting.
 * SPDX-License-Identifier: MIT */
#include "keebface.h"

struct orbit {
    int r2;      /* ball radius squared */
    int amp;     /* orbit amplitude, pixels */
    int speed;   /* angle steps per frame */
    uint8_t ph;  /* phase offset */
    int cy;      /* orbit center y */
};

static struct orbit orbits[3];

void keebface_effect_init(void) {
    orbits[0] = (struct orbit){49, KEEBFACE_W / 4, 11, 0, KEEBFACE_H * 2 / 5};
    orbits[1] = (struct orbit){64, KEEBFACE_W / 3, 11, 85, KEEBFACE_H * 3 / 5};
    orbits[2] = (struct orbit){36, KEEBFACE_W / 4, 22, 170, KEEBFACE_H / 2};
}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    int bx[3], by[3];
    for (int i = 0; i < 3; i++) {
        uint8_t a = (uint8_t)(frame * orbits[i].speed + orbits[i].ph);
        bx[i] = KEEBFACE_W / 2 + orbits[i].amp * keebface_sin((uint8_t)(a + 64)) / 158;
        by[i] = orbits[i].cy + orbits[i].amp * keebface_sin(a) / 127;
    }
    for (int y = 0; y < KEEBFACE_H; y++) {
        for (int x = 0; x < KEEBFACE_W; x++) {
            int f = 0; /* fixed-point x256 */
            for (int i = 0; i < 3; i++) {
                int dx = x - bx[i], dy = y - by[i];
                int d2 = dx * dx + dy * dy + 1;
                f += orbits[i].r2 * 256 / d2;
            }
            if (f > 256) {
                keebface_px(fb, x, y);
            }
        }
    }
}
