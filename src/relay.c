/* SPDX-License-Identifier: MIT */
#include "relay.h"
#include <string.h>
#include "wire.h"

enum { IDLE, RECEIVING, DONE };

int panim_relay_count(uint16_t len) {
    return 1 + (len + PANIM_RELAY_CHUNK - 1) / PANIM_RELAY_CHUNK;
}

static uint32_t pack(const uint8_t *bytes) {
    return bytes[0] | bytes[1] << 8 | (uint32_t)bytes[2] << 16 | (uint32_t)bytes[3] << 24;
}

static void unpack(uint32_t value, uint8_t *bytes) {
    for (int i = 0; i < 4; i++) bytes[i] = value >> (8 * i);
}

void panim_relay_message(const uint8_t *blob, uint16_t len, uint8_t flags, int index,
                         struct panim_relay_message *out) {
    uint8_t bytes[PANIM_RELAY_CHUNK] = {0};
    if (index == 0) {
        uint16_t crc = panim_crc16(0xFFFF, blob, len);
        const uint8_t head[] = {PANIM_RELAY_VERSION, flags, len & 0xFF, len >> 8, crc & 0xFF,
                                crc >> 8};
        memcpy(bytes, head, sizeof(head));
    } else {
        size_t start = (size_t)(index - 1) * PANIM_RELAY_CHUNK;
        size_t size = len - start < PANIM_RELAY_CHUNK ? len - start : PANIM_RELAY_CHUNK;
        memcpy(bytes, blob + start, size);
    }
    out->index = index;
    out->param1 = pack(bytes);
    out->param2 = pack(bytes + 4);
}

static int header(struct panim_relay_rx *rx, const uint8_t *bytes) {
    uint16_t len = bytes[2] | bytes[3] << 8, crc = bytes[4] | bytes[5] << 8;
    if (bytes[0] != PANIM_RELAY_VERSION || bytes[1] & ~PANIM_RELAY_KEEP || bytes[6] || bytes[7] ||
        len > rx->capacity || len > PANIM_RELAY_MAX) {
        rx->state = IDLE;
        return 0;
    }
    /* A repeat of the transfer under way, or of the one just taken. */
    if (rx->state != IDLE && len == rx->len && crc == rx->crc && bytes[1] == rx->flags) return 0;
    rx->len = len;
    rx->crc = crc;
    rx->flags = bytes[1];
    rx->missing = panim_relay_count(len) - 1;
    memset(rx->got, 0, sizeof(rx->got));
    rx->state = RECEIVING;
    if (rx->missing) return 0;
    rx->state = DONE;
    return 1;
}

int panim_relay_feed(struct panim_relay_rx *rx, const struct panim_relay_message *message) {
    uint8_t bytes[PANIM_RELAY_CHUNK];
    unpack(message->param1, bytes);
    unpack(message->param2, bytes + 4);
    if (message->index == 0) return header(rx, bytes);

    int chunk = message->index - 1;
    if (rx->state != RECEIVING || message->index >= panim_relay_count(rx->len) ||
        rx->got[chunk / 8] & (1 << chunk % 8)) {
        return 0;
    }
    size_t start = (size_t)chunk * PANIM_RELAY_CHUNK;
    size_t size = rx->len - start < PANIM_RELAY_CHUNK ? rx->len - start : PANIM_RELAY_CHUNK;
    memcpy(rx->blob + start, bytes, size);
    rx->got[chunk / 8] |= 1 << chunk % 8;
    if (--rx->missing) return 0;
    /* A wrong CRC means pieces of another blob got in: wait for the next header. */
    rx->state = panim_crc16(0xFFFF, rx->blob, rx->len) == rx->crc ? DONE : IDLE;
    return rx->state == DONE;
}

uint32_t panim_relay_pace(struct panim_relay_pacer *pacer, uint32_t took_ms) {
    if (took_ms < PANIM_RELAY_SLOW_MS) {
        pacer->strikes = 0;
        return PANIM_RELAY_MESSAGE_MS;
    }
    if (++pacer->strikes < PANIM_RELAY_STRIKES) return PANIM_RELAY_BACKOFF_MS;
    pacer->strikes = 0;
    return PANIM_RELAY_PAUSE_MS;
}
