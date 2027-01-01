/* Live mode: the design comes from Keebface Studio, from the central half, or from flash.
 * SPDX-License-Identifier: MIT */
#pragma once
#include <stdbool.h>
#include "design.h"
#include "layout.h"

#define PANIM_LIVE_BLOB_MAX PANIM_DESIGN_MAX(PANIM_SCREEN_W, PANIM_SCREEN_H)

struct k_work_q;
/* The work queue for everything slow in live mode (live.c explains why). */
extern struct k_work_q panim_live_queue;
/* Scratch space for work on panim_live_queue, which runs one item at a time: a blob, or a frame
 * that carries a status byte and a blob (wire.h). Nothing may keep data here between items. */
#define PANIM_LIVE_SCRATCH (PANIM_LIVE_BLOB_MAX + 1 + 7)
extern uint8_t panim_live_scratch[PANIM_LIVE_SCRATCH];

/* Call once, from the display thread, after the first panim_live_take(). Starts the transports. */
void panim_live_start(void);

/* True when a new design arrived since the last call; fills `design`, which stays valid until
 * the next call that returns true. Call from the display thread only. */
bool panim_live_take(struct panim_design *design);

/* The design built into the firmware through Kconfig (implemented by panim.c). */
void panim_default_design(struct panim_design *design);

/* Makes a validated blob the newest design; 0 bytes means the built-in design. Any context. */
void panim_live_offer(const uint8_t *blob, uint16_t len);

/* Copies the newest design to `out`: the one waiting for the display thread, or else the one on
 * screen. A design counts from the moment it was offered, also when the display has not drawn
 * it yet. Returns its size; 0 means the built-in design. Thread context. */
size_t panim_live_latest(uint8_t *out);

/* Stores the newest design (`keep`), or forgets the stored one. Skips a write that would not
 * change the flash. Returns 0, -EBUSY when the write budget (limit.h) is spent, or another
 * error. panim_live_queue only. */
int panim_live_write(bool keep);

/* The USB serial transport (live_usb.c). */
void panim_live_usb_start(void);

/* The relay, central side (relay_central.c). The peer is the peripheral half. */
void panim_relay_start(void);
/* Makes a blob the peer's newest design and sends it; returns false when it equals the
 * current one, which is then not sent again. Any context. */
bool panim_relay_offer(const uint8_t *blob, uint16_t len);
size_t panim_relay_latest(uint8_t *out);
int panim_relay_write(bool keep); /* as panim_live_write(), for the peer's design */
bool panim_relay_connected(void);
int panim_relay_bootloader(void); /* panim_live_queue only */
