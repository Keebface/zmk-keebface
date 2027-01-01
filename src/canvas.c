/* Whole-canvas helpers, shared with the web tests (web/test/canvas.wasm).
 * SPDX-License-Identifier: MIT */
#include <string.h>
#include "keebface.h"

void keebface_fill_area(uint8_t *buf, int rows_h, int left, int top, int w, int h, uint8_t color) {
    /* Portrait column x is landscape row left + x; portrait rows top..top + h - 1 are one run
     * of that row, in reverse order, which does not matter for a fill. */
    for (int x = 0; x < w; x++) {
        memset(buf + (left + x) * rows_h + (rows_h - top - h), color, h);
    }
}

uint32_t keebface_hash(const uint8_t *buf, size_t len) {
    /* FxHash over 32-bit words. Each step (rotate, xor, multiply by an odd number) is
     * reversible, so a change within one word always changes the result; the rotation lets
     * high bits reach the low ones, so changes in several words rarely cancel out. */
    uint32_t hash = 0, word;
    size_t i = 0;
    for (; i + 4 <= len; i += 4) {
        memcpy(&word, buf + i, 4);
        hash = ((hash << 5 | hash >> 27) ^ word) * 0x9E3779B9u;
    }
    for (; i < len; i++) {
        hash = ((hash << 5 | hash >> 27) ^ buf[i]) * 0x9E3779B9u;
    }
    return hash;
}
