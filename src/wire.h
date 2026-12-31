/* Framing for the live link (USB serial). No Zephyr dependencies.
 *
 * Frame: 'P' 'A', type, payload length (2 bytes, little endian), payload, CRC-16/CCITT-FALSE
 * over type, length and payload (2 bytes, little endian). The keyboard answers every request
 * with type | 0x80 and a payload that starts with a status byte.
 *
 * SPDX-License-Identifier: MIT */
#pragma once
#include <stddef.h>
#include <stdint.h>

#define PANIM_WIRE_VERSION 2
#define PANIM_WIRE_OVERHEAD 7
#define PANIM_WIRE_REPLY 0x80
/* A frame interrupted for this long is abandoned, so a broken sender cannot stall the link. */
#define PANIM_WIRE_GAP_MS 1000

enum panim_wire_type {
    PANIM_WIRE_HELLO = 1, /* reply: status, wire version, screen w, screen h, effects, widgets */
    PANIM_WIRE_SET = 2,   /* payload: design blob, shown at once but not stored */
    PANIM_WIRE_SAVE = 3,  /* store the shown design so it survives a restart */
    PANIM_WIRE_RESET = 4, /* forget the stored design and show the firmware's built-in one */
    PANIM_WIRE_GET = 5,   /* reply: status, then the blob of the design on screen */
};

enum panim_wire_status {
    PANIM_WIRE_OK,
    PANIM_WIRE_BAD_DESIGN, /* followed by an enum panim_design_error byte */
    PANIM_WIRE_UNKNOWN_TYPE,
    PANIM_WIRE_FAILED,
};

struct panim_wire {
    uint8_t *payload; /* caller's buffer */
    uint16_t capacity;
    uint16_t length, received, crc;
    uint8_t state, type;
    uint32_t last_ms;
};

uint16_t panim_crc16(uint16_t crc, const uint8_t *data, size_t len);

/* Feeds one received byte. Returns 1 when a complete, intact frame is in wire->type,
 * wire->payload and wire->length; it stays valid until the next call. */
int panim_wire_feed(struct panim_wire *wire, uint8_t byte, uint32_t now_ms);

/* Writes a frame to `out`, which needs len + PANIM_WIRE_OVERHEAD bytes. Returns its size. */
size_t panim_wire_frame(uint8_t type, const uint8_t *payload, uint16_t len, uint8_t *out);
