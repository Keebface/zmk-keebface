/* Shared geometry for procedural effects. All distances are portrait pixels.
 * SPDX-License-Identifier: MIT */
#pragma once
#include <math.h>
#include "keebface.h"

#define TAU 6.28318530718f
#define CENTER_X ((KEEBFACE_W - 1) * .5f)
#define CENTER_Y ((KEEBFACE_H - 1) * .5f)
#define WIDE (KEEBFACE_W > 40)
#define SCALE (WIDE ? 1.75f : 1.f)

/* Bound the phase before converting to float so motion stays smooth after days of uptime. */
static inline float cycle(uint32_t frame) {
    return (frame % 80) / 80.f;
}

static inline int nearest(float x) {
    return (int)(x < 0.f ? x - .5f : x + .5f);
}

/* Reuse the framework's sine table for angles in radians. */
static inline float wave(float angle) {
    return keebface_sin(nearest(angle * (256.f / TAU))) / 127.f;
}
static inline float cosine(float angle) {
    return wave(angle + TAU / 4);
}

static inline float fraction(float value) {
    return value - (int)value;
}

static inline void disk(struct keebface_fb *fb, int x, int y, int radius) {
    for (int j = -radius; j <= radius; j++) {
        for (int i = -radius; i <= radius; i++) {
            if (i * i + j * j <= radius * radius) {
                keebface_px(fb, x + i, y + j);
            }
        }
    }
}

static inline void ellipse(struct keebface_fb *fb, int x, int y, int rx, int ry) {
    int px = x + rx, py = y;
    for (int i = 1; i <= 128; i++) {
        int nx = x + nearest(rx * keebface_sin(2 * i + 64) / 127.f);
        int ny = y + nearest(ry * keebface_sin(2 * i) / 127.f);
        keebface_line(fb, px, py, nx, ny);
        px = nx;
        py = ny;
    }
}

static inline void sky(struct keebface_fb *fb, float t, int height) {
    for (int i = 0; i < 20; i++) {
        float intensity = cosine(2 * t + 10 * i);
        if (intensity > -.91f) {
            int x = (37 * i + 9) % KEEBFACE_W, y = (i * i * 13 + 17 * i + 2) % height;
            disk(fb, x, y, intensity > .86f && i % 3 == 0);
        }
    }
}
