/* Live mode: the design on screen, the design handed over to the display, and the one in flash.
 * The transports (USB serial on the central, the relay on the peripheral) feed it.
 *
 * Two copies of a design exist, each owned by one context:
 *   pending  the last valid design not yet shown (handed over under `handover`)
 *   shown    the design on screen                (display thread; `shown_lock` for readers)
 *
 * SPDX-License-Identifier: MIT */
#include <zephyr/kernel.h>
#include <zephyr/settings/settings.h>
#include <zephyr/sys/atomic.h>
#include <string.h>
#include "live.h"
#include "wire.h"

BUILD_ASSERT(PANIM_SCREEN_W <= 255 && PANIM_SCREEN_H <= 255, "Live mode supports up to 255 px");

#define SETTING "panim/design"

static uint8_t pending[PANIM_LIVE_BLOB_MAX], shown[PANIM_LIVE_BLOB_MAX];
static uint16_t pending_len, shown_len; /* 0: the built-in design */
static struct k_spinlock handover;
static K_MUTEX_DEFINE(shown_lock);
static atomic_t has_pending;
static bool started;

void panim_live_offer(const uint8_t *blob, uint16_t len) {
    K_SPINLOCK(&handover) {
        if (len) memcpy(pending, blob, len);
        pending_len = len;
        atomic_set(&has_pending, 1);
    }
}

size_t panim_live_latest(uint8_t *out) {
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

uint32_t panim_live_signature(const uint8_t *blob, size_t len) {
    return len ? (uint32_t)len << 16 | panim_crc16(0xFFFF, blob, len) : 0;
}

/* Signature of the design in flash, 0 when none is stored. */
static uint32_t stored;

int panim_live_write(bool keep) {
    int err = -ENOTSUP;
#if IS_ENABLED(CONFIG_SETTINGS)
    static uint8_t blob[PANIM_LIVE_BLOB_MAX];
    /* Every write wears the flash and holds up the work queue, so a host cannot write in a loop. */
    static int64_t written_at = -PANIM_LIVE_STORE_INTERVAL_MS;
    size_t len = keep ? panim_live_latest(blob) : 0;
    if (panim_live_signature(blob, len) == stored) return 0;
    if (k_uptime_get() - written_at < PANIM_LIVE_STORE_INTERVAL_MS) return -EBUSY;
    err = len ? settings_save_one(SETTING, blob, len) : settings_delete(SETTING);
    written_at = k_uptime_get();
    if (!err) stored = panim_live_signature(blob, len);
#endif
    return err;
}

void panim_live_start(void) {
    started = true;
#if IS_ENABLED(CONFIG_ZMK_PANIM_LIVE_USB)
    panim_live_usb_start();
#endif
#if IS_ENABLED(CONFIG_ZMK_PANIM_LIVE_RELAY_SEND)
    panim_relay_start();
#endif
}

bool panim_live_take(struct panim_design *design) {
    if (!atomic_get(&has_pending)) return false;
    /* The lock comes first, so panim_live_latest() never sees a design that is neither waiting
     * nor shown. */
    k_mutex_lock(&shown_lock, K_FOREVER);
    K_SPINLOCK(&handover) {
        atomic_set(&has_pending, 0);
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
    if (started || len == 0 || len > sizeof(pending)) return 0;
    if (read_cb(cb_arg, pending, len) != (ssize_t)len) return 0;
    pending_len = len;
    stored = panim_live_signature(pending, len);
    atomic_set(&has_pending, 1);
    return 0;
}
SETTINGS_STATIC_HANDLER_DEFINE(panim, "panim", NULL, on_setting, NULL, NULL);
#endif
