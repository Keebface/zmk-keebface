/* Moiré: interference between two circular gratings.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float t = cycle(frame) * TAU;
    float vx = KEEBFACE_W * .195f * wave(t), vy = KEEBFACE_W * .175f * cosine(t);
    float frequency = TAU / (SCALE * 5.9f);
    for (int y = 0; y < (KEEBFACE_H + 1) / 2; y++) {
        for (int x = 0; x < KEEBFACE_W; x++) {
            float dx = x - CENTER_X, dy = y - CENTER_Y;
            float a = (dx - vx) * (dx - vx) + (dy - vy) * (dy - vy);
            float b = (dx + vx) * (dx + vx) + (dy + vy) * (dy + vy);
            if (cosine(sqrtf(a) * frequency) > .4f || cosine(sqrtf(b) * frequency) > .4f) {
                keebface_px(fb, x, y);
                keebface_px(fb, KEEBFACE_W - 1 - x, KEEBFACE_H - 1 - y);
            }
        }
    }
}
