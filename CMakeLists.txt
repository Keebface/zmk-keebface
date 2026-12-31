if(CONFIG_ZMK_PANIM)
    zephyr_library()
    zephyr_library_include_directories(${ZEPHYR_LVGL_MODULE_DIR})
    zephyr_library_include_directories(${APPLICATION_SOURCE_DIR}/include)
    zephyr_library_include_directories(src)

    zephyr_library_sources(src/panim.c src/raster.c)
    zephyr_library_sources_ifdef(CONFIG_ZMK_PANIM_LAYOUT src/layout.c src/widgets.c)
    zephyr_library_sources_ifdef(CONFIG_ZMK_PANIM_STANDALONE src/screen_standalone.c)
    zephyr_library_sources_ifdef(CONFIG_ZMK_PANIM_LIVE src/design.c src/wire.c src/live.c)

    # src/effects.h lists every effect as X(KCONFIG_ID, file_name).
    file(READ src/effects.h effect_list)
    string(REGEX MATCHALL "X\\([A-Z0-9_]+, [a-z0-9_]+\\)" effect_rows "${effect_list}")
    foreach(row ${effect_rows})
        string(REGEX MATCH "X\\(([A-Z0-9_]+), ([a-z0-9_]+)\\)" unused "${row}")
        set(id ${CMAKE_MATCH_1})
        set(source src/effects/${CMAKE_MATCH_2}.c)
        if(CONFIG_ZMK_PANIM_LIVE)
            # Live mode compiles every effect, each under its own function names.
            zephyr_library_sources(${source})
            set_source_files_properties(${source} PROPERTIES COMPILE_DEFINITIONS
                "panim_effect_init=panim_fx_${CMAKE_MATCH_2}_init;panim_effect_render=panim_fx_${CMAKE_MATCH_2}_render")
        elseif(CONFIG_ZMK_PANIM_EFFECT_${id})
            zephyr_library_sources(${source})
        endif()
    endforeach()
endif()
