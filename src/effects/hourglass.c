/* Hourglass: draining and flipping hourglass.
 * SPDX-License-Identifier: MIT */
#include "drawing.h"

/* The upper and lower halves have the same silhouette. Sample in local
 * coordinates so rotating the filled chamber never leaves pinholes. */

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    int tick = frame % 80;
    float u = tick > 60 ? (tick - 60) / 19.f : 0.f;
    float angle = TAU * .5f * u * u * (3 - 2 * u);
    float c = cosine(angle), s = wave(angle);
    float width = PANIM_W * .376f, height = fminf(PANIM_W * .69f, PANIM_H * .41f);
    float zoom = fmaxf(1.f, .83f * fabsf(c) + 1.48f * s);
    float area = (tick < 60 ? (60 - tick) / 60.f : 0.f) * .655f;
    float level = height * (area < .345f ? sqrtf(1.38f * area) : area + .345f);
    for (int y = 0; y < PANIM_H; y++) {
        for (int x = 0; x < PANIM_W; x++) {
            float dx = fabsf(((x - CENTER_X) * c + (y - CENTER_Y) * s) * zoom);
            float dy = ((y - CENTER_Y) * c - (x - CENTER_X) * s) * zoom;
            float edge = fminf(width, 1 + fabsf(dy) * width / (height * .69f));
            int rim = fabsf(dy) >= height - 1 && fabsf(dy) <= height + 2 && dx <= width;
            int wall = fabsf(dy) < height && fabsf(dx - edge) < .65f * zoom;
            int sand =
                fabsf(dy) < height - 2 && dx < edge - 2 && ((dy < 0 && -dy < level) || dy > level);
            int stream =
                tick < 60 && x == PANIM_W / 2 && dy >= 0 && dy < level && ((y + tick) % 4 < 2);
            if (rim || wall || sand || stream) {
                panim_px(fb, x, y);
            }
        }
    }
}
