/* A display design as data: what the live mode draws, and the format it travels and is stored in.
 * No Zephyr dependencies, so the web tests run the same decoder.
 *
 * Blob, version 3 (all coordinates in portrait pixels):
 *   0     version (3)
 *   1     flags: bit 0 invert the animation, bit 1 rotate the animation 180 degrees,
 *         bit 2 invert the whole screen
 *   2     effect id (position in KEEBFACE_EFFECTS), or 0xFF for no animation
 *   3..6  animation x, y, width, height
 *   7..8  milliseconds per frame, little endian
 *   9     number of widgets n
 *   10..  n times: widget id, x, y, style index
 *   then, for the image effect only: ceil(width * height / 8) bytes of pixels, row-major from
 *   the top left, most significant bit first, unused bits of the last byte zero.
 *
 * SPDX-License-Identifier: MIT */
#pragma once
#include <stddef.h>
#include <stdint.h>
#include "effects.h"
#include "widgets.h"

#define KEEBFACE_DESIGN_VERSION 3
/* Version 2 has the same layout without the whole-screen flag, so a design stored by older
 * firmware survives an update. Raise the version only when old blobs can no longer be read:
 * a new flag bit does not need it, because unknown bits are rejected anyway. */
#define KEEBFACE_DESIGN_VERSION_OLDEST 2
#define KEEBFACE_EFFECT_NONE 0xFF
#define KEEBFACE_DESIGN_HEADER 10
/* Largest blob for a screen of the given size. */
#define KEEBFACE_DESIGN_MAX(screen_w, screen_h)                                              \
    (KEEBFACE_DESIGN_HEADER + 4 * KEEBFACE_COUNT + ((screen_w) * (screen_h) + 7) / 8)

#define KEEBFACE_FRAME_MS_MIN 40
#define KEEBFACE_FRAME_MS_MAX 1000
#define KEEBFACE_EFFECT_MIN 8 /* smallest animation width and height */

enum keebface_design_error {
    KEEBFACE_DESIGN_OK,
    KEEBFACE_DESIGN_VERSION_UNKNOWN,
    KEEBFACE_DESIGN_TRUNCATED,
    KEEBFACE_DESIGN_BAD_FLAGS,
    KEEBFACE_DESIGN_BAD_EFFECT,
    KEEBFACE_DESIGN_BAD_RECTANGLE,
    KEEBFACE_DESIGN_BAD_FRAME_TIME,
    KEEBFACE_DESIGN_BAD_WIDGET,
    KEEBFACE_DESIGN_BAD_LENGTH,
    KEEBFACE_DESIGN_BAD_IMAGE,
};

/* x < 0: the widget is not shown. */
struct keebface_place {
    int16_t x, y;
    uint8_t width, height, style;
};

struct keebface_design {
    uint8_t effect, x, y, w, h;
    uint8_t invert, flip;
    uint8_t invert_screen; /* background and widgets too; `invert` then inverts back */
    uint16_t frame_ms;
    const uint8_t *image; /* inside the decoded blob; NULL unless the effect is the image */
    struct keebface_place widgets[KEEBFACE_COUNT];
};

/* Size of a widget in the given style. Returns 0, or -1 for an unknown widget or style. */
int keebface_widget_size(int id, int style, uint8_t *width, uint8_t *height);

/* Checks every field against the screen and fills `out`, which keeps pointing into `blob`.
 * Returns KEEBFACE_DESIGN_OK or the first error; `out` is undefined after an error. */
enum keebface_design_error keebface_design_decode(const uint8_t *blob, size_t len, int screen_w,
                                            int screen_h, struct keebface_design *out);

/* Writes `design` as a blob of at most KEEBFACE_DESIGN_MAX bytes and returns its size, or 0 for
 * an image design without image data (a still image built in through Kconfig). */
size_t keebface_design_encode(const struct keebface_design *design, uint8_t *out);
