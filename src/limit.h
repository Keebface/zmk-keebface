/* Rate limits for what a program on the host can make the keyboard do over the live link. No
 * Zephyr dependencies, so the web tests run the same code.
 *
 * SPDX-License-Identifier: MIT */
#pragma once
#include <stdbool.h>
#include <stdint.h>

/* Flash: a store (the design of one half) takes STORE_BURST writes at once, then one more every
 * STORE_REFILL_MS. A 32 KB NVS partition then lasts for years even under a host that writes as
 * fast as it is allowed, while someone saving by hand never notices the limit. */
#define KEEBFACE_STORE_BURST 8
#define KEEBFACE_STORE_REFILL_MS 60000
/* GET and PEER_GET: one answer per request type in this time. */
#define KEEBFACE_REPORT_MS 250

/* A token bucket that allows `burst` events at once and gets one back every `refill_ms`. It
 * counts what was spent, so a bucket that is zero apart from its settings starts full. Times are
 * milliseconds of a 32-bit clock that may wrap. */
struct keebface_bucket {
    uint32_t refill_ms;
    uint8_t burst;
    uint8_t spent;
    uint32_t since_ms; /* when the oldest token still missing was spent, or last refilled */
};

/* Takes a token and returns true, or returns false when the bucket is empty. */
bool keebface_bucket_take(struct keebface_bucket *bucket, uint32_t now_ms);
