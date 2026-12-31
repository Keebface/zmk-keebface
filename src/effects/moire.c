/* Moiré: interference between two circular gratings.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    float t = cycle(frame) * TAU;
    float vx = PANIM_W * .195f * wave(t), vy = PANIM_W * .175f * cosine(t);
    float frequency = TAU / (SCALE * 5.9f);
    for (int y = 0; y < (PANIM_H + 1) / 2; y++) {
        for (int x = 0; x < PANIM_W; x++) {
            float dx = x - CENTER_X, dy = y - CENTER_Y;
            float a = (dx - vx) * (dx - vx) + (dy - vy) * (dy - vy);
            float b = (dx + vx) * (dx + vx) + (dy + vy) * (dy + vy);
            if (cosine(sqrtf(a) * frequency) > .4f || cosine(sqrtf(b) * frequency) > .4f) {
                panim_px(fb, x, y);
                panim_px(fb, PANIM_W - 1 - x, PANIM_H - 1 - y);
            }
        }
    }
}
