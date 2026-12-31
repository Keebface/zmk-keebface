/* SPDX-License-Identifier: MIT */
#include "design.h"
#include <string.h>

int panim_widget_size(int id, int style, uint8_t *width, uint8_t *height) {
#define STYLED(widget, index, sid, label, w, h)                                           \
    if (id == PANIM_##widget && style == index) {                                         \
        *width = w;                                                                       \
        *height = h;                                                                      \
        return 0;                                                                         \
    }
#define PLAIN(wid, label, w, h, remote, styles)                                           \
    styles(STYLED) if (id == PANIM_##wid && style == 0) {                                 \
        *width = w;                                                                       \
        *height = h;                                                                      \
        return 0;                                                                         \
    }
    PANIM_WIDGETS(PLAIN)
#undef PLAIN
#undef STYLED
    return -1;
}

enum panim_design_error panim_design_decode(const uint8_t *blob, size_t len, int screen_w,
                                            int screen_h, struct panim_design *out) {
    if (len < 1 || blob[0] < PANIM_DESIGN_VERSION_OLDEST || blob[0] > PANIM_DESIGN_VERSION) {
        return PANIM_DESIGN_VERSION_UNKNOWN;
    }
    if (len < PANIM_DESIGN_HEADER) return PANIM_DESIGN_TRUNCATED;
    if (blob[1] & ~7) return PANIM_DESIGN_BAD_FLAGS;

    *out = (struct panim_design){
        .invert = blob[1] & 1,
        .flip = (blob[1] >> 1) & 1,
        .invert_screen = (blob[1] >> 2) & 1,
        .effect = blob[2],
        .x = blob[3],
        .y = blob[4],
        .w = blob[5],
        .h = blob[6],
        .frame_ms = blob[7] | blob[8] << 8,
    };
    size_t image = 0;
    if (out->effect != PANIM_EFFECT_NONE) {
        if (out->effect >= PANIM_EFFECT_COUNT) return PANIM_DESIGN_BAD_EFFECT;
        if (out->w < PANIM_EFFECT_MIN || out->h < PANIM_EFFECT_MIN ||
            out->x + out->w > screen_w || out->y + out->h > screen_h) {
            return PANIM_DESIGN_BAD_RECTANGLE;
        }
        if (out->frame_ms < PANIM_FRAME_MS_MIN || out->frame_ms > PANIM_FRAME_MS_MAX) {
            return PANIM_DESIGN_BAD_FRAME_TIME;
        }
        if (out->effect == PANIM_EFFECT_IMAGE) image = ((size_t)out->w * out->h + 7) / 8;
    }

    size_t count = blob[9];
    if (count > PANIM_COUNT) return PANIM_DESIGN_BAD_WIDGET;
    if (len != PANIM_DESIGN_HEADER + 4 * count + image) return PANIM_DESIGN_BAD_LENGTH;

    for (int id = 0; id < PANIM_COUNT; id++) out->widgets[id].x = -1;
    for (size_t i = 0; i < count; i++) {
        const uint8_t *entry = blob + PANIM_DESIGN_HEADER + 4 * i;
        if (entry[0] >= PANIM_COUNT) return PANIM_DESIGN_BAD_WIDGET;
        struct panim_place *place = &out->widgets[entry[0]];
        if (place->x >= 0) return PANIM_DESIGN_BAD_WIDGET; /* listed twice */
        if (panim_widget_size(entry[0], entry[3], &place->width, &place->height) ||
            entry[1] + place->width > screen_w || entry[2] + place->height > screen_h) {
            return PANIM_DESIGN_BAD_WIDGET;
        }
        place->x = entry[1];
        place->y = entry[2];
        place->style = entry[3];
    }

    if (image) {
        out->image = blob + PANIM_DESIGN_HEADER + 4 * count;
        int spare = (int)(image * 8) - out->w * out->h;
        if (out->image[image - 1] & ((1 << spare) - 1)) return PANIM_DESIGN_BAD_IMAGE;
    }
    return PANIM_DESIGN_OK;
}

size_t panim_design_encode(const struct panim_design *d, uint8_t *out) {
    size_t image = 0;
    if (d->effect == PANIM_EFFECT_IMAGE) {
        if (!d->image) return 0;
        image = ((size_t)d->w * d->h + 7) / 8;
    }
    const uint8_t head[PANIM_DESIGN_HEADER] = {
        PANIM_DESIGN_VERSION, d->invert | d->flip << 1 | d->invert_screen << 2, d->effect, d->x,
        d->y, d->w, d->h, d->frame_ms & 0xFF, d->frame_ms >> 8};
    memcpy(out, head, sizeof(head));
    uint8_t *next = out + sizeof(head);
    for (int id = 0; id < PANIM_COUNT; id++) {
        const struct panim_place *place = &d->widgets[id];
        if (place->x < 0) continue;
        const uint8_t entry[] = {id, place->x, place->y, place->style};
        memcpy(next, entry, sizeof(entry));
        next += sizeof(entry);
        out[9]++;
    }
    if (image) memcpy(next, d->image, image);
    return next + image - out;
}
