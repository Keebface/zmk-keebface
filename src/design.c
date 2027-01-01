/* SPDX-License-Identifier: MIT */
#include "design.h"
#include <string.h>

int keebface_widget_size(int id, int style, uint8_t *width, uint8_t *height) {
#define STYLED(widget, index, sid, label, w, h)                                           \
    if (id == KEEBFACE_##widget && style == index) {                                         \
        *width = w;                                                                       \
        *height = h;                                                                      \
        return 0;                                                                         \
    }
#define PLAIN(wid, label, w, h, remote, styles)                                           \
    styles(STYLED) if (id == KEEBFACE_##wid && style == 0) {                                 \
        *width = w;                                                                       \
        *height = h;                                                                      \
        return 0;                                                                         \
    }
    KEEBFACE_WIDGETS(PLAIN)
#undef PLAIN
#undef STYLED
    return -1;
}

enum keebface_design_error keebface_design_decode(const uint8_t *blob, size_t len, int screen_w,
                                            int screen_h, struct keebface_design *out) {
    if (len < 1 || blob[0] < KEEBFACE_DESIGN_VERSION_OLDEST || blob[0] > KEEBFACE_DESIGN_VERSION) {
        return KEEBFACE_DESIGN_VERSION_UNKNOWN;
    }
    if (len < KEEBFACE_DESIGN_HEADER) return KEEBFACE_DESIGN_TRUNCATED;
    if (blob[1] & ~7) return KEEBFACE_DESIGN_BAD_FLAGS;

    *out = (struct keebface_design){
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
    if (out->effect != KEEBFACE_EFFECT_NONE) {
        if (out->effect >= KEEBFACE_EFFECT_COUNT) return KEEBFACE_DESIGN_BAD_EFFECT;
        if (out->w < KEEBFACE_EFFECT_MIN || out->h < KEEBFACE_EFFECT_MIN ||
            out->x + out->w > screen_w || out->y + out->h > screen_h) {
            return KEEBFACE_DESIGN_BAD_RECTANGLE;
        }
        if (out->frame_ms < KEEBFACE_FRAME_MS_MIN || out->frame_ms > KEEBFACE_FRAME_MS_MAX) {
            return KEEBFACE_DESIGN_BAD_FRAME_TIME;
        }
        if (out->effect == KEEBFACE_EFFECT_IMAGE) image = ((size_t)out->w * out->h + 7) / 8;
    }

    size_t count = blob[9];
    if (count > KEEBFACE_COUNT) return KEEBFACE_DESIGN_BAD_WIDGET;
    if (len != KEEBFACE_DESIGN_HEADER + 4 * count + image) return KEEBFACE_DESIGN_BAD_LENGTH;

    for (int id = 0; id < KEEBFACE_COUNT; id++) out->widgets[id].x = -1;
    for (size_t i = 0; i < count; i++) {
        const uint8_t *entry = blob + KEEBFACE_DESIGN_HEADER + 4 * i;
        if (entry[0] >= KEEBFACE_COUNT) return KEEBFACE_DESIGN_BAD_WIDGET;
        struct keebface_place *place = &out->widgets[entry[0]];
        if (place->x >= 0) return KEEBFACE_DESIGN_BAD_WIDGET; /* listed twice */
        if (keebface_widget_size(entry[0], entry[3], &place->width, &place->height) ||
            entry[1] + place->width > screen_w || entry[2] + place->height > screen_h) {
            return KEEBFACE_DESIGN_BAD_WIDGET;
        }
        place->x = entry[1];
        place->y = entry[2];
        place->style = entry[3];
    }

    if (image) {
        out->image = blob + KEEBFACE_DESIGN_HEADER + 4 * count;
        int spare = (int)(image * 8) - out->w * out->h;
        if (out->image[image - 1] & ((1 << spare) - 1)) return KEEBFACE_DESIGN_BAD_IMAGE;
    }
    return KEEBFACE_DESIGN_OK;
}

size_t keebface_design_encode(const struct keebface_design *d, uint8_t *out) {
    size_t image = 0;
    if (d->effect == KEEBFACE_EFFECT_IMAGE) {
        if (!d->image) return 0;
        image = ((size_t)d->w * d->h + 7) / 8;
    }
    const uint8_t head[KEEBFACE_DESIGN_HEADER] = {
        KEEBFACE_DESIGN_VERSION, d->invert | d->flip << 1 | d->invert_screen << 2, d->effect, d->x,
        d->y, d->w, d->h, d->frame_ms & 0xFF, d->frame_ms >> 8};
    memcpy(out, head, sizeof(head));
    uint8_t *next = out + sizeof(head);
    for (int id = 0; id < KEEBFACE_COUNT; id++) {
        const struct keebface_place *place = &d->widgets[id];
        if (place->x < 0) continue;
        const uint8_t entry[] = {id, place->x, place->y, place->style};
        memcpy(next, entry, sizeof(entry));
        next += sizeof(entry);
        out[9]++;
    }
    if (image) memcpy(next, d->image, image);
    return next + image - out;
}
