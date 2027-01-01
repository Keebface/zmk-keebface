/* Matrix rain: glyph columns falling at different speeds. Never repeats.
 * Glyphs are 3x5 random patterns in a 4x6 cell grid.
 * SPDX-License-Identifier: MIT */
#include "panim.h"

#define COLS (PANIM_W / 4)
#define ROWS (PANIM_H / 6)

static struct {
    int8_t head;      /* glyph-row of the stream head, may run past ROWS */
    uint8_t trail;    /* stream length in glyphs */
    uint8_t period;   /* frames per one-row advance */
    uint16_t glyph[PANIM_CAPACITY(PANIM_H) / 6];
} cols[PANIM_CAPACITY(PANIM_W) / 4];

static void respawn(int c) {
    cols[c].head = -(int8_t)(panim_rand() % 6);
    cols[c].trail = 4 + panim_rand() % 5;
    cols[c].period = 1 + panim_rand() % 2;
}

void panim_effect_init(void) {
    for (int c = 0; c < COLS; c++) {
        respawn(c);
        cols[c].head = panim_rand() % ROWS;
        for (int r = 0; r < ROWS; r++) {
            cols[c].glyph[r] = panim_rand();
        }
    }
}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    for (int c = 0; c < COLS; c++) {
        if (frame % cols[c].period == 0) {
            cols[c].head++;
            if (cols[c].head >= 0 && cols[c].head < ROWS) {
                cols[c].glyph[cols[c].head] = panim_rand();
            }
            if (cols[c].head - cols[c].trail > ROWS) {
                respawn(c);
            }
        }
        for (int t = 0; t < cols[c].trail; t++) {
            int r = cols[c].head - t;
            if (r < 0 || r >= ROWS) {
                continue;
            }
            uint16_t g = cols[c].glyph[r];
            for (int b = 0; b < 15; b++) {
                if (g & (1u << b)) {
                    panim_px(fb, 1 + c * 4 + b % 3, r * 6 + b / 3);
                }
            }
        }
    }
}
