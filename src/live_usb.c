/* Live mode over a USB CDC-ACM port: Keebface Studio talks to this half in frames (wire.h).
 * On the central of a split keyboard it also reaches the peripheral's design through the relay.
 *
 * The USB serial callback (on the USB work queue) owns the frame being received and answers
 * what is quick. What needs flash or a large reply runs on panim_live_queue (live.c). Every
 * outgoing frame, from either context, goes through queue(), the one way out: frames cannot
 * interleave, and nothing ever waits for the host to read.
 *
 * SPDX-License-Identifier: MIT */
#include <zephyr/device.h>
#include <zephyr/drivers/uart.h>
#include <zephyr/kernel.h>
#include <zephyr/sys/atomic.h>
#include <zephyr/sys/ring_buffer.h>
#include <drivers/behavior.h>
#include <zmk/behavior.h>
#include "limit.h"
#include "live.h"
#include "wire.h"

BUILD_ASSERT(DT_HAS_CHOSEN(panim_live_uart),
             "CONFIG_ZMK_PANIM_LIVE needs a USB serial port on this half: add a "
             "zephyr,cdc-acm-uart node and point the chosen property panim,live-uart at it "
             "(see the README)");

#define RELAY IS_ENABLED(CONFIG_ZMK_PANIM_LIVE_RELAY_SEND)
/* ZMK's &bootloader behaviour; its name is fixed in app/dts/behaviors/reset.dtsi. */
#define BOOTLOADER "bootload"
/* Time for the acknowledgement to leave over USB before the restart cuts the port. */
#define BOOTLOADER_DELAY_MS 200
/* Off unless asked for: the request lets a program on the host start a firmware update. */
#define BOOTLOADER_ALLOWED                                                                         \
    (IS_ENABLED(CONFIG_ZMK_PANIM_LIVE_BOOTLOADER) && zmk_behavior_get_binding(BOOTLOADER))

static const struct device *const uart = DEVICE_DT_GET(DT_CHOSEN(panim_live_uart));

static uint8_t frame[PANIM_LIVE_BLOB_MAX];
static struct panim_wire wire = {.payload = frame, .capacity = sizeof(frame)};

/* Outgoing bytes, under `tx_lock`, a mutex: only threads touch them, and copying a large
 * reply should not keep interrupts locked. Room for the largest reply and a few short ones. The USB
 * serial callback moves them to the driver whenever the driver can take more (uart_fifo_fill
 * copies what fits into the driver's buffer and never waits). A host that stops reading leaves
 * them here; further replies that do not fit are dropped whole, and the keyboard carries on. */
static uint8_t tx_data[PANIM_LIVE_SCRATCH + 64];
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
    uint8_t out[8 + PANIM_WIRE_OVERHEAD];
    queue(out, panim_wire_frame(type | PANIM_WIRE_REPLY, payload, len, out));
}

static void reply_status(uint8_t type, uint8_t status) {
    reply(type, &status, 1);
}

/* Flash writes, large replies and split messages are slow, so they run on panim_live_queue.
 * `deferred` has one bit per request type that waits for it, so each request gets its answer
 * also when several arrive before the queue runs. */
static void work(struct k_work *item);
static K_WORK_DEFINE(deferred_work, work);
static atomic_t deferred;

/* Answers GET with the newest design: this half's own, or the relay's copy of the peer's. The
 * reply is built in place: the payload goes where panim_wire_frame() puts it. */
static void report(uint8_t type) {
    uint8_t *out = panim_live_scratch, *body = out + 5;
    size_t len;
    if (type == PANIM_WIRE_PEER_GET) {
        /* Empty: the peer shows its own built-in design, which this half does not know. */
        len = panim_relay_latest(body + 1);
    } else {
        len = panim_live_latest(body + 1);
        if (!len) {
            struct panim_design built_in;
            panim_default_design(&built_in);
            len = panim_design_encode(&built_in, body + 1);
        }
        if (!len) {
            reply_status(type, PANIM_WIRE_FAILED);
            return;
        }
    }
    body[0] = PANIM_WIRE_OK;
    if (!queue(out, panim_wire_frame(type | PANIM_WIRE_REPLY, body, len + 1, out))) {
        reply_status(type, PANIM_WIRE_FAILED);
    }
}

static void restart_into_bootloader(struct k_work *item) {
    struct zmk_behavior_binding binding = {.behavior_dev = BOOTLOADER};
    struct zmk_behavior_binding_event event = {.timestamp = k_uptime_get()};
    behavior_keymap_binding_pressed(&binding, event);
}
static K_WORK_DELAYABLE_DEFINE(bootloader_work, restart_into_bootloader);

/* RESET already replaced the newest design with the built-in one when it arrived, so with
 * SAVE and RESET both waiting one write of the newest design serves the two: whichever came
 * last decides what it is. RESET alone always forgets the stored design. The same holds for
 * the peer's design. */
static void store(atomic_val_t todo, uint8_t save_type, uint8_t reset_type, int (*write)(bool)) {
    bool save = todo & BIT(save_type), reset = todo & BIT(reset_type);
    if (!save && !reset) return;
    uint8_t status = write(save) ? PANIM_WIRE_FAILED : PANIM_WIRE_OK;
    if (reset) reply_status(reset_type, status);
    if (save) reply_status(save_type, status);
}

