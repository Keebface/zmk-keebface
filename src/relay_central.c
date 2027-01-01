/* Relay, central side: keeps the peripheral half's design and sends it over the split link.
 *
 * Nothing comes back from the peripheral, so this half is the source of truth: it holds the
 * peripheral's design in RAM, stores it in flash on SAVE, and sends it again whenever the
 * peripheral connects and after every change. Each send repeats the transfer (relay.h), with a
 * pause in between, so a message lost on the way is filled in by the next pass.
 *
 * SPDX-License-Identifier: MIT */
#include <zephyr/kernel.h>
#include <zephyr/settings/settings.h>
#include <zephyr/sys/atomic.h>
#include <string.h>
#include <zmk/behavior.h>
#include <zmk/split/central.h>
#include "live.h"
#include "relay.h"

#if IS_ENABLED(CONFIG_ZMK_SPLIT_BLE)
#include <zephyr/bluetooth/conn.h>
#endif

/* The central's own screen bounds the peripheral's design: both halves of a keyboard almost
 * always have the same display, and the editor refuses a larger design before sending it. */
#define PEER_MAX PANIM_LIVE_BLOB_MAX
BUILD_ASSERT(PEER_MAX <= PANIM_RELAY_MAX, "The relay carries at most 2040 bytes");

#define SETTING "panim_peer/design"
/* The split link is told "the first peripheral": ZMK numbers a split keyboard's one
 * peripheral 0. */
#define SOURCE 0
/* ZMK queues at most CONFIG_ZMK_SPLIT_BLE_CENTRAL_SPLIT_RUN_QUEUE_SIZE (5) messages and drops
 * the oldest when full, so messages leave one at a time with room for the link to drain them. */
#define MESSAGE_MS 20
#define PASS_GAP_MS 2000
#define CHANGE_DELAY_MS 50
#define CHANGE_PASSES 2
/* After a connection ZMK still discovers the peripheral's services, and drops messages until it
 * is done; the passes are spread over that time. */
#define CONNECT_DELAY_MS 2000
#define CONNECT_PASSES 3

static struct k_spinlock lock;
/* Under `lock`: the peer's newest design, and the send waiting for the next pass. */
static uint8_t peer[PEER_MAX];
static uint16_t peer_len; /* 0: the peer's built-in design */
static bool saved = true; /* `peer` is what flash holds, so the peer may store it too */
static bool dirty;
static int wanted_passes;

static void send_pass(struct k_work *item);
static K_WORK_DELAYABLE_DEFINE(send_work, send_pass);

/* Work queue only: the transfer under way. */
static uint8_t tx[PEER_MAX];
static uint16_t tx_len;
static uint8_t tx_flags;
static int next, passes;

static void request(int count, int delay_ms) {
    K_SPINLOCK(&lock) {
        dirty = true;
        wanted_passes = MAX(wanted_passes, count);
    }
    /* Does nothing while a transfer is under way: it picks up the change after its pass. */
    k_work_schedule(&send_work, K_MSEC(delay_ms));
}

static void send_pass(struct k_work *item) {
    if (next == 0) {
        K_SPINLOCK(&lock) {
            if (dirty) {
                memcpy(tx, peer, peer_len);
                tx_len = peer_len;
                tx_flags = saved ? PANIM_RELAY_KEEP : 0;
                passes = wanted_passes;
                dirty = false;
                wanted_passes = 0;
            }
        }
    }
    if (passes == 0) return;

    struct panim_relay_message message;
    panim_relay_message(tx, tx_len, tx_flags, next, &message);
    struct zmk_behavior_binding binding = {
        .behavior_dev = PANIM_RELAY_BEHAVIOR,
        .param1 = message.param1,
        .param2 = message.param2,
    };
    struct zmk_behavior_binding_event event = {.position = message.index,
                                               .timestamp = k_uptime_get()};
    /* Fails while no peripheral is connected; the next connection sends the design again. */
    zmk_split_central_invoke_behavior(SOURCE, &binding, event, true);

    if (++next < panim_relay_count(tx_len)) {
        k_work_schedule(&send_work, K_MSEC(MESSAGE_MS));
        return;
    }
    next = 0;
    passes--;
    bool newer;
    K_SPINLOCK(&lock) { newer = dirty; }
    if (newer) {
        k_work_schedule(&send_work, K_MSEC(MESSAGE_MS));
    } else if (passes) {
        k_work_schedule(&send_work, K_MSEC(PASS_GAP_MS));
    }
}

