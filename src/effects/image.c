/* Image: a still 1-bit bitmap decoded straight from the Kconfig hex string, or in live mode
 * taken as bytes from the design.
 * SPDX-License-Identifier: MIT */
#include <stddef.h>
#include "keebface.h"

#ifdef CONFIG_ZMK_KEEBFACE_IMAGE_DATA
static const char data[] = CONFIG_ZMK_KEEBFACE_IMAGE_DATA;
#else
static const char data[] = "";
#endif

#ifdef CONFIG_ZMK_KEEBFACE_LIVE
const uint8_t *keebface_image; /* NULL: use the Kconfig image */
#else
#define keebface_image ((const uint8_t *)NULL)
#endif

static int nibble(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return 0;
}

void keebface_effect_init(void) {}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    for (int i = 0; i < KEEBFACE_W * KEEBFACE_H; i++) {
        /* Bit i lives in byte i / 8, i.e. hex digit i / 4, MSB first. */
        int digit = i / 4;
        if (keebface_image ? keebface_image[i / 8] & (0x80 >> i % 8)
                        : digit < (int)sizeof(data) - 1 && nibble(data[digit]) & (8 >> i % 4)) {
            keebface_px(fb, i % KEEBFACE_W, i / KEEBFACE_W);
        }
    }
}