static void work(struct k_work *item) {
    atomic_val_t todo = atomic_clear(&deferred);
    store(todo, PANIM_WIRE_SAVE, PANIM_WIRE_RESET, panim_live_write);
    if (todo & BIT(PANIM_WIRE_GET)) report(PANIM_WIRE_GET);
#if RELAY
    store(todo, PANIM_WIRE_PEER_SAVE, PANIM_WIRE_PEER_RESET, panim_relay_write);
    if (todo & BIT(PANIM_WIRE_PEER_GET)) report(PANIM_WIRE_PEER_GET);
    if (todo & BIT(PANIM_WIRE_PEER_BOOTLOADER)) {
        /* Nothing confirms that the peer got it: OK means it left this half. */
        reply_status(PANIM_WIRE_PEER_BOOTLOADER,
                     panim_relay_bootloader() ? PANIM_WIRE_FAILED : PANIM_WIRE_OK);
    }
#endif
}

static void defer(uint8_t type) {
    atomic_or(&deferred, BIT(type));
    k_work_submit_to_queue(&panim_live_queue, &deferred_work);
}

/* Each report copies and checksums up to PANIM_LIVE_BLOB_MAX bytes; a host asking in a loop
 * gets FAILED instead. The editor asks once per connection. */
static struct panim_bucket reports[] = {
    {.refill_ms = PANIM_REPORT_MS, .burst = 1},
    {.refill_ms = PANIM_REPORT_MS, .burst = 1},
};

static void defer_report(uint8_t type) {
    if (panim_bucket_take(&reports[type == PANIM_WIRE_PEER_GET], k_uptime_get_32())) {
        defer(type);
    } else {
        reply_status(type, PANIM_WIRE_FAILED);
    }
}

/* Checks a received design. The peer's screen size is unknown here, so its design only gets
 * the checks that do not depend on it; the peer checks the rest and ignores a design that
 * does not fit. Replies and returns false when the design is invalid. */
static bool valid(uint8_t type, int screen_w, int screen_h) {
    struct panim_design check;
    uint8_t error = panim_design_decode(frame, wire.length, screen_w, screen_h, &check);
    if (error) {
        const uint8_t bad[] = {PANIM_WIRE_BAD_DESIGN, error};
        reply(type, bad, sizeof(bad));
    }
    return !error;
}

static uint8_t hello_flags(void) {
    uint8_t flags = BOOTLOADER_ALLOWED ? PANIM_WIRE_HAS_BOOTLOADER : 0;
#if RELAY
    flags |= PANIM_WIRE_HAS_PEER | (panim_relay_connected() ? PANIM_WIRE_PEER_CONNECTED : 0);
#endif
    return flags;
}

static void handle(void) {
    switch (wire.type) {
    case PANIM_WIRE_HELLO: {
        const uint8_t hello[] = {PANIM_WIRE_OK,      PANIM_WIRE_VERSION, PANIM_SCREEN_W,
                                 PANIM_SCREEN_H,     PANIM_EFFECT_COUNT, PANIM_COUNT,
                                 hello_flags()};
        reply(wire.type, hello, sizeof(hello));
        return;
    }
    case PANIM_WIRE_SET:
        if (!valid(wire.type, PANIM_SCREEN_W, PANIM_SCREEN_H)) return;
        panim_live_offer(frame, wire.length);
        reply_status(wire.type, PANIM_WIRE_OK);
        return;
    case PANIM_WIRE_RESET:
        panim_live_offer(NULL, 0);
        __fallthrough;
    case PANIM_WIRE_SAVE:
        defer(wire.type);
        return;
    case PANIM_WIRE_GET:
        defer_report(wire.type);
        return;
    case PANIM_WIRE_BOOTLOADER:
        if (!BOOTLOADER_ALLOWED) break;
        reply_status(wire.type, PANIM_WIRE_OK);
        k_work_schedule_for_queue(&panim_live_queue, &bootloader_work,
                                  K_MSEC(BOOTLOADER_DELAY_MS));
        return;
#if RELAY
    case PANIM_WIRE_PEER_SET:
        if (!valid(wire.type, 255, 255)) return;
        panim_relay_offer(frame, wire.length);
        reply_status(wire.type, PANIM_WIRE_OK);
        return;
    case PANIM_WIRE_PEER_BOOTLOADER:
        if (!BOOTLOADER_ALLOWED) break;
        defer(wire.type);
        return;
    case PANIM_WIRE_PEER_RESET:
        panim_relay_offer(NULL, 0);
        __fallthrough;
    case PANIM_WIRE_PEER_SAVE:
        defer(wire.type);
        return;
    case PANIM_WIRE_PEER_GET:
        defer_report(wire.type);
        return;
#endif
    }
    /* Also the answer to a bootloader request that this build does not allow. */
    reply_status(wire.type, PANIM_WIRE_UNKNOWN_TYPE);
}

static void on_uart(const struct device *dev, void *user_data) {
    while (uart_irq_update(dev) && uart_irq_rx_ready(dev)) {
        uint8_t chunk[32];
        int count = uart_fifo_read(dev, chunk, sizeof(chunk));
        if (count <= 0) break;
        for (int i = 0; i < count; i++) {
            if (panim_wire_feed(&wire, chunk[i], k_uptime_get_32())) handle();
        }
    }
    transmit(dev);
}

void panim_live_usb_start(void) {
    if (!device_is_ready(uart)) return;
    uart_irq_callback_set(uart, on_uart);
    uart_irq_rx_enable(uart);
}
