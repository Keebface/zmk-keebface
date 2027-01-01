/* SPDX-License-Identifier: MIT */
#include <zephyr/kernel.h>
#include <zmk/battery.h>
#include <string.h>
#include "design.h"
#include "layout.h"
#include "widgets.h"

#if !IS_ENABLED(CONFIG_ZMK_SPLIT) || IS_ENABLED(CONFIG_ZMK_SPLIT_ROLE_CENTRAL)
#include <zmk/ble.h>
#include <zmk/hid.h>
#include <zmk/keymap.h>
#include <zmk/wpm.h>
#define CENTRAL 1
#elif IS_ENABLED(CONFIG_ZMK_SPLIT_BLE)
#include <zmk/split/bluetooth/peripheral.h>
#endif

/* The Kconfig choice enables exactly one style of a styled widget; sum its index and size.
 * Each picker pastes the style id itself: passing it on to another macro first would expand
 * style ids that are also macro names elsewhere. */
#define PICK_INDEX(widget, index, id, label, w, h)                                        \
    +(IS_ENABLED(CONFIG_ZMK_KEEBFACE_##widget##_STYLE_##id) ? index : 0)
#define PICK_W(widget, index, id, label, w, h)                                            \
    +(IS_ENABLED(CONFIG_ZMK_KEEBFACE_##widget##_STYLE_##id) ? w : 0)
#define PICK_H(widget, index, id, label, w, h)                                            \
    +(IS_ENABLED(CONFIG_ZMK_KEEBFACE_##widget##_STYLE_##id) ? h : 0)
#define STYLE(styles) (0 styles(PICK_INDEX))
#define SIZE(styles, picker, size) ((0 styles(picker)) ? (0 styles(picker)) : size)

#define CHECK(id, label, w, h, remote, styles)                                            \
    BUILD_ASSERT(CONFIG_ZMK_KEEBFACE_##id##_X == -1 ||                                      \
                 (CONFIG_ZMK_KEEBFACE_##id##_X >= 0 && CONFIG_ZMK_KEEBFACE_##id##_Y >= 0 &&     \
                  CONFIG_ZMK_KEEBFACE_##id##_X + SIZE(styles, PICK_W, w) <= KEEBFACE_SCREEN_W && \
                  CONFIG_ZMK_KEEBFACE_##id##_Y + SIZE(styles, PICK_H, h) <= KEEBFACE_SCREEN_H), \
                 label " out of bounds");
KEEBFACE_WIDGETS(CHECK)

#define POSITION(id, label, w, h, remote, styles)                                         \
    [KEEBFACE_##id] = {CONFIG_ZMK_KEEBFACE_##id##_X, CONFIG_ZMK_KEEBFACE_##id##_Y,                \
                    SIZE(styles, PICK_W, w), SIZE(styles, PICK_H, h), STYLE(styles)},
static const struct keebface_place built_in[] = {KEEBFACE_WIDGETS(POSITION)};

#ifdef CONFIG_ZMK_KEEBFACE_LIVE
static struct keebface_place positions[KEEBFACE_COUNT];

void keebface_layout_default(struct keebface_place *places) {
    memcpy(places, built_in, sizeof(built_in));
}

void keebface_layout_apply(const struct keebface_place *places) {
    memcpy(positions, places, sizeof(positions));
}
#else
#define positions built_in
#endif

static int signal_value(int id) {
    switch (id) {
#ifdef CONFIG_ZMK_BATTERY_REPORTING
    case KEEBFACE_BATTERY: return zmk_battery_state_of_charge();
#endif
#ifdef CENTRAL
#ifdef CONFIG_ZMK_BLE
    case KEEBFACE_LINK: return zmk_ble_active_profile_is_connected();
    case KEEBFACE_PROFILE: return zmk_ble_active_profile_index();
#endif
    case KEEBFACE_LAYER: return zmk_keymap_highest_layer_active();
    case KEEBFACE_MODS: return zmk_hid_get_explicit_mods();
    case KEEBFACE_GRAPH:
    case KEEBFACE_WPM:
    case KEEBFACE_CAT:
    case KEEBFACE_PUP: return zmk_wpm_get_state();
#elif IS_ENABLED(CONFIG_ZMK_SPLIT_BLE)
    case KEEBFACE_LINK: return zmk_split_bt_peripheral_is_connected();
#endif
    default: return -1;
    }
}

void keebface_layout_draw(keebface_pixel_t *pixels, keebface_pixel_t fg, keebface_pixel_t bg, uint32_t ms) {
    for (int id = 0; id < KEEBFACE_COUNT; id++) {
        const struct keebface_place p = positions[id];
        if (p.x < 0) continue;
        int value = signal_value(id);
        const char *label = NULL;
        int count = 0;
#ifdef CENTRAL
        if (id == KEEBFACE_LAYER) {
            label = zmk_keymap_layer_name(zmk_keymap_layer_index_to_id(value));
            count = ZMK_KEYMAP_LAYERS_LEN;
        }
#endif
        const uint32_t *rows = widget_draw(id, p.style, value, ms, label, count);
        for (int y = 0; y < p.height; y++) {
            for (int x = 0; x < p.width; x++) {
                int index = (p.x + x) * KEEBFACE_SCREEN_H + (KEEBFACE_SCREEN_H - 1 - p.y - y);
                pixels[index] = rows[y] & (1u << x) ? fg : bg;
            }
        }
    }
}
