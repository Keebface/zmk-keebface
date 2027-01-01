/* Monochrome status widgets shared by ZMK and the designer. SPDX-License-Identifier: MIT */
#include "widgets.h"
#include <string.h>

#define WIDGET_SIZE(id, label, w, h, remote, styles) enum { SIZE_##id##_W = w, SIZE_##id##_H = h };
KEEBFACE_WIDGETS(WIDGET_SIZE)
#define DEFAULT_SIZE(widget, index, id, label, w, h)                                     \
    _Static_assert(index || (w == SIZE_##widget##_W && h == SIZE_##widget##_H),           \
                   #widget " size must equal its default style");
KEEBFACE_BATTERY_STYLES(DEFAULT_SIZE)
KEEBFACE_LAYER_STYLES(DEFAULT_SIZE)
KEEBFACE_PROFILE_STYLES(DEFAULT_SIZE)

static uint32_t rows[24];
static uint8_t history[16];
static uint32_t last_sample;

/* 3 x 5 glyphs, most significant row first. */
static const uint16_t digits[] = {
    075557, 026227, 071747, 071717, 055711, 074717, 074757, 071111, 075757, 075717
};

static void rect(int x, int y, int w, int h) {
    for (int i = y; i < y + h; i++) rows[i] |= ((1u << w) - 1) << x;
}

static void stretched(int x, int y, uint16_t bits, int wide, int tall) {
    for (int i = 0; i < 15; i++) {
        if (bits & (1 << (14 - i))) rect(x + i % 3 * wide, y + i / 3 * tall, wide, tall);
    }
}

static void glyph(int x, int y, uint16_t bits, int scale) {
    stretched(x, y, bits, scale, scale);
}

static void number(int value, int y, int scale, int right) {
    do {
        right -= 4 * scale;
        glyph(right, y, digits[value % 10], scale);
        value /= 10;
    } while (value > 0);
}

/* Original 3 x 5 letters, most significant row first, left column in the high bit. */
static const uint16_t letters[] = {
    025755, 065656, 074447, 065556, 074647, 074644, 074557, 055755, 072227, 011157, 055655, 044447, 057755,
    065555, 025552, 065644, 025573, 065655, 034216, 072222, 055557, 055552, 055575, 055255, 055222, 071247,
};
static const char marks[] = "-_.:/+!?'";
static const uint16_t mark_glyphs[] = {000700, 000007, 000002, 002020, 011244, 002720, 022202, 061202, 022000};

static uint16_t character(char c) {
    if (c >= 'a' && c <= 'z') c -= 'a' - 'A';
    if (c >= 'A' && c <= 'Z') return letters[c - 'A'];
    if (c >= '0' && c <= '9') return digits[c - '0'];
    const char *mark = c ? strchr(marks, c) : NULL;
    return mark ? mark_glyphs[mark - marks] : 0;
}

/* Always ten pixels tall: up to four characters at double width, otherwise up to seven narrow. */
static void text(const char *label) {
    int length = strlen(label);
    int wide = length <= 4 ? 2 : 1;
    if (length > 7) length = 7;
    for (int i = 0; i < length; i++) stretched(i * 4 * wide, 1, character(label[i]), wide, 2);
}

/* 5 x 5 round dots, two rows of five; the active layer's dot is filled. */
static void dots(int active, int count) {
    if (count > KEEBFACE_MAX_DOTS) count = KEEBFACE_MAX_DOTS;
    for (int i = 0; i < count; i++) {
        int x = i % 5 * 6, y = count > 5 ? i / 5 * 6 : 3;
        rect(x + 1, y, 3, 1);
        rect(x + 1, y + 4, 3, 1);
        rect(x, y + 1, 1, 3);
        rect(x + 4, y + 1, 1, 3);
        if (i == active) rect(x + 1, y + 1, 3, 3);
    }
}

/* Original sprites. A raised paw and a wagging tail respond to typing speed. */
static void pet(int cat, int speed, uint32_t ms) {
    int beat = (ms / (speed > 50 ? 160 : speed ? 300 : 750)) % 2;
    int y = 2 + beat;
    if (cat) {
        for (int i = 0; i < 5; i++) {
            rect(6, y + i, 1 + i, 1);
            rect(23 - i, y + i, i + 1, 1);
        }
    } else {
        rect(4, y + 3, 5, 8);
        rect(21, y + 3, 5, 8);
        rect(5, y + 2, 4, 1);
        rect(21, y + 2, 4, 1);
        rect(1 + beat, y + 13, 2, 4);
        rect(3, y + 16, 3, 2);
    }
    rect(9, y + 2, 12, 1);
    for (int x = 6; x <= 23; x += 17) rect(x, y + 4, 1, 8);
    rect(7, y + 12, 16, 1);
    rect(10, y + 6, 2, 3);
    rect(18, y + 6, 2, 3);
    rect(14, y + 9, 2, 1);
    rect(13, y + 10, 1, 1);
    rect(16, y + 10, 1, 1);
    for (int i = 0; i < 2; i++) {
        int x = 6 + 13 * i;
        int paw = (speed && beat == i) ? 16 : 19;
        rect(x + 2, y + 13, 1, paw - y - 12);
        rect(x, paw, 5, 2);
        if (cat) {
            rect(x - 4, y + 10, 5, 1);
            rect(x + 1, y + 8, 1, 1);
        }
    }
    rect(2, 22, 26, 1);
    if (cat) {
        rect(2, 20, 1, 2);
        rect(27, 20, 1, 2);
        for (int x = 4; x < 27; x += 4) rect(x, 20, 2, 1);
    }
}

const uint32_t *widget_draw(int id, int style, int value, uint32_t ms, const char *label,
                            int count) {
    memset(rows, 0, sizeof(rows));
    if (value < 0) { /* Remote signal absent. */
        rect(2, 2, 3, 1);
        rect(7, 2, 3, 1);
        return rows;
    }
    if (value > 255) value = 255;
    switch (id) {
    case KEEBFACE_BATTERY:
        if (value > 100) value = 100;
        rect(0, 1, 14, 1);
        rect(0, 8, 14, 1);
        rect(0, 2, 1, 6);
        rect(13, 2, 1, 6);
        rect(14, 3, 2, 4);
        rect(2, 3, value / 10, 4);
        if (style == KEEBFACE_BATTERY_STYLE_PERCENT) number(value, 3, 1, 31);
        break;
    case KEEBFACE_LINK:
        rect(4, 0, 1, 13);
        for (int i = 0; i <= 3; i++) {
            rect(4 + i, i, 1, 1);
            rect(4 + i, 12 - i, 1, 1);
        }
        for (int i = 0; i <= 6; i++) {
            rect(1 + i, 3 + i, 1, 1);
            rect(1 + i, 9 - i, 1, 1);
        }
        if (value) rect(9, 5, 3, 3);
        break;
    case KEEBFACE_LAYER:
        if (style == KEEBFACE_LAYER_STYLE_DOTS) {
            dots(value, count);
            break;
        }
        if (style == KEEBFACE_LAYER_STYLE_NAME && label && label[0]) {
            text(label);
            break;
        }
        glyph(0, 1, 044447, 2);
        number(value % 100, 1, 2, 30);
        rect(9, 9, 3, 2);
        break;
    case KEEBFACE_PROFILE:
        if (style == KEEBFACE_PROFILE_STYLE_DOTS) {
            for (int i = 0; i < 5; i++) rect(i * 6, value == i ? 0 : 2, 3, value == i ? 7 : 3);
            break;
        }
        glyph(0, 1, 065644, 2); /* P and the profile, counted from 1 */
        glyph(8, 1, digits[(value + 1) % 10], 2);
        break;
    case KEEBFACE_WPM: {
        /* Up to three digits, one pixel apart, then "WPM" on their baseline. */
        int right = 21;
        do {
            right -= 7;
            glyph(right, 0, digits[value % 10], 2);
            value /= 10;
        } while (value > 0);
        glyph(21, 5, 055575, 1);
        glyph(25, 5, 075744, 1);
        glyph(29, 5, 057755, 1);
        break;
    }
    case KEEBFACE_GRAPH:
        if (ms - last_sample >= 500) {
            memmove(history, history + 1, sizeof(history) - 1);
            history[15] = value > 120 ? 16 : 1 + value / 8;
            last_sample = ms;
        }
        for (int i = 0; i < 16; i++) {
            int h = history[i] ? history[i] : 1;
            rect(i * 2, 16 - h, 1, h);
        }
        break;
    case KEEBFACE_MODS: {
        static const uint16_t letters[] = {074447, 074717, 025755, 074557};
        for (int i = 0; i < 4; i++) {
            glyph(2 + 8 * i, 1, letters[i], 1);
            if ((value | value >> 4) & (1 << i)) rect(8 * i, 7, 7, 2);
        }
        break;
    }
    case KEEBFACE_PUP:
    case KEEBFACE_CAT:
        pet(id == KEEBFACE_CAT, value, ms);
        break;
    }
    return rows;
}

#ifdef KEEBFACE_WEB
/* WebAssembly API: one instance per canvas, so this state belongs to one widget. */
static uint8_t styles[KEEBFACE_COUNT];
static char layer_name[KEEBFACE_LABEL_MAX + 1];
static int layer_count = 4;

void style(int id, int index) {
    if ((unsigned)id < KEEBFACE_COUNT) styles[id] = index;
}

/* Buffer for a NUL-terminated layer name written by the page. */
char *label(void) { return layer_name; }

void layers(int count) { layer_count = count; }

const uint32_t *widget(int id, int value, uint32_t ms) {
    layer_name[KEEBFACE_LABEL_MAX] = 0;
    return widget_draw(id, (unsigned)id < KEEBFACE_COUNT ? styles[id] : 0, value, ms, layer_name,
                       layer_count);
}
#endif
