/* SPDX-License-Identifier: MIT */
#include "limit.h"

/* Gives back the tokens that have refilled since `since_ms`. */
static void refill(struct keebface_bucket *bucket, uint32_t now_ms) {
    if (!bucket->spent) return;
    uint32_t back = (now_ms - bucket->since_ms) / bucket->refill_ms;
    if (back >= bucket->spent) {
        bucket->spent = 0;
    } else {
        bucket->spent -= back;
        bucket->since_ms += back * bucket->refill_ms;
    }
}

bool keebface_bucket_take(struct keebface_bucket *bucket, uint32_t now_ms) {
    refill(bucket, now_ms);
    if (bucket->spent >= bucket->burst) return false;
    if (bucket->spent++ == 0) bucket->since_ms = now_ms;
    return true;
}

