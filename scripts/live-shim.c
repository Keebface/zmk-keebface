/* Exposes the firmware's design decoder and wire framing to the web tests (web/test/live.wasm).
 * SPDX-License-Identifier: MIT */
#include "design.h"
#include "wire.h"

#define CAPACITY 4096
#define HEAD 10 /* values in output() before the widgets */
static uint8_t input_bytes[CAPACITY], payload[CAPACITY], framed[CAPACITY + PANIM_WIRE_OVERHEAD];
static int32_t decoded[HEAD + 5 * PANIM_COUNT];
static struct panim_wire wire = {.payload = payload, .capacity = CAPACITY};

uint8_t *input(void) { return input_bytes; }
int32_t *output(void) { return decoded; }
uint8_t *frame_bytes(void) { return framed; }
uint8_t *wire_payload(void) { return payload; }
int effect_count(void) { return PANIM_EFFECT_COUNT; }
int widget_count(void) { return PANIM_COUNT; }

/* Decodes input()[0..len). On success output() holds: effect, x, y, w, h, invert, flip,
 * frame_ms, image offset in the input (-1: none), invert screen, then per widget x, y, width,
 * height, style. */
int decode(int len, int screen_w, int screen_h) {
    struct panim_design d;
    int error = panim_design_decode(input_bytes, len, screen_w, screen_h, &d);
    if (error) return error;
    int32_t head[HEAD] = {d.effect, d.x, d.y, d.w, d.h, d.invert, d.flip, d.frame_ms,
                          d.image ? (int32_t)(d.image - input_bytes) : -1, d.invert_screen};
    for (int i = 0; i < HEAD; i++) decoded[i] = head[i];
    for (int id = 0; id < PANIM_COUNT; id++) {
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
    struct panim_design d;
    if (panim_design_decode(input_bytes, len, screen_w, screen_h, &d)) return 0;
    return panim_design_encode(&d, framed);
}

void wire_reset(int capacity) {
    wire = (struct panim_wire){.payload = payload, .capacity = capacity};
}
int wire_feed(int byte, int now_ms) { return panim_wire_feed(&wire, byte, now_ms); }
int wire_type(void) { return wire.type; }
int wire_length(void) { return wire.length; }
/* Frames input()[0..len) into frame_bytes(); returns the frame size. */
int wire_frame(int type, int len) { return panim_wire_frame(type, input_bytes, len, framed); }
int crc(int len) { return panim_crc16(0xFFFF, input_bytes, len); }
