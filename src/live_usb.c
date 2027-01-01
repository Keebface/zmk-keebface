/* Live mode over a USB CDC-ACM port: Keebface Studio talks to this half in frames (wire.h).
 * On the central of a split keyboard it also reaches the peripheral's design through the relay.
 *
 * The USB serial callback (on the USB work queue) owns the frame being received and answers
 * what is quick. What needs flash or a large reply runs on keebface_live_queue (live.c). Every
 * outgoing frame, from either context, goes through queue(), the one way out: frames cannot
 * interleave, and nothing ever waits for the host to read.
 *
 * SPDX-License-Identifier: MIT */
#include <zephyr/device.h>
#include <zephyr/drivers/uart.h>
#include <zephyr/kernel.h>
#include <zephyr/sys/atomic.h>
#include <zephyr/sys/ring_buffer.h>
#include "limit.h"
#include "live.h"
#include "wire.h"

BUILD_ASSERT(DT_HAS_CHOSEN(keebface_live_uart),
             "CONFIG_ZMK_KEEBFACE_LIVE needs a USB serial port on this half: add a "
             "zephyr,cdc-acm-uart node and point the chosen property keebface,live-uart at it "
             "(see the README)");

#define RELAY IS_ENABLED(CONFIG_ZMK_KEEBFACE_LIVE_RELAY_SEND)

static const struct device *const uart = DEVICE_DT_GET(DT_CHOSEN(keebface_live_uart));

static uint8_t frame[KEEBFACE_LIVE_BLOB_MAX];
static struct keebface_wire wire = {.payload = frame, .capacity = sizeof(frame)};

/* Outgoing bytes, under `tx_lock`, a mutex: only threads touch them, and copying a large
 * reply should not keep interrupts locked. Room for the largest reply and a few short ones. The USB
 * serial callback moves them to the driver whenever the driver can take more (uart_fifo_fill
 * copies what fits into the driver's buffer and never waits). A host that stops reading leaves
 * them here; further replies that do not fit are dropped whole, and the keyboard carries on. */
static uint8_t tx_data[KEEBFACE_LIVE_SCRATCH + 64];
static struct ring_buf tx = RING_BUF_INIT(tx_data, sizeof(tx_data));
static K_MUTEX_DEFINE(tx_lock);

/* Queues a whole frame, or nothing when it does not fit. Any thread. */
static bool queue(const uint8_t *bytes, size_t size) {
    k_mutex_lock(&tx_lock, K_FOREVER);
    bool fits = ring_buf_space_get(&tx) >= size;
    if (fits) ring_buf_put(&tx, bytes, size);
    k_mutex_unlock(&tx_lock);
    if (fits) uart_irq_tx_enable(uart);
    return fits;
}

/* USB serial callback only: hands queued bytes to the driver, 64 at a time because the driver
 * copies them with interrupts locked. */
static void transmit(const struct device *dev) {
    bool more = true;
    while (more && uart_irq_tx_ready(dev)) {
        k_mutex_lock(&tx_lock, K_FOREVER);
        uint8_t *data;
        uint32_t size = ring_buf_get_claim(&tx, &data, 64);
        int sent = size ? uart_fifo_fill(dev, data, size) : 0;
        ring_buf_get_finish(&tx, sent > 0 ? sent : 0);
        /* Stopped under the lock, so a frame queued meanwhile enables it again. */
        if (ring_buf_is_empty(&tx)) uart_irq_tx_disable(dev);
        more = size && sent == (int)size;
        k_mutex_unlock(&tx_lock);
    }
}

static void reply(uint8_t type, const uint8_t *payload, uint16_t len) {
    uint8_t out[8 + KEEBFACE_WIRE_OVERHEAD];
    queue(out, keebface_wire_frame(type | KEEBFACE_WIRE_REPLY, payload, len, out));
}

static void reply_status(uint8_t type, uint8_t status) {
    reply(type, &status, 1);
}

/* Flash writes, large replies and split messages are slow, so they run on keebface_live_queue.
 * `deferred` has one bit per request type that waits for it, so each request gets its answer
 * also when several arrive before the queue runs. */
static void work(struct k_work *item);
static K_WORK_DEFINE(deferred_work, work);
static atomic_t deferred;

/* Answers GET with the newest design: this half's own, or the relay's copy of the peer's. The
 * reply is built in place: the payload goes where keebface_wire_frame() puts it. */
static void report(uint8_t type) {
    uint8_t *out = keebface_live_scratch, *body = out + 5;
    size_t len;
    if (type == KEEBFACE_WIRE_PEER_GET) {
        /* Empty: the peer shows its own built-in design, which this half does not know. */
        len = keebface_relay_latest(body + 1);
    } else {
        len = keebface_live_latest(body + 1);
        if (!len) {
            struct keebface_design built_in;
            keebface_default_design(&built_in);
            len = keebface_design_encode(&built_in, body + 1);
        }
        if (!len) {
            reply_status(type, KEEBFACE_WIRE_FAILED);
            return;
        }
    }
    body[0] = KEEBFACE_WIRE_OK;
    if (!queue(out, keebface_wire_frame(type | KEEBFACE_WIRE_REPLY, body, len + 1, out))) {
        reply_status(type, KEEBFACE_WIRE_FAILED);
    }
}

