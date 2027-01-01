/* Gives the web tests a buffer for the firmware's canvas helpers (web/test/canvas.wasm).
 * SPDX-License-Identifier: MIT */
#include "keebface.h"

static uint8_t pixels[KEEBFACE_MAX * KEEBFACE_MAX];

uint8_t *buffer(void) { return pixels; }
