/* SPDX-License-Identifier: MIT */
#include "wire.h"

enum { MAGIC0, MAGIC1, TYPE, LENGTH0, LENGTH1, PAYLOAD, CRC0, CRC1 };

uint16_t keebface_crc16(uint16_t crc, const uint8_t *data, size_t len) {
    for (size_t i = 0; i < len; i++) {
        crc ^= (uint16_t)data[i] << 8;
        for (int bit = 0; bit < 8; bit++) {
            crc = crc & 0x8000 ? (uint16_t)(crc << 1) ^ 0x1021 : (uint16_t)(crc << 1);
        }
    }
    return crc;
}

int keebface_wire_feed(struct keebface_wire *wire, uint8_t byte, uint32_t now_ms) {
    if (wire->state != MAGIC0 && now_ms - wire->last_ms > KEEBFACE_WIRE_GAP_MS) wire->state = MAGIC0;
    wire->last_ms = now_ms;

    switch (wire->state) {
    case MAGIC0:
        if (byte == 'P') wire->state = MAGIC1;
        return 0;
    case MAGIC1:
        wire->state = byte == 'A' ? TYPE : byte == 'P' ? MAGIC1 : MAGIC0;
        return 0;
    case TYPE:
        wire->type = byte;
        wire->crc = keebface_crc16(0xFFFF, &byte, 1);
        wire->state = LENGTH0;
        return 0;
    case LENGTH0:
        wire->length = byte;
        wire->crc = keebface_crc16(wire->crc, &byte, 1);
        wire->state = LENGTH1;
        return 0;
    case LENGTH1:
        wire->length |= (uint16_t)byte << 8;
        wire->crc = keebface_crc16(wire->crc, &byte, 1);
        wire->received = 0;
        /* Too long to be ours: drop it and look for the next frame. */
        wire->state = wire->length > wire->capacity ? MAGIC0 : wire->length ? PAYLOAD : CRC0;
        return 0;
    case PAYLOAD:
        wire->payload[wire->received++] = byte;
        if (wire->received == wire->length) {
            wire->crc = keebface_crc16(wire->crc, wire->payload, wire->length);
            wire->state = CRC0;
        }
        return 0;
    case CRC0:
        wire->state = byte == (wire->crc & 0xFF) ? CRC1 : MAGIC0;
        return 0;
    default:
        wire->state = MAGIC0;
        return byte == wire->crc >> 8;
    }
}

size_t keebface_wire_frame(uint8_t type, const uint8_t *payload, uint16_t len, uint8_t *out) {
    out[0] = 'P';
    out[1] = 'A';
    out[2] = type;
    out[3] = len & 0xFF;
    out[4] = len >> 8;
    for (uint16_t i = 0; i < len; i++) out[5 + i] = payload[i];
    uint16_t crc = keebface_crc16(0xFFFF, out + 2, len + 3u);
    out[5 + len] = crc & 0xFF;
    out[6 + len] = crc >> 8;
    return len + KEEBFACE_WIRE_OVERHEAD;
}
