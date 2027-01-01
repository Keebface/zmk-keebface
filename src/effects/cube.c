/* Rotating wireframe cube, true 3D about a tilted axis.
 * SPDX-License-Identifier: MIT */
#include <math.h>
#include "keebface.h"

static const float axis[3] = {0.7562f, 0.4159f, 0.2646f}; /* normalized */
static float verts[8][3];
static uint8_t edges[12][2];

void keebface_effect_init(void) {
    int e = 0;
    for (int i = 0; i < 8; i++) {
        verts[i][0] = (i & 1) ? 1.f : -1.f;
        verts[i][1] = (i & 2) ? 1.f : -1.f;
        verts[i][2] = (i & 4) ? 1.f : -1.f;
        for (int b = 0; b < 3; b++) {
            int j = i | (1 << b);
            if (j != i) {
                edges[e][0] = i;
                edges[e][1] = j;
                e++;
            }
        }
    }
}

void keebface_effect_render(struct keebface_fb *fb, uint32_t frame) {
    float th = frame * 0.131f;
    float c = cosf(th), s = sinf(th);
    float scale = KEEBFACE_W * 0.6f;
    int px[8], py[8];
    for (int i = 0; i < 8; i++) {
        float x = verts[i][0], y = verts[i][1], z = verts[i][2];
        float dot = x * axis[0] + y * axis[1] + z * axis[2];
        float cx = axis[1] * z - axis[2] * y;
        float cy = axis[2] * x - axis[0] * z;
        float cz = axis[0] * y - axis[1] * x;
        float rx = x * c + cx * s + axis[0] * dot * (1 - c);
        float ry = y * c + cy * s + axis[1] * dot * (1 - c);
        float rz = z * c + cz * s + axis[2] * dot * (1 - c);
        float f = scale / (rz + 3.2f);
        px[i] = KEEBFACE_W / 2 + (int)(rx * f);
        py[i] = KEEBFACE_H / 2 + (int)(ry * f);
    }
    for (int e = 0; e < 12; e++) {
        keebface_line(fb, px[edges[e][0]], py[edges[e][0]], px[edges[e][1]], py[edges[e][1]]);
    }
}
