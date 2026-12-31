/* Every effect, in a fixed order: the position is the effect's id in a live design, so only
 * append. CMakeLists.txt and scripts/build-web.py read the names from this list.
 * SPDX-License-Identifier: MIT */
#pragma once

/* Kconfig id (CONFIG_ZMK_PANIM_EFFECT_<ID>), source file name in src/effects/. */
#define PANIM_EFFECTS(X) \
    X(PLASMA, plasma) \
    X(RULE30, rule30) \
    X(SIERPINSKI, sierpinski) \
    X(LISSAJOUS, lissajous) \
    X(METABALLS, metaballs) \
    X(STARFIELD, starfield) \
    X(MATRIX, matrix) \
    X(CUBE, cube) \
    X(ROTOZOOM, rotozoom) \
    X(RAIN, rain) \
    X(HELIX, helix) \
    X(PENDULUM, pendulum) \
    X(SPRING, spring) \
    X(CHLADNI, chladni) \
    X(WAVEFRONTS, wavefronts) \
    X(TREFOIL, trefoil) \
    X(SATURN, saturn) \
    X(TUNNEL, tunnel) \
    X(RIDGELINE, ridgeline) \
    X(GYROSCOPE, gyroscope) \
    X(SUNFLOWER, sunflower) \
    X(WINDTREE, windtree) \
    X(KOCH, koch) \
    X(DRAGON, dragon) \
    X(HILBERT, hilbert) \
    X(VORTEX, vortex) \
    X(MOIRE, moire) \
    X(VORONOI, voronoi) \
    X(TRUCHET, truchet) \
    X(KALEIDOSCOPE, kaleidoscope) \
    X(MOON, moon) \
    X(HOURGLASS, hourglass) \
    X(FOUNTAIN, fountain) \
    X(SHOAL, shoal) \
    X(GALTON, galton) \
    X(IMAGE, image)

#define EFFECT_ENUM(id, name) PANIM_EFFECT_##id,
enum panim_effect { PANIM_EFFECTS(EFFECT_ENUM) PANIM_EFFECT_COUNT };
#undef EFFECT_ENUM
