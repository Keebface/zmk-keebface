/* Trefoil: spinning knot with hidden crossings.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

/* Compare projected samples at crossings instead of allocating a depth buffer. */
#define POINTS 256
static struct {
#if defined(KEEBFACE_WEB) || KEEBFACE_W > 128
    int16_t x, y, z;
#else
    int8_t x, y, z;
#endif
} knot[POINTS];

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float t = cycle(frame) * TAU;
    float tilt = .49f * wave(2 * t), roll = .3f * wave(t);
    float ca = cosine(tilt), sa = wave(tilt), cb = cosine(t), sb = wave(t), cc = cosine(roll),
          sc = wave(roll);
    for (int i = 0; i < POINTS; i++) {
        float u = TAU * i / POINTS;
        float x = wave(u) + 2 * wave(2 * u), y = cosine(u) - 2 * cosine(2 * u), z = -wave(3 * u);
        float v = y * ca - z * sa, w = y * sa + z * ca;
        float h = x * cb + w * sb;
        knot[i].x = nearest(KEEBFACE_W * .144f * (h * cc - v * sc));
        knot[i].y = nearest(KEEBFACE_W * .225f * (v * cc + h * sc));
        knot[i].z = nearest(32 * (w * cb - x * sb));
    }
    int gap = WIDE ? 7 : 4;
    for (int i = 0; i < POINTS; i++) {
        int j;
        for (j = 0; j < POINTS; j++) {
            if (knot[j].z - knot[i].z < 18) {
                continue;
            }
            int dx = knot[j].x - knot[i].x, dy = knot[j].y - knot[i].y;
            if (dx * dx + dy * dy < gap * gap) {
                break;
            }
        }
        if (j == POINTS) {
            disk(fb, KEEBFACE_W / 2 + knot[i].x, KEEBFACE_H / 2 + knot[i].y, WIDE ? 3 : 1);
        }
    }
    for (int s = -1; s <= 1; s += 2) {
        int y = nearest(CENTER_Y + s * .4f * KEEBFACE_H);
        int pulse = nearest(1.5f + 1.5f * cosine(2 * t));
        for (int k = -3; k <= 3; k++) {
            disk(fb, nearest(CENTER_X + 3 * SCALE * k), y, k == pulse || k == -pulse);
        }
    }
}
