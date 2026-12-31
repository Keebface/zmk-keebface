/* Live mode transport: frames on a USB CDC-ACM port, and the stored design.
 *
 * Three copies of a design exist, each owned by one context:
 *   frame    the frame being received            (USB serial callback)
 *   pending  the last valid design not yet shown (handed over under `handover`)
 *   shown    the design on screen                (display thread; `shown_lock` for saving)
 *
 * SPDX-License-Identifier: MIT */
#include <zephyr/device.h>
#include <zephyr/drivers/uart.h>
#include <zephyr/kernel.h>
#include <zephyr/settings/settings.h>
#include <zephyr/sys/atomic.h>
#include <string.h>
#include "layout.h"
#include "live.h"
#include "wire.h"

BUILD_ASSERT(DT_HAS_CHOSEN(panim_live_uart),
             "CONFIG_ZMK_PANIM_LIVE needs a USB serial port: add a zephyr,cdc-acm-uart node "
             "and point the chosen property panim,live-uart at it (see the README)");
BUILD_ASSERT(PANIM_SCREEN_W <= 255 && PANIM_SCREEN_H <= 255, "Live mode supports up to 255 px");

#define BLOB_MAX PANIM_DESIGN_MAX(PANIM_SCREEN_W, PANIM_SCREEN_H)
#define SETTING "panim/design"

static const struct device *const uart = DEVICE_DT_GET(DT_CHOSEN(panim_live_uart));

static uint8_t frame[BLOB_MAX], pending[BLOB_MAX], shown[BLOB_MAX];
static uint16_t pending_len, shown_len; /* 0: the built-in design */
static struct panim_wire wire = {.payload = frame, .capacity = sizeof(frame)};
static struct k_spinlock handover;
static K_MUTEX_DEFINE(shown_lock);
static atomic_t has_pending;
static bool listening;

static void reply(uint8_t type, const uint8_t *payload, uint16_t len) {
    uint8_t out[8 + PANIM_WIRE_OVERHEAD];
    size_t size = panim_wire_frame(type | PANIM_WIRE_REPLY, payload, len, out);
    for (size_t i = 0; i < size; i++) uart_poll_out(uart, out[i]);
}

static void reply_status(uint8_t type, uint8_t status) {
    reply(type, &status, 1);
}

static void offer(const uint8_t *blob, uint16_t len) {
    K_SPINLOCK(&handover) {
        if (len) memcpy(pending, blob, len);
        pending_len = len;
    }
    atomic_set(&has_pending, 1);
}

/* Flash writes and large replies are slow, so they run on the system work queue. */
static void store(struct k_work *work);
static K_WORK_DEFINE(store_work, store);
static atomic_t store_type;

/* Answers GET with the design on screen. The USB serial driver drops bytes once its buffer
 * (1 KB by default) is full, so a large blob leaves in steps. */
static void report(void) {
    static uint8_t body[1 + BLOB_MAX], out[sizeof(body) + PANIM_WIRE_OVERHEAD];
    size_t len;
    k_mutex_lock(&shown_lock, K_FOREVER);
    if (shown_len) {
        memcpy(body + 1, shown, shown_len);
        len = shown_len;
    } else {
        struct panim_design built_in;
        panim_default_design(&built_in);
        len = panim_design_encode(&built_in, body + 1);
    }
    k_mutex_unlock(&shown_lock);
    if (!len) {
        reply_status(PANIM_WIRE_GET, PANIM_WIRE_FAILED);
        return;
    }
    body[0] = PANIM_WIRE_OK;
    size_t size = panim_wire_frame(PANIM_WIRE_GET | PANIM_WIRE_REPLY, body, len + 1, out);
    for (size_t i = 0; i < size; i++) {
        uart_poll_out(uart, out[i]);
        if (i % 32 == 31) k_msleep(1);
    }
}

static void store(struct k_work *work) {
    uint8_t type = atomic_get(&store_type);
    if (type == PANIM_WIRE_GET) {
        report();
        return;
    }
    int err = -ENOTSUP;
#if IS_ENABLED(CONFIG_SETTINGS)
    if (type == PANIM_WIRE_RESET) {
        err = settings_delete(SETTING);
    } else {
        k_mutex_lock(&shown_lock, K_FOREVER);
        err = shown_len ? settings_save_one(SETTING, shown, shown_len) : settings_delete(SETTING);
        k_mutex_unlock(&shown_lock);
    }
#endif
    reply_status(type, err ? PANIM_WIRE_FAILED : PANIM_WIRE_OK);
}

static void handle(void) {
    switch (wire.type) {
    case PANIM_WIRE_HELLO: {
        const uint8_t hello[] = {PANIM_WIRE_OK,      PANIM_WIRE_VERSION, PANIM_SCREEN_W,
                                 PANIM_SCREEN_H,     PANIM_EFFECT_COUNT, PANIM_COUNT};
        reply(wire.type, hello, sizeof(hello));
        return;
    }
    case PANIM_WIRE_SET: {
        struct panim_design check;
        uint8_t error = panim_design_decode(frame, wire.length, PANIM_SCREEN_W, PANIM_SCREEN_H,
                                            &check);
        if (error) {
            const uint8_t bad[] = {PANIM_WIRE_BAD_DESIGN, error};
            reply(wire.type, bad, sizeof(bad));
            return;
        }
        offer(frame, wire.length);
        reply_status(wire.type, PANIM_WIRE_OK);
        return;
    }
    case PANIM_WIRE_RESET:
        offer(NULL, 0);
        __fallthrough;
    case PANIM_WIRE_GET:
    case PANIM_WIRE_SAVE:
        atomic_set(&store_type, wire.type);
        k_work_submit(&store_work);
        return;
    default:
        reply_status(wire.type, PANIM_WIRE_UNKNOWN_TYPE);
    }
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
}

void panim_live_start(void) {
    if (!device_is_ready(uart)) return;
    listening = true;
    uart_irq_callback_set(uart, on_uart);
    uart_irq_rx_enable(uart);
}

bool panim_live_take(struct panim_design *design) {
    if (!atomic_cas(&has_pending, 1, 0)) return false;
    k_mutex_lock(&shown_lock, K_FOREVER);
    K_SPINLOCK(&handover) {
        memcpy(shown, pending, pending_len);
        shown_len = pending_len;
    }
    if (shown_len == 0 ||
        panim_design_decode(shown, shown_len, PANIM_SCREEN_W, PANIM_SCREEN_H, design)) {
        shown_len = 0;
        panim_default_design(design);
    }
    k_mutex_unlock(&shown_lock);
    return true;
}

#if IS_ENABLED(CONFIG_SETTINGS)
/* ZMK loads settings before it creates the display, so this runs before panim_live_start()
 * and nothing else touches `pending` yet. A stored design that no longer decodes (for example
 * after a firmware update that changed the widgets) falls back to the built-in one. */
static int on_setting(const char *name, size_t len, settings_read_cb read_cb, void *cb_arg) {
    if (strcmp(name, "design") != 0) return -ENOENT;
    if (listening || len == 0 || len > sizeof(pending)) return 0;
    if (read_cb(cb_arg, pending, len) != (ssize_t)len) return 0;
    pending_len = len;
    atomic_set(&has_pending, 1);
    return 0;
}
SETTINGS_STATIC_HANDLER_DEFINE(panim, "panim", NULL, on_setting, NULL, NULL);
#endif
