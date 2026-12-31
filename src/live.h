/* Live mode: the design comes from ZMK Display Designer over USB, or from flash.
 * SPDX-License-Identifier: MIT */
#pragma once
#include <stdbool.h>
#include "design.h"

/* Starts listening on the USB serial port. Call once, from the display thread. */
void panim_live_start(void);

/* True when a new design arrived since the last call; fills `design`, which stays valid until
 * the next call that returns true. Call from the display thread only. */
bool panim_live_take(struct panim_design *design);

/* The design built into the firmware through Kconfig (implemented by panim.c). */
void panim_default_design(struct panim_design *design);
