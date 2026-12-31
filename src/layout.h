/* SPDX-License-Identifier: MIT */
#pragma once
#include <zephyr/devicetree.h>
#include "panim.h"

#define PANIM_SCREEN_W DT_PROP(DT_CHOSEN(zephyr_display), height)
#define PANIM_SCREEN_H DT_PROP(DT_CHOSEN(zephyr_display), width)

void panim_layout_draw(panim_pixel_t *pixels, panim_pixel_t fg, panim_pixel_t bg, uint32_t ms);
