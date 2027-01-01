/* Every effect, in a fixed order: the position is the effect's id in a live design, so only
 * append. CMakeLists.txt and scripts/build-web.py read the names from this list.
 * SPDX-License-Identifier: MIT */
#pragma once

/* Kconfig id (CONFIG_ZMK_KEEBFACE_EFFECT_<ID>), source file name in src/effects/. */
#define KEEBFACE_EFFECTS(X) \
    X(PLASMA, plasma) \
    X(LISSAJOUS, lissajous) \
    X(METABALLS, metaballs) \
    X(STARFIELD, starfield) \
    X(MATRIX, matrix) \
    X(CUBE, cube) \
    X(ROTOZOOM, rotozoom) \
    X(HELIX, helix) \
    X(PENDULUM, pendulum) \
    X(CHLADNI, chladni) \
    X(WAVEFRONTS, wavefronts) \
    X(TREFOIL, trefoil) \
    X(SATURN, saturn) \
    X(TUNNEL, tunnel) \
    X(RIDGELINE, ridgeline) \
    X(GYROSCOPE, gyroscope) \
    X(KOCH, koch) \
    X(HILBERT, hilbert) \
    X(VORTEX, vortex) \
    X(MOIRE, moire) \
    X(VORONOI, voronoi) \
    X(TRUCHET, truchet) \
    X(KALEIDOSCOPE, kaleidoscope) \
    X(MOON, moon) \
    X(SHOAL, shoal) \
    X(IMAGE, image)

#define EFFECT_ENUM(id, name) KEEBFACE_EFFECT_##id,
enum keebface_effect { KEEBFACE_EFFECTS(EFFECT_ENUM) KEEBFACE_EFFECT_COUNT };
#undef EFFECT_ENUM