bool panim_relay_offer(const uint8_t *blob, uint16_t len) {
    bool changed = false;
    K_SPINLOCK(&lock) {
        changed = len != peer_len || (len && memcmp(blob, peer, len) != 0);
        if (changed) {
            if (len) memcpy(peer, blob, len);
            peer_len = len;
            saved = false;
        }
    }
    if (changed) request(CHANGE_PASSES, CHANGE_DELAY_MS);
    return changed;
}

size_t panim_relay_latest(uint8_t *out) {
    size_t len;
    K_SPINLOCK(&lock) {
        len = peer_len;
        memcpy(out, peer, len);
    }
    return len;
}

/* Signature of the peer's design in flash, 0 when none is stored. */
static uint32_t stored;

int panim_relay_write(bool keep) {
    int err = -ENOTSUP;
#if IS_ENABLED(CONFIG_SETTINGS)
    static uint8_t blob[PEER_MAX];
    static int64_t written_at = -PANIM_LIVE_STORE_INTERVAL_MS;
    size_t len = keep ? panim_relay_latest(blob) : 0;
    uint32_t signature = panim_live_signature(blob, len);
    if (signature != stored) {
        if (k_uptime_get() - written_at < PANIM_LIVE_STORE_INTERVAL_MS) return -EBUSY;
        err = len ? settings_save_one(SETTING, blob, len) : settings_delete(SETTING);
        written_at = k_uptime_get();
        if (err) return err;
        stored = signature;
    }
    err = 0;
    /* RESET already emptied `peer`; SAVE keeps it. Either way it now matches the flash, unless
     * a newer design arrived meanwhile: that one stays unsaved. */
    bool matches = false;
    K_SPINLOCK(&lock) {
        matches = panim_live_signature(peer, peer_len) == signature;
        if (matches) saved = true;
    }
    /* Sent again with the keep flag, so the peer stores it as well. */
    if (matches) request(CHANGE_PASSES, CHANGE_DELAY_MS);
#endif
    return err;
}

void panim_relay_start(void) {
    /* A wired split has no connection event; the peripheral powers up with this half. */
    request(CONNECT_PASSES, CONNECT_DELAY_MS);
}

int panim_relay_bootloader(void) {
    if (!panim_relay_connected()) return -ENOTCONN;
    /* ZMK's &bootloader behaviour runs on the peripheral when invoked there, as for a key on
     * that half; its name is fixed in app/dts/behaviors/reset.dtsi. */
    struct zmk_behavior_binding binding = {.behavior_dev = "bootload"};
    struct zmk_behavior_binding_event event = {.timestamp = k_uptime_get()};
    return zmk_split_central_invoke_behavior(SOURCE, &binding, event, true);
}

#if IS_ENABLED(CONFIG_ZMK_SPLIT_BLE)
/* Connections in which this half is the Bluetooth central: those go to peripheral halves. */
static atomic_t peers;

static bool to_peer(struct bt_conn *conn) {
    struct bt_conn_info info;
    return bt_conn_get_info(conn, &info) == 0 && info.role == BT_CONN_ROLE_CENTRAL;
}

static void connected(struct bt_conn *conn, uint8_t err) {
    if (err || !to_peer(conn)) return;
    atomic_inc(&peers);
    request(CONNECT_PASSES, CONNECT_DELAY_MS);
}

static void disconnected(struct bt_conn *conn, uint8_t reason) {
    if (to_peer(conn) && atomic_get(&peers) > 0) atomic_dec(&peers);
}

BT_CONN_CB_DEFINE(panim_relay_conn) = {
    .connected = connected,
    .disconnected = disconnected,
};

bool panim_relay_connected(void) {
    return atomic_get(&peers) > 0;
}
#else
/* A wired split cannot tell: the peripheral is assumed present. */
bool panim_relay_connected(void) {
    return true;
}
#endif

#if IS_ENABLED(CONFIG_SETTINGS)
/* Loaded before the display starts, so before anything else touches `peer`. */
static int on_setting(const char *name, size_t len, settings_read_cb read_cb, void *cb_arg) {
    if (strcmp(name, "design") != 0) return -ENOENT;
    if (len == 0 || len > sizeof(peer)) return 0;
    if (read_cb(cb_arg, peer, len) != (ssize_t)len) return 0;
    peer_len = len;
    stored = panim_live_signature(peer, len);
    return 0;
}
SETTINGS_STATIC_HANDLER_DEFINE(panim_peer, "panim_peer", NULL, on_setting, NULL, NULL);
#endif
