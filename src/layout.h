/* SPDX-License-Identifier: MIT */
#pragma once
#include <zephyr/devicetree.h>
#include "panim.h"

#define PANIM_SCREEN_W DT_PROP(DT_CHOSEN(zephyr_display), height)
#define PANIM_SCREEN_H DT_PROP(DT_CHOSEN(zephyr_display), width)

#ifdef CONFIG_ZMK_PANIM_LIVE
#include "design.h"
/* Both take PANIM_COUNT places. */
void panim_layout_default(struct panim_place *places);
void panim_layout_apply(const struct panim_place *places);
#endif

void panim_layout_draw(panim_pixel_t *pixels, panim_pixel_t fg, panim_pixel_t bg, uint32_t ms);
