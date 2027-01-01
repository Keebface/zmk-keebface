/* Double helix: rotating strands with connecting rungs.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    float t = cycle(frame) * TAU;
    for (int y = 0; y < PANIM_H; y++) {
        float u = t + y * TAU / (.54f * PANIM_H);
        int dx = nearest(.39f * PANIM_W * cosine(u));
        int next = nearest(.39f * PANIM_W * cosine(u + TAU / (.54f * PANIM_H)));
        if (y % (WIDE ? 6 : 5) == 0) {
            panim_line(fb, PANIM_W / 2 - dx, y, PANIM_W / 2 + dx, y);
            int front = wave(u) > 0 ? dx : -dx;
            disk(fb, PANIM_W / 2 + front, y, WIDE ? 2 : 1);
            disk(fb, PANIM_W / 2 - front, y, WIDE ? 1 : 0);
        }
        for (int s = -1; s <= 1; s += 2) {
            panim_line(fb, PANIM_W / 2 + s * dx, y, PANIM_W / 2 + s * next, y + 1);
        }
    }
}
