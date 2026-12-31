/* Sunflower: golden-angle seed spiral.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    int count = WIDE ? 233 : 127;
    float f = cycle(frame);
    for (int i = -13; i < count; i++) {
        float seed = i + 13 * f;
        if (seed < 0 || seed > count) {
            continue;
        }
        float a = 2.39996323f * seed - 5 * TAU * f + .32f * wave(6 * seed / count - 2 * TAU * f);
        float r = sqrtf(seed / count);
        disk(fb, nearest(CENTER_X + .44f * PANIM_W * r * cosine(a)),
             nearest(CENTER_Y + .446f * PANIM_H * r * wave(a)), r * SCALE > 1.18f);
    }
}
