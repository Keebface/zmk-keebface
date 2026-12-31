/* Rule 30 cellular automaton scrolling waterfall. Never repeats.
 * SPDX-License-Identifier: MIT */
#include "panim.h"

/* Keep the history bit-packed, including on screens wider than a machine word. */
#define ROW_BYTES ((PANIM_CAPACITY(PANIM_W) + 7) / 8)
static uint8_t rows[PANIM_CAPACITY(PANIM_H)][ROW_BYTES];
static int head;

static int cell(const uint8_t *row, int x) {
    return (row[x / 8] >> (x % 8)) & 1;
}

static void step(uint8_t *out, const uint8_t *in) {
    int left = cell(in, PANIM_W - 1), mid = cell(in, 0);
    for (int x = 0; x < PANIM_W; x++) {
        int right = cell(in, (x + 1) % PANIM_W);
        if (x % 8 == 0) out[x / 8] = 0;
        out[x / 8] |= (left ^ (mid | right)) << (x % 8);
        left = mid;
        mid = right;
    }
}

void panim_effect_init(void) {
    for (int i = 0; i < ROW_BYTES; i++) rows[0][i] = 0;
    rows[0][PANIM_W / 16] = 1 << ((PANIM_W / 2) % 8);
    for (int y = 1; y < PANIM_H; y++) step(rows[y], rows[y - 1]);
    head = 0;
}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    step(rows[head], rows[(head + PANIM_H - 1) % PANIM_H]);
    head = (head + 1) % PANIM_H;
    for (int y = 0; y < PANIM_H; y++) {
        const uint8_t *row = rows[(head + y) % PANIM_H];
        for (int x = 0; x < PANIM_W; x++) {
            if (cell(row, x)) panim_px(fb, x, y);
        }
    }
}
