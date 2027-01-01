/* Relay: how the central half passes a design blob to the peripheral half. No Zephyr
 * dependencies, so the web tests run the same code.
 *
 * ZMK's split link can run a behaviour on the peripheral on behalf of the central. One such
 * invocation carries a position (one byte over Bluetooth) and two 32-bit parameters: nine
 * bytes, with no acknowledgement. A transfer is a run of these messages, the position being the
 * message index:
 *   0      header: relay version, flags, blob length (2 bytes), CRC-16 of the blob (2 bytes),
 *          two zero bytes. The bytes are packed little endian into param1, then param2.
 *   1..n   the blob, 8 bytes per message; the last message is padded.
 * An empty blob means "show your built-in design".
 *
 * Messages can get lost, so the sender repeats the whole transfer. The receiver keeps what it
 * has while the header stays the same, so the repeats fill gaps, and it takes the blob only
 * when every message arrived and the CRC matches. Messages on one link arrive in order, and a
 * new header starts over, so pieces of two blobs cannot be mixed without the CRC noticing.
 *
 * SPDX-License-Identifier: MIT */
#pragma once
#include <stddef.h>
#include <stdint.h>

/* The behaviour that receives the messages on the peripheral. ZMK's Bluetooth split carries at
 * most 8 characters of a behaviour name. */
#define PANIM_RELAY_BEHAVIOR "panim_rx"
#define PANIM_RELAY_VERSION 1
#define PANIM_RELAY_CHUNK 8
/* The index is one byte, so a blob can have at most 255 data messages. */
#define PANIM_RELAY_MAX (255 * PANIM_RELAY_CHUNK)

enum panim_relay_flag {
    PANIM_RELAY_KEEP = 1, /* the central stored this design: store it too */
};

struct panim_relay_message {
    uint8_t index;
    uint32_t param1, param2;
};

/* Number of messages in the transfer of a blob of `len` bytes, the header included. */
int panim_relay_count(uint16_t len);

/* Message `index` of the transfer of `blob`. */
void panim_relay_message(const uint8_t *blob, uint16_t len, uint8_t flags, int index,
                         struct panim_relay_message *out);

struct panim_relay_rx {
    uint8_t *blob; /* caller's buffer */
    uint16_t capacity;
    uint16_t len, crc, missing;
    uint8_t flags, state;
    uint8_t got[32]; /* one bit per data message */
};

/* Feeds one received message. Returns 1 once per complete transfer whose CRC matches: the
 * blob is then in rx->blob[0..rx->len) and its flags in rx->flags. Messages that do not fit,
 * such as a header of an unknown version or a blob larger than the buffer, are ignored. */
int panim_relay_feed(struct panim_relay_rx *rx, const struct panim_relay_message *message);

/* Pacing on the central. ZMK puts each message in its split queue with
 * k_msgq_put(..., K_MSEC(100)), and when that times out it drops the OLDEST message in the queue,
 * which can be a split command of the user. A put that returns at once found room; one that took
 * longer waited for a full queue, so the relay then leaves a longer gap, and pauses after a few
 * such puts in a row. Eventual delivery matters, speed does not. */
#define PANIM_RELAY_MESSAGE_MS 20 /* normal gap between messages */
#define PANIM_RELAY_SLOW_MS 5     /* a put that took this long or longer found the queue full */
#define PANIM_RELAY_BACKOFF_MS 250
#define PANIM_RELAY_STRIKES 3 /* slow puts in a row before a pause */
#define PANIM_RELAY_PAUSE_MS 5000

struct panim_relay_pacer {
    uint8_t strikes; /* slow puts in a row */
};

/* The delay before the next message, given how long queuing the previous one took. */
uint32_t panim_relay_pace(struct panim_relay_pacer *pacer, uint32_t took_ms);
