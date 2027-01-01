/* Double helix: rotating strands with connecting rungs.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float t = cycle(frame) * TAU;
    for (int y = 0; y < KEEBFACE_H; y++) {
        float u = t + y * TAU / (.54f * KEEBFACE_H);
        int dx = nearest(.39f * KEEBFACE_W * cosine(u));
        int next = nearest(.39f * KEEBFACE_W * cosine(u + TAU / (.54f * KEEBFACE_H)));
        if (y % (WIDE ? 6 : 5) == 0) {
            keebface_line(fb, KEEBFACE_W / 2 - dx, y, KEEBFACE_W / 2 + dx, y);
            int front = wave(u) > 0 ? dx : -dx;
            disk(fb, KEEBFACE_W / 2 + front, y, WIDE ? 2 : 1);
            disk(fb, KEEBFACE_W / 2 - front, y, WIDE ? 1 : 0);
        }
        for (int s = -1; s <= 1; s += 2) {
            keebface_line(fb, KEEBFACE_W / 2 + s * dx, y, KEEBFACE_W / 2 + s * next, y + 1);
        }
    }
}