/* RESET already replaced the newest design with the built-in one when it arrived, so with
 * SAVE and RESET both waiting one write of the newest design serves the two: whichever came
 * last decides what it is. RESET alone always forgets the stored design. The same holds for
 * the peer's design. */
static void store(atomic_val_t todo, uint8_t save_type, uint8_t reset_type, int (*write)(bool)) {
    bool save = todo & BIT(save_type), reset = todo & BIT(reset_type);
    if (!save && !reset) return;
    uint8_t status = write(save) ? KEEBFACE_WIRE_FAILED : KEEBFACE_WIRE_OK;
    if (reset) reply_status(reset_type, status);
    if (save) reply_status(save_type, status);
}

static void work(struct k_work *item) {
    atomic_val_t todo = atomic_clear(&deferred);
    store(todo, KEEBFACE_WIRE_SAVE, KEEBFACE_WIRE_RESET, keebface_live_write);
    if (todo & BIT(KEEBFACE_WIRE_GET)) report(KEEBFACE_WIRE_GET);
#if RELAY
    store(todo, KEEBFACE_WIRE_PEER_SAVE, KEEBFACE_WIRE_PEER_RESET, keebface_relay_write);
    if (todo & BIT(KEEBFACE_WIRE_PEER_GET)) report(KEEBFACE_WIRE_PEER_GET);
#endif
}

static void defer(uint8_t type) {
    atomic_or(&deferred, BIT(type));
    k_work_submit_to_queue(&keebface_live_queue, &deferred_work);
}

/* Each report copies and checksums up to KEEBFACE_LIVE_BLOB_MAX bytes; a host asking in a loop
 * gets FAILED instead. The editor asks once per connection. */
static struct keebface_bucket reports[] = {
    {.refill_ms = KEEBFACE_REPORT_MS, .burst = 1},
    {.refill_ms = KEEBFACE_REPORT_MS, .burst = 1},
};

static void defer_report(uint8_t type) {
    if (keebface_bucket_take(&reports[type == KEEBFACE_WIRE_PEER_GET], k_uptime_get_32())) {
        defer(type);
    } else {
        reply_status(type, KEEBFACE_WIRE_FAILED);
    }
}

/* Checks a received design. The peer's screen size is unknown here, so its design only gets
 * the checks that do not depend on it; the peer checks the rest and ignores a design that
 * does not fit. Replies and returns false when the design is invalid. */
static bool valid(uint8_t type, int screen_w, int screen_h) {
    struct keebface_design check;
    uint8_t error = keebface_design_decode(frame, wire.length, screen_w, screen_h, &check);
    if (error) {
        const uint8_t bad[] = {KEEBFACE_WIRE_BAD_DESIGN, error};
        reply(type, bad, sizeof(bad));
    }
    return !error;
}

static uint8_t hello_flags(void) {
    uint8_t flags = 0;
#if RELAY
    flags |= KEEBFACE_WIRE_HAS_PEER | (keebface_relay_connected() ? KEEBFACE_WIRE_PEER_CONNECTED : 0);
#endif
    return flags;
}

static void handle(void) {
    switch (wire.type) {
    case KEEBFACE_WIRE_HELLO: {
        const uint8_t hello[] = {KEEBFACE_WIRE_OK,      KEEBFACE_WIRE_VERSION, KEEBFACE_SCREEN_W,
                                 KEEBFACE_SCREEN_H,     KEEBFACE_EFFECT_COUNT, KEEBFACE_COUNT,
                                 hello_flags()};
        reply(wire.type, hello, sizeof(hello));
        return;
    }
    case KEEBFACE_WIRE_SET:
        if (!valid(wire.type, KEEBFACE_SCREEN_W, KEEBFACE_SCREEN_H)) return;
        keebface_live_offer(frame, wire.length);
        reply_status(wire.type, KEEBFACE_WIRE_OK);
        return;
    case KEEBFACE_WIRE_RESET:
        keebface_live_offer(NULL, 0);
        __fallthrough;
    case KEEBFACE_WIRE_SAVE:
        defer(wire.type);
        return;
    case KEEBFACE_WIRE_GET:
        defer_report(wire.type);
        return;
#if RELAY
    case KEEBFACE_WIRE_PEER_SET:
        if (!valid(wire.type, 255, 255)) return;
        keebface_relay_offer(frame, wire.length);
        reply_status(wire.type, KEEBFACE_WIRE_OK);
        return;
    case KEEBFACE_WIRE_PEER_RESET:
        keebface_relay_offer(NULL, 0);
        __fallthrough;
    case KEEBFACE_WIRE_PEER_SAVE:
        defer(wire.type);
        return;
    case KEEBFACE_WIRE_PEER_GET:
        defer_report(wire.type);
        return;
#endif
    }
    reply_status(wire.type, KEEBFACE_WIRE_UNKNOWN_TYPE);
}

static void on_uart(const struct device *dev, void *user_data) {
    while (uart_irq_update(dev) && uart_irq_rx_ready(dev)) {
        uint8_t chunk[32];
        int count = uart_fifo_read(dev, chunk, sizeof(chunk));
        if (count <= 0) break;
        for (int i = 0; i < count; i++) {
            if (keebface_wire_feed(&wire, chunk[i], k_uptime_get_32())) handle();
        }
    }
    transmit(dev);
}

void keebface_live_usb_start(void) {
    if (!device_is_ready(uart)) return;
    uart_irq_callback_set(uart, on_uart);
    uart_irq_rx_enable(uart);
}
