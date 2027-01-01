/* Live mode: the design on screen, the design handed over to the display, and the one in flash.
 * The transports (USB serial on the central, the relay on the peripheral) feed it.
 *
 * Two copies of a design exist, each owned by one context:
 *   pending  the last valid design not yet shown (handed over under `handover`)
 *   shown    the design on screen                (display thread; `shown_lock` for readers)
 *
 * Everything slow that live mode does (flash writes, long replies, relay messages) runs on its own
 * work queue, keebface_live_queue. ZMK handles key events on the system work queue, whose kscan
 * message queue holds 4 events and drops more: work that sleeps or runs for milliseconds there
 * loses keystrokes, and the host decides how often such work happens. The queue's thread is
 * preemptible and below every ZMK thread that carries input or HID reports (priority 5) and
 * below the display (7, as the exporter configures it), so it only runs when they are idle.
 *
 * SPDX-License-Identifier: MIT */
#include <zephyr/kernel.h>
#include <zephyr/settings/settings.h>
#include <zephyr/sys/atomic.h>
#include <string.h>
#include "limit.h"
#include "live.h"
#include "wire.h"

BUILD_ASSERT(KEEBFACE_SCREEN_W <= 255 && KEEBFACE_SCREEN_H <= 255, "Live mode supports up to 255 px");

#define SETTING "kbf/design"
#define QUEUE_PRIORITY 10

K_THREAD_STACK_DEFINE(queue_stack, CONFIG_ZMK_KEEBFACE_LIVE_STACK_SIZE);
struct k_work_q keebface_live_queue;
uint8_t keebface_live_scratch[KEEBFACE_LIVE_SCRATCH];
BUILD_ASSERT(KEEBFACE_LIVE_SCRATCH == KEEBFACE_LIVE_BLOB_MAX + 1 + KEEBFACE_WIRE_OVERHEAD);

static int start_queue(void) {
    static const struct k_work_queue_config config = {.name = "kbf_live"};
    k_work_queue_start(&keebface_live_queue, queue_stack, K_THREAD_STACK_SIZEOF(queue_stack),
                       QUEUE_PRIORITY, &config);
    return 0;
}
/* Before settings load and before the USB and Bluetooth callbacks can submit work. */
SYS_INIT(start_queue, POST_KERNEL, CONFIG_KERNEL_INIT_PRIORITY_DEFAULT);

static uint8_t pending[KEEBFACE_LIVE_BLOB_MAX], shown[KEEBFACE_LIVE_BLOB_MAX];
static uint16_t pending_len, shown_len; /* 0: the built-in design */
static struct k_spinlock handover;
static K_MUTEX_DEFINE(shown_lock);
static atomic_t has_pending;
static bool started;

void keebface_live_offer(const uint8_t *blob, uint16_t len) {
    K_SPINLOCK(&handover) {
        if (len) memcpy(pending, blob, len);
        pending_len = len;
        atomic_set(&has_pending, 1);
    }
}

size_t keebface_live_latest(uint8_t *out) {
    size_t len = 0;
    bool waiting = false;
    k_mutex_lock(&shown_lock, K_FOREVER);
    K_SPINLOCK(&handover) {
        if (atomic_get(&has_pending)) {
            waiting = true;
            len = pending_len;
            memcpy(out, pending, len);
        }
    }
    if (!waiting) {
        len = shown_len;
        memcpy(out, shown, len);
    }
    k_mutex_unlock(&shown_lock);
    return len;
}

#if IS_ENABLED(CONFIG_SETTINGS)
/* What flash holds, 0 bytes when no design is stored. Compared byte for byte: a length and CRC
 * can match for two different designs, and the second would then never be stored. */
static uint8_t stored[KEEBFACE_LIVE_BLOB_MAX];
static uint16_t stored_len;
#endif

int keebface_live_write(bool keep) {
    int err = -ENOTSUP;
#if IS_ENABLED(CONFIG_SETTINGS)
    uint8_t *blob = keebface_live_scratch;
    static struct keebface_bucket budget = {.refill_ms = KEEBFACE_STORE_REFILL_MS,
                                         .burst = KEEBFACE_STORE_BURST};
    size_t len = keep ? keebface_live_latest(blob) : 0;
    if (len == stored_len && memcmp(blob, stored, len) == 0) return 0;
    if (!keebface_bucket_take(&budget, k_uptime_get_32())) return -EBUSY;
    err = len ? settings_save_one(SETTING, blob, len) : settings_delete(SETTING);
    if (!err) {
        memcpy(stored, blob, len);
        stored_len = len;
    }
#endif
    return err;
}

void keebface_live_start(void) {
    started = true;
#if IS_ENABLED(CONFIG_ZMK_KEEBFACE_LIVE_USB)
    keebface_live_usb_start();
#endif
#if IS_ENABLED(CONFIG_ZMK_KEEBFACE_LIVE_RELAY_SEND)
    keebface_relay_start();
#endif
}

bool keebface_live_take(struct keebface_design *design) {
    if (!atomic_get(&has_pending)) return false;
    /* The lock comes first, so keebface_live_latest() never sees a design that is neither waiting
     * nor shown. */
    k_mutex_lock(&shown_lock, K_FOREVER);
    K_SPINLOCK(&handover) {
        atomic_set(&has_pending, 0);
        memcpy(shown, pending, pending_len);
        shown_len = pending_len;
    }
    if (shown_len == 0 ||
        keebface_design_decode(shown, shown_len, KEEBFACE_SCREEN_W, KEEBFACE_SCREEN_H, design)) {
        shown_len = 0;
        keebface_default_design(design);
    }
    k_mutex_unlock(&shown_lock);
    return true;
}

#if IS_ENABLED(CONFIG_SETTINGS)
/* ZMK loads settings before it creates the display, so this runs before keebface_live_start()
 * and nothing else touches `pending` yet. A stored design that no longer decodes (for example
 * after a firmware update that changed the widgets) falls back to the built-in one. */
static int on_setting(const char *name, size_t len, settings_read_cb read_cb, void *cb_arg) {
    if (strcmp(name, "design") != 0) return -ENOENT;
    if (started || len == 0 || len > sizeof(pending)) return 0;
    if (read_cb(cb_arg, pending, len) != (ssize_t)len) return 0;
    pending_len = len;
    memcpy(stored, pending, len);
    stored_len = len;
    atomic_set(&has_pending, 1);
    return 0;
}
SETTINGS_STATIC_HANDLER_DEFINE(keebface, "kbf", NULL, on_setting, NULL, NULL);
#endif
