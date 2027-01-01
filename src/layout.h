/* SPDX-License-Identifier: MIT */
#pragma once
#include <zephyr/devicetree.h>
#include "keebface.h"

#define KEEBFACE_SCREEN_W DT_PROP(DT_CHOSEN(zephyr_display), height)
#define KEEBFACE_SCREEN_H DT_PROP(DT_CHOSEN(zephyr_display), width)

#ifdef CONFIG_ZMK_KEEBFACE_LIVE
#include "design.h"
/* Both take KEEBFACE_COUNT places. */
void keebface_layout_default(struct keebface_place *places);
void keebface_layout_apply(const struct keebface_place *places);
#endif

void keebface_layout_draw(keebface_pixel_t *pixels, keebface_pixel_t fg, keebface_pixel_t bg, uint32_t ms);
