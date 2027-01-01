/*
 * ZMK's custom status screen, provided by this module. Do not combine it
 * with another module that also implements zmk_display_status_screen().
 * SPDX-License-Identifier: MIT
 */
#include <zmk/display/status_screen.h>
#include "keebface.h"

lv_obj_t *zmk_display_status_screen(void) {
    lv_obj_t *screen = lv_obj_create(NULL);
    keebface_create(screen);
    return screen;
}
