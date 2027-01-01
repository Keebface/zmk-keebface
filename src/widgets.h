/* SPDX-License-Identifier: MIT */
#pragma once
#include <stdint.h>

/* Id, label, portrait width, height, needs central state, styles. Keep draw order stable.
 * A styled widget's width and height equal its first (default) style's size. */
#define PANIM_WIDGETS(X)                                     \
    X(BATTERY, "Battery", 30, 10, 0, PANIM_BATTERY_STYLES)   \
    X(LINK, "Bluetooth", 12, 14, 0, PANIM_NO_STYLES)         \
    X(LAYER, "Layer", 30, 12, 1, PANIM_LAYER_STYLES)         \
    X(PROFILE, "BT profile", 14, 12, 1, PANIM_PROFILE_STYLES) \
    X(WPM, "Typing speed", 32, 10, 1, PANIM_NO_STYLES)       \
    X(GRAPH, "WPM graph", 32, 16, 1, PANIM_NO_STYLES)        \
    X(MODS, "Modifiers", 31, 9, 1, PANIM_NO_STYLES)          \
    X(PUP, "Pixel pup", 30, 24, 1, PANIM_NO_STYLES)          \
    X(CAT, "Drum cat", 30, 24, 1, PANIM_NO_STYLES)

/* Widget, index, style id, label, portrait width, height. Index 0 is the default.
 * Kconfig selects one per widget as CONFIG_ZMK_PANIM_<WIDGET>_STYLE_<ID>. */
#define PANIM_NO_STYLES(S)
#define PANIM_BATTERY_STYLES(S)                              \
    S(BATTERY, 0, PERCENT, "With percentage", 30, 10)        \
    S(BATTERY, 1, ICON, "Icon only", 16, 10)
#define PANIM_LAYER_STYLES(S)                                \
    S(LAYER, 0, NUMBER, "Number", 30, 12)                    \
    S(LAYER, 1, DOTS, "Dots", 29, 11)                        \
    S(LAYER, 2, NAME, "Name", 30, 12)
#define PANIM_PROFILE_STYLES(S)                              \
    S(PROFILE, 0, NUMBER, "Number", 14, 12)                  \
    S(PROFILE, 1, DOTS, "Dots", 27, 7)

/* Layers shown by the dots style; the name style shows at most this many characters. */
#define PANIM_MAX_DOTS 10
#define PANIM_LABEL_MAX 23

#define WIDGET_ENUM(id, label, w, h, remote, styles) PANIM_##id,
enum panim_widget { PANIM_WIDGETS(WIDGET_ENUM) PANIM_COUNT };
#undef WIDGET_ENUM

#define STYLE_ENUM(widget, index, id, label, w, h) PANIM_##widget##_STYLE_##id = index,
enum panim_style {
    PANIM_BATTERY_STYLES(STYLE_ENUM) PANIM_LAYER_STYLES(STYLE_ENUM) PANIM_PROFILE_STYLES(STYLE_ENUM)
};
#undef STYLE_ENUM

/* One bit per pixel, bit x of row y. The next call reuses the buffer.
 * value < 0 means the signal is not available on this half.
 * label (layer name, may be NULL) and count (number of layers) are used by the layer widget. */
const uint32_t *widget_draw(int id, int style, int value, uint32_t ms, const char *label,
                            int count);
