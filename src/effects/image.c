/* Image: a still 1-bit bitmap decoded straight from the Kconfig hex string.
 * SPDX-License-Identifier: MIT */
#include "panim.h"

static const char data[] = CONFIG_ZMK_PANIM_IMAGE_DATA;

static int nibble(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return 0;
}

void panim_effect_init(void) {}

void panim_effect_render(struct panim_fb *fb, uint32_t frame) {
    for (int i = 0; i < PANIM_W * PANIM_H; i++) {
        /* Bit i lives in byte i / 8, i.e. hex digit i / 4, MSB first. */
        int digit = i / 4;
        if (digit < (int)sizeof(data) - 1 && nibble(data[digit]) & (8 >> i % 4)) {
            panim_px(fb, i % PANIM_W, i / PANIM_W);
        }
    }
}
