/* Gives the web tests a buffer for the firmware's canvas helpers (web/test/canvas.wasm).
 * SPDX-License-Identifier: MIT */
#include "panim.h"

static uint8_t pixels[PANIM_MAX * PANIM_MAX];

uint8_t *buffer(void) { return pixels; }
