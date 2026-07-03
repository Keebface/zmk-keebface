/* Rule 30 cellular automaton scrolling waterfall. Never repeats.
 * SPDX-License-Identifier: MIT */
#include "panim.h"

static uint32_t rows[PANIM_H];
static int head;

static uint32_t step(uint32_t s) {
    /* wrap-around neighbors on a PANIM_W-cell ring */
    uint32_t mask = (PANIM_W >= 32) ? 0xffffffffu : ((1u << PANIM_W) - 1);
    uint32_t l = ((s << 1) | (s >> (PANIM_W - 1))) & mask;
    uint32_t r = ((s >> 1) | (s << (PANIM_W - 1))) & mask;
    return (l ^ (s | r)) & mask; /* rule 30 */
}

void panim_effect_init(void) {
    rows[0] = 1u << (PANIM_W / 2);
    for (int y = 1; y < PANIM_H; y++) {
        rows[y] = step(rows[y - 1]);
    }
    head = 0;
}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    uint32_t newest = rows[(head + PANIM_H - 1) % PANIM_H];
    rows[head] = step(newest);
    head = (head + 1) % PANIM_H;
    for (int y = 0; y < PANIM_H; y++) {
        uint32_t row = rows[(head + y) % PANIM_H];
        for (int x = 0; x < PANIM_W; x++) {
            if (row & (1u << x)) {
                panim_px(fb, x, y);
            }
        }
    }
}
