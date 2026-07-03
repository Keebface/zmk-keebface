/*
 * Standalone mode: this module provides ZMK's custom status screen,
 * showing only the animation. Do not combine with another module that
 * also implements zmk_display_status_screen() (e.g. zmk-nice-oled).
 * SPDX-License-Identifier: MIT
 */
#include <zmk/display/status_screen.h>
#include "panim.h"

lv_obj_t *zmk_display_status_screen(void) {
    lv_obj_t *screen = lv_obj_create(NULL);
    panim_create(screen);
    return screen;
}
