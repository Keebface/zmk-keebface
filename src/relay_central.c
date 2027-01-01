/* Relay, central side: keeps the peripheral half's design and sends it over the split link.
 *
 * Nothing comes back from the peripheral, so this half is the source of truth: it holds the
 * peripheral's design in RAM, stores it in flash on SAVE, and sends it again whenever the
 * peripheral connects and after every change. Each send repeats the transfer (relay.h), with a
 * pause in between, so a message lost on the way is filled in by the next pass.
 *
 * A program on the host decides how often the design changes, so the sending is bounded here:
 * messages leave one at a time from panim_live_queue, paced by how quickly ZMK takes them
 * (panim_relay_pace), a new design waits for the pass under way, only the newest waiting design
 * is sent, and every pass is followed by at least PASS_REST_MS of quiet on the link.
 *
 * SPDX-License-Identifier: MIT */
#include <zephyr/kernel.h>
#include <zephyr/settings/settings.h>
#include <zephyr/sys/atomic.h>
#include <string.h>
#include <zmk/behavior.h>
#include <zmk/split/central.h>
#include "limit.h"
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
#define PASS_GAP_MS 2000
#define PASS_REST_MS 1000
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

/* panim_live_queue only: the transfer under way. */
static uint8_t tx[PEER_MAX];
static uint16_t tx_len;
static uint8_t tx_flags;
static int next, passes;
static struct panim_relay_pacer pacer;
static int64_t rested_at; /* when the link may carry the next pass */

/* Does nothing while the send is scheduled already. */
static void send_later(uint32_t delay_ms) {
    k_work_schedule_for_queue(&panim_live_queue, &send_work, K_MSEC(delay_ms));
}

static void request(int count, int delay_ms) {
    K_SPINLOCK(&lock) {
        dirty = true;
        wanted_passes = MAX(wanted_passes, count);
    }
    /* A transfer under way picks up the change after its pass. */
    send_later(delay_ms);
}

static void send_pass(struct k_work *item) {
    if (next == 0) {
        int64_t rest = rested_at - k_uptime_get();
        if (rest > 0) {
            send_later(rest);
            return;
        }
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
    int64_t start = k_uptime_get();
    zmk_split_central_invoke_behavior(SOURCE, &binding, event, true);
    uint32_t gap = panim_relay_pace(&pacer, (uint32_t)(k_uptime_get() - start));

    if (++next < panim_relay_count(tx_len)) {
        send_later(gap);
        return;
    }
    next = 0;
    passes--;
    rested_at = k_uptime_get() + MAX(gap, PASS_REST_MS);
    bool newer;
    K_SPINLOCK(&lock) { newer = dirty; }
    if (newer || passes) send_later(MAX(gap, newer ? PASS_REST_MS : PASS_GAP_MS));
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

#if IS_ENABLED(CONFIG_SETTINGS)
/* What flash holds for the peer, 0 bytes when nothing is stored; compared byte for byte, as in
 * panim_live_write(). */
static uint8_t stored[PEER_MAX];
static uint16_t stored_len;
#endif

int panim_relay_write(bool keep) {
    int err = -ENOTSUP;
#if IS_ENABLED(CONFIG_SETTINGS)
    BUILD_ASSERT(PEER_MAX <= PANIM_LIVE_SCRATCH);
    uint8_t *blob = panim_live_scratch;
    static struct panim_bucket budget = {.refill_ms = PANIM_STORE_REFILL_MS,
                                         .burst = PANIM_STORE_BURST};
    size_t len = keep ? panim_relay_latest(blob) : 0;
    if (len != stored_len || memcmp(blob, stored, len) != 0) {
        if (!panim_bucket_take(&budget, k_uptime_get_32())) return -EBUSY;
        err = len ? settings_save_one(SETTING, blob, len) : settings_delete(SETTING);
        if (err) return err;
        memcpy(stored, blob, len);
        stored_len = len;
    }
    err = 0;
    /* RESET already emptied `peer`; SAVE keeps it. Either way it now matches the flash, unless
     * a newer design arrived meanwhile: that one stays unsaved. An unchanged design already
     * saved is not sent again, so repeated SAVEs cost nothing. */
    bool resend = false;
    K_SPINLOCK(&lock) {
        resend = !saved && peer_len == stored_len && memcmp(peer, stored, peer_len) == 0;
        if (resend) saved = true;
    }
    /* Sent again with the keep flag, so the peer stores it as well. */
    if (resend) request(CHANGE_PASSES, CHANGE_DELAY_MS);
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
    memcpy(stored, peer, len);
    stored_len = len;
    return 0;
}
SETTINGS_STATIC_HANDLER_DEFINE(panim_peer, "panim_peer", NULL, on_setting, NULL, NULL);
#endif
