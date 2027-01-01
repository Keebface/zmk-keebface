/* Geometry shared with the web preview. SPDX-License-Identifier: MIT */
#include <stdlib.h>
#include "keebface.h"

void keebface_line(struct keebface_fb *f, int x0, int y0, int x1, int y1) {
    int dx = abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    int dy = -abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    int err = dx + dy;
    while (1) {
        keebface_px(f, x0, y0);
        if (x0 == x1 && y0 == y1) {
            break;
        }
        int e2 = 2 * err;
        if (e2 >= dy) {
            err += dy;
            x0 += sx;
        }
        if (e2 <= dx) {
            err += dx;
            y0 += sy;
        }
    }
}

/* quarter-wave sine table, amplitude 127 */
static const int8_t sin_q[65] = {
    0,   3,   6,   9,   12,  16,  19,  22,  25,  28,  31,  34,  37,  40,  43,  46, 49,
    51,  54,  57,  60,  63,  65,  68,  71,  73,  76,  78,  81,  83,  85,  88,  90, 92,
    94,  96,  98,  100, 102, 104, 106, 107, 109, 111, 112, 113, 115, 116, 117, 118,
    120, 121, 122, 122, 123, 124, 125, 125, 126, 126, 126, 127, 127, 127, 127};

int8_t keebface_sin(uint8_t a) {
    if (a < 64) {
        return sin_q[a];
    }
    if (a < 128) {
        return sin_q[128 - a];
    }
    if (a < 192) {
        return -sin_q[a - 128];
    }
    return -sin_q[256 - a];
}

static uint32_t rng_state = 0x12345678;

void keebface_seed(uint32_t seed) { rng_state = seed | 1; }

uint32_t keebface_rand(void) {
    rng_state ^= rng_state << 13;
    rng_state ^= rng_state >> 17;
    rng_state ^= rng_state << 5;
    return rng_state;
}
