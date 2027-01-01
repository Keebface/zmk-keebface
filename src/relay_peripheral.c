/* Relay, peripheral side: takes the design that the central half sends over the split link.
 *
 * The central runs a behaviour named KEEBFACE_RELAY_BEHAVIOR on this half for every message. ZMK
 * finds behaviours by device name among its registered behaviours, so this file registers a
 * device of that name without a devicetree node: nothing has to be added to the keyboard's
 * devicetree, and no keymap can bind it. Firmware without this device logs the unknown
 * behaviour and ignores the message.
 *
 * The peripheral also stores a design that the central stored, so it shows the right design
 * from power-on instead of only once the central connects. The central sends it again on every
 * connection; an unchanged design is not written again (keebface_live_write), so only a real
 * change wears the flash, within the same write budget as on the central (limit.h).
 *
 * SPDX-License-Identifier: MIT */
#include <zephyr/device.h>
#include <zephyr/kernel.h>
#include <drivers/behavior.h>
#include <zmk/behavior.h>
#include "limit.h"
#include "live.h"
#include "relay.h"

/* The Bluetooth receive thread owns the transfer under way. */
static uint8_t blob[KEEBFACE_LIVE_BLOB_MAX];
static struct keebface_relay_rx rx = {.blob = blob, .capacity = sizeof(blob)};

static void store(struct k_work *item);
static K_WORK_DELAYABLE_DEFINE(store_work, store);

/* On keebface_live_queue: a flash write takes milliseconds. A write refused for the budget is
 * tried again once a token has come back; it then stores whatever design is newest. */
static void store(struct k_work *item) {
    if (keebface_live_write(true) == -EBUSY) {
        k_work_schedule_for_queue(&keebface_live_queue, &store_work, K_MSEC(KEEBFACE_STORE_REFILL_MS));
    }
}

static int on_message(struct zmk_behavior_binding *binding,
                      struct zmk_behavior_binding_event event) {
    const struct keebface_relay_message message = {
        .index = event.position, .param1 = binding->param1, .param2 = binding->param2};
    if (!keebface_relay_feed(&rx, &message)) return ZMK_BEHAVIOR_OPAQUE;

    struct keebface_design check;
    /* A design for another screen size is ignored: this half keeps what it shows. */
    if (rx.len && keebface_design_decode(blob, rx.len, KEEBFACE_SCREEN_W, KEEBFACE_SCREEN_H, &check)) {
        return ZMK_BEHAVIOR_OPAQUE;
    }
    keebface_live_offer(blob, rx.len);
    if (rx.flags & KEEBFACE_RELAY_KEEP) k_work_schedule_for_queue(&keebface_live_queue, &store_work, K_NO_WAIT);
    return ZMK_BEHAVIOR_OPAQUE;
}

static const struct behavior_driver_api api = {
    .locality = BEHAVIOR_LOCALITY_CENTRAL,
    .binding_pressed = on_message,
};

DEVICE_DEFINE(keebface_relay, KEEBFACE_RELAY_BEHAVIOR, NULL, NULL, NULL, NULL, POST_KERNEL,
              CONFIG_KERNEL_INIT_PRIORITY_DEFAULT, &api);

/* What BEHAVIOR_DT_DEFINE() registers, without the devicetree node. */
static const STRUCT_SECTION_ITERABLE(zmk_behavior_ref, keebface_relay_ref) = {
    .device = DEVICE_GET(keebface_relay),
#if IS_ENABLED(CONFIG_ZMK_BEHAVIOR_METADATA)
    .metadata = {.display_name = "Keebface relay"},
#endif
};
