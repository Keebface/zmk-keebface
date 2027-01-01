/* Framing for the live link (USB serial). No Zephyr dependencies.
 *
 * Frame: 'P' 'A', type, payload length (2 bytes, little endian), payload, CRC-16/CCITT-FALSE
 * over type, length and payload (2 bytes, little endian). The keyboard answers every request
 * with type | 0x80 and a payload that starts with a status byte.
 *
 * Compatibility: new requests take new type numbers, which older firmware answers with
 * KEEBFACE_WIRE_UNKNOWN_TYPE, and replies only grow at the end, so an older editor reads the bytes
 * it knows. The version changes only when an existing request changes meaning.
 *
 * SPDX-License-Identifier: MIT */
#pragma once
#include <stddef.h>
#include <stdint.h>

#define KEEBFACE_WIRE_VERSION 2
#define KEEBFACE_WIRE_OVERHEAD 7
#define KEEBFACE_WIRE_REPLY 0x80
/* A frame interrupted for this long is abandoned, so a broken sender cannot stall the link. */
#define KEEBFACE_WIRE_GAP_MS 1000

enum keebface_wire_type {
    /* reply: status, wire version, screen w, screen h, effects, widgets, then (since the
     * peer requests) enum keebface_wire_hello_flag bits */
    KEEBFACE_WIRE_HELLO = 1,
    KEEBFACE_WIRE_SET = 2,   /* payload: design blob, shown at once but not stored */
    KEEBFACE_WIRE_SAVE = 3,  /* store the shown design so it survives a restart */
    KEEBFACE_WIRE_RESET = 4, /* forget the stored design and show the firmware's built-in one */
    KEEBFACE_WIRE_GET = 5,   /* reply: status, then the blob of the design on screen */
    /* The same for the peripheral half of a split keyboard, through the central half, which
     * keeps the peripheral's design and relays it. PEER_GET replies with the central's copy;
     * an empty blob means that the peripheral shows its own built-in design. PEER_SET checks
     * only what does not depend on the peripheral's screen. */
    KEEBFACE_WIRE_PEER_SET = 7,
    KEEBFACE_WIRE_PEER_SAVE = 8,
    KEEBFACE_WIRE_PEER_RESET = 9,
    KEEBFACE_WIRE_PEER_GET = 10,
};

enum keebface_wire_hello_flag {
    KEEBFACE_WIRE_HAS_PEER = 2,       /* the PEER_ requests work: central of a split keyboard */
    KEEBFACE_WIRE_PEER_CONNECTED = 4, /* the peripheral half is connected now */
};

enum keebface_wire_status {
    KEEBFACE_WIRE_OK,
    KEEBFACE_WIRE_BAD_DESIGN, /* followed by an enum keebface_design_error byte */
    KEEBFACE_WIRE_UNKNOWN_TYPE,
    KEEBFACE_WIRE_FAILED,
};

struct keebface_wire {
    uint8_t *payload; /* caller's buffer */
    uint16_t capacity;
    uint16_t length, received, crc;
    uint8_t state, type;
    uint32_t last_ms;
};

uint16_t keebface_crc16(uint16_t crc, const uint8_t *data, size_t len);

/* Feeds one received byte. Returns 1 when a complete, intact frame is in wire->type,
 * wire->payload and wire->length; it stays valid until the next call. */
int keebface_wire_feed(struct keebface_wire *wire, uint8_t byte, uint32_t now_ms);

/* Writes a frame to `out`, which needs len + KEEBFACE_WIRE_OVERHEAD bytes. Returns its size.
 * `payload` may already be in place at out + 5, so a large frame needs no second buffer. */
size_t keebface_wire_frame(uint8_t type, const uint8_t *payload, uint16_t len, uint8_t *out);
