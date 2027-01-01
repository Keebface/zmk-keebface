/* Exposes the firmware's design decoder, wire framing, relay and rate limits to the web tests
 * (web/test/live.wasm).
 * SPDX-License-Identifier: MIT */
#include "design.h"
#include "limit.h"
#include "relay.h"
#include "wire.h"

#define CAPACITY 4096
#define HEAD 10 /* values in output() before the widgets */
static uint8_t input_bytes[CAPACITY], payload[CAPACITY], framed[CAPACITY + KEEBFACE_WIRE_OVERHEAD];
static int32_t decoded[HEAD + 5 * KEEBFACE_COUNT];
static struct keebface_wire wire = {.payload = payload, .capacity = CAPACITY};

uint8_t *input(void) { return input_bytes; }
int32_t *output(void) { return decoded; }
uint8_t *frame_bytes(void) { return framed; }
uint8_t *wire_payload(void) { return payload; }
int effect_count(void) { return KEEBFACE_EFFECT_COUNT; }
int widget_count(void) { return KEEBFACE_COUNT; }

/* Decodes input()[0..len). On success output() holds: effect, x, y, w, h, invert, flip,
 * frame_ms, image offset in the input (-1: none), invert screen, then per widget x, y, width,
 * height, style. */
int decode(int len, int screen_w, int screen_h) {
    struct keebface_design d;
    int error = keebface_design_decode(input_bytes, len, screen_w, screen_h, &d);
    if (error) return error;
    int32_t head[HEAD] = {d.effect, d.x, d.y, d.w, d.h, d.invert, d.flip, d.frame_ms,
                          d.image ? (int32_t)(d.image - input_bytes) : -1, d.invert_screen};
    for (int i = 0; i < HEAD; i++) decoded[i] = head[i];
    for (int id = 0; id < KEEBFACE_COUNT; id++) {
        int32_t *row = decoded + HEAD + 5 * id;
        row[0] = d.widgets[id].x;
        row[1] = d.widgets[id].y;
        row[2] = d.widgets[id].width;
        row[3] = d.widgets[id].height;
        row[4] = d.widgets[id].style;
    }
    return 0;
}

/* Decodes input()[0..len) and writes it again into frame_bytes(); returns the size, 0 on error. */
int reencode(int len, int screen_w, int screen_h) {
    struct keebface_design d;
    if (keebface_design_decode(input_bytes, len, screen_w, screen_h, &d)) return 0;
    return keebface_design_encode(&d, framed);
}

void wire_reset(int capacity) {
    wire = (struct keebface_wire){.payload = payload, .capacity = capacity};
}
int wire_feed(int byte, int now_ms) { return keebface_wire_feed(&wire, byte, now_ms); }
int wire_type(void) { return wire.type; }
int wire_length(void) { return wire.length; }
/* Frames input()[0..len) into frame_bytes(); returns the frame size. */
int wire_frame(int type, int len) { return keebface_wire_frame(type, input_bytes, len, framed); }
/* The same, with the payload already in place at frame_bytes() + 5, as live_usb.c builds it. */
int wire_frame_in_place(int type, int len) {
    for (int i = 0; i < len; i++) framed[5 + i] = input_bytes[i];
    return keebface_wire_frame(type, framed + 5, len, framed);
}
int crc(int len) { return keebface_crc16(0xFFFF, input_bytes, len); }

/* Relay: relay_message() writes index, param1, param2 of a message of input()[0..len) to
 * relay_out(); relay_feed() feeds one to a receiver with a buffer of relay_reset()'s size. */
static uint8_t relay_buffer[CAPACITY];
static uint32_t message_out[3];
static struct keebface_relay_rx rx;

uint32_t *relay_out(void) { return message_out; }
uint8_t *relay_blob(void) { return relay_buffer; }
int relay_count(int len) { return keebface_relay_count(len); }
void relay_message(int len, int flags, int index) {
    struct keebface_relay_message m;
    keebface_relay_message(input_bytes, len, flags, index, &m);
    message_out[0] = m.index;
    message_out[1] = m.param1;
    message_out[2] = m.param2;
}
void relay_reset(int capacity) {
    rx = (struct keebface_relay_rx){.blob = relay_buffer, .capacity = capacity};
}
int relay_feed(int index, uint32_t param1, uint32_t param2) {
    const struct keebface_relay_message m = {.index = index, .param1 = param1, .param2 = param2};
    return keebface_relay_feed(&rx, &m);
}
int relay_len(void) { return rx.len; }
int relay_flags(void) { return rx.flags; }

/* Relay pacing: one pacer, as on the central. */
static struct keebface_relay_pacer pacer;
uint32_t relay_pace(uint32_t took_ms) { return keebface_relay_pace(&pacer, took_ms); }

/* Rate limits: one token bucket. */
static struct keebface_bucket bucket;
void bucket_reset(uint32_t refill_ms, int burst) {
    bucket = (struct keebface_bucket){.refill_ms = refill_ms, .burst = burst};
}
int bucket_take(uint32_t now_ms) { return keebface_bucket_take(&bucket, now_ms); }
