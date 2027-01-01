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
    +(IS_ENABLED(CONFIG_ZMK_PANIM_##widget##_STYLE_##id) ? index : 0)
#define PICK_W(widget, index, id, label, w, h)                                            \
    +(IS_ENABLED(CONFIG_ZMK_PANIM_##widget##_STYLE_##id) ? w : 0)
#define PICK_H(widget, index, id, label, w, h)                                            \
    +(IS_ENABLED(CONFIG_ZMK_PANIM_##widget##_STYLE_##id) ? h : 0)
#define STYLE(styles) (0 styles(PICK_INDEX))
#define SIZE(styles, picker, size) ((0 styles(picker)) ? (0 styles(picker)) : size)

#define CHECK(id, label, w, h, remote, styles)                                            \
    BUILD_ASSERT(CONFIG_ZMK_PANIM_##id##_X == -1 ||                                      \
                 (CONFIG_ZMK_PANIM_##id##_X >= 0 && CONFIG_ZMK_PANIM_##id##_Y >= 0 &&     \
                  CONFIG_ZMK_PANIM_##id##_X + SIZE(styles, PICK_W, w) <= PANIM_SCREEN_W && \
                  CONFIG_ZMK_PANIM_##id##_Y + SIZE(styles, PICK_H, h) <= PANIM_SCREEN_H), \
                 label " out of bounds");
PANIM_WIDGETS(CHECK)

#define POSITION(id, label, w, h, remote, styles)                                         \
    [PANIM_##id] = {CONFIG_ZMK_PANIM_##id##_X, CONFIG_ZMK_PANIM_##id##_Y,                \
                    SIZE(styles, PICK_W, w), SIZE(styles, PICK_H, h), STYLE(styles)},
static const struct panim_place built_in[] = {PANIM_WIDGETS(POSITION)};

#ifdef CONFIG_ZMK_PANIM_LIVE
static struct panim_place positions[PANIM_COUNT];

void panim_layout_default(struct panim_place *places) {
    memcpy(places, built_in, sizeof(built_in));
}

void panim_layout_apply(const struct panim_place *places) {
    memcpy(positions, places, sizeof(positions));
}
#else
#define positions built_in
#endif

static int signal_value(int id) {
    switch (id) {
#ifdef CONFIG_ZMK_BATTERY_REPORTING
    case PANIM_BATTERY: return zmk_battery_state_of_charge();
#endif
#ifdef CENTRAL
#ifdef CONFIG_ZMK_BLE
    case PANIM_LINK: return zmk_ble_active_profile_is_connected();
    case PANIM_PROFILE: return zmk_ble_active_profile_index();
#endif
    case PANIM_LAYER: return zmk_keymap_highest_layer_active();
    case PANIM_MODS: return zmk_hid_get_explicit_mods();
    case PANIM_GRAPH:
    case PANIM_WPM:
    case PANIM_CAT:
    case PANIM_PUP: return zmk_wpm_get_state();
#elif IS_ENABLED(CONFIG_ZMK_SPLIT_BLE)
    case PANIM_LINK: return zmk_split_bt_peripheral_is_connected();
#endif
    default: return -1;
    }
}

void panim_layout_draw(panim_pixel_t *pixels, panim_pixel_t fg, panim_pixel_t bg, uint32_t ms) {
    for (int id = 0; id < PANIM_COUNT; id++) {
        const struct panim_place p = positions[id];
        if (p.x < 0) continue;
        int value = signal_value(id);
        const char *label = NULL;
        int count = 0;
#ifdef CENTRAL
        if (id == PANIM_LAYER) {
            label = zmk_keymap_layer_name(zmk_keymap_layer_index_to_id(value));
            count = ZMK_KEYMAP_LAYERS_LEN;
        }
#endif
        const uint32_t *rows = widget_draw(id, p.style, value, ms, label, count);
        for (int y = 0; y < p.height; y++) {
            for (int x = 0; x < p.width; x++) {
                int index = (p.x + x) * PANIM_SCREEN_H + (PANIM_SCREEN_H - 1 - p.y - y);
                pixels[index] = rows[y] & (1u << x) ? fg : bg;
            }
        }
    }
}
