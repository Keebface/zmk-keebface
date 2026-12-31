/* Dragon fold: folding paper dragon curve.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

/* Walk the same fold sequence to measure direction, fit the bounds, then draw.
 * No array of vertices is needed. */

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    int count = WIDE ? 256 : 128;
    float turn = TAU / 4 - .18f + .32f * wave(TAU * cycle(frame));
    float angle = 0, scale = 1, ox = 0, oy = 0;
    for (int pass = 0; pass < 3; pass++) {
        float x = 0, y = 0, a = angle, left = 0, right = 0, top = 0, bottom = 0;
        for (int i = 1; i <= count; i++) {
            float nx = x + cosine(a), ny = y + wave(a);
            if (pass == 1) {
                if (nx < left) {
                    left = nx;
                }
                if (nx > right) {
                    right = nx;
                }
                if (ny < top) {
                    top = ny;
                }
                if (ny > bottom) {
                    bottom = ny;
                }
            } else if (pass == 2) {
                panim_line(fb, nearest(ox + x * scale), nearest(oy + y * scale),
                           nearest(ox + nx * scale), nearest(oy + ny * scale));
            }
            x = nx;
            y = ny;
            /* The bit above the least significant set bit determines the turn. */
            a += (i & ((i & -i) << 1)) ? turn : -turn;
        }
        if (pass == 0) {
            angle = TAU / 4 - atan2f(y, x);
        }
        if (pass == 1) {
            scale = fminf(.92f * PANIM_W / (right - left), .9f * PANIM_H / (bottom - top));
            ox = CENTER_X - (left + right) * scale / 2;
            oy = CENTER_Y - (top + bottom) * scale / 2;
        }
    }
}
