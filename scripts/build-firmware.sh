#!/usr/bin/env bash
# Builds prebuilt firmware variants inside ZMK's build container (zmkfirmware/zmk-build-arm). CI runs
# it in the container; scripts/build-firmware-docker.sh runs it locally through Docker.
#
#   scripts/build-firmware.sh <configs dir> [variant...]
#
# <configs dir> is the output of `node scripts/firmware.mjs configs`; without variants, all of them
# are built. Caches and output come from the environment, by default under tmp/ of the repository:
#   ZMK_WORKSPACE  west workspace, created on the first run, updated only when its manifest changes
#   CCACHE_DIR     compiler cache
#   FIRMWARE_OUT   the .uf2 files, revisions.txt with the commit of every west project, and build/
#                  with one build directory per file: a rebuild recompiles what changed, and no
#                  directory serves two variants
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
configs=$(cd "${1:?usage: build-firmware.sh <configs dir> [variant...]}" && pwd)
shift
workspace=${ZMK_WORKSPACE:-$repo/tmp/zmk-workspace}
out=${FIRMWARE_OUT:-$repo/tmp/firmware}
export CCACHE_DIR=${CCACHE_DIR:-$repo/tmp/ccache}
# ccache 4.9 looks for -specs=picolibc.specs as a file and then refuses to cache anything. The spec is
# the Zephyr SDK's own and the same in every build; the headers it selects are still hashed.
export CCACHE_IGNOREOPTIONS='-specs=*'
# The checkout and the caches can belong to another user than the container's (bind mounts, CI cache).
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0='*'

if [ $# -eq 0 ]; then
  for targets in "$configs"/*/targets.tsv; do set -- "$@" "$(basename "$(dirname "$targets")")"; done
fi
for variant in "$@"; do
  [ -f "$configs/$variant/targets.tsv" ] || { echo "Unknown variant: $variant" >&2; exit 1; }
done

mkdir -p "$workspace/config" "$out/build" "$CCACHE_DIR"
cd "$workspace"
cp "$configs/west.yml" config/west.yml
[ -d .west ] || west init -l config
# The exported manifest pins this module at main. West skips that project and every build loads
# the checkout as an extra module instead, so the firmware is built from the commit at hand.
# Set on every run: a workspace made before the module was renamed still filters the old name.
west config manifest.project-filter -- -zmk-keebface
# A stamp, not the manifest itself, records the last complete update: an interrupted one runs again.
if ! cmp -s config/west.yml .west/updated.yml; then
  west update --fetch-opt=--filter=tree:0
  cp config/west.yml .west/updated.yml
fi
# Registers Zephyr's CMake package in the home folder, which does not outlive the container.
west zephyr-export > /dev/null
# ZMK takes Zephyr from a branch: record the commits actually built, for firmware/index.json.
# The manifest repository (config) is not a git checkout and has no commit.
mapfile -t projects < <(west list -f '{name}' | grep -vx manifest)
west list -f '{name} {sha}' "${projects[@]}" > "$out/revisions.txt"

for variant in "$@"; do
  # The generated Miryoku keymap includes ../miryoku_zmk, relative to the config folder.
  ln -sfn "$workspace/miryoku_zmk" "$configs/$variant/miryoku_zmk"
  # The snippet column is empty for a build without one, such as settings_reset.
  while IFS=$'\t' read -r name board shield snippet; do
    echo "::group::$name"
    dir=$out/build/$name
    args=(-b "$board" ${snippet:+-S "$snippet"} -- -DSHIELD="$shield" -DZMK_CONFIG="$configs/$variant/config" -DZMK_EXTRA_MODULES="$repo")
    # CMake runs again only when the arguments changed; ninja itself reconfigures when a .conf,
    # overlay or keymap file changed. Passing the arguments every time would reconfigure every time.
    if [ -f "$dir/build.ninja" ] && [ "$(cat "$dir/keebface-args" 2>/dev/null)" = "${args[*]}" ]; then
      west build -d "$dir"
    else
      # New arguments start over: a snippet added to or removed from an existing build is not reliably picked up.
      west build -p always -s zmk/app -d "$dir" "${args[@]}"
      echo "${args[*]}" > "$dir/keebface-args"
    fi
    cp "$dir/zephyr/zmk.uf2" "$out/$name.uf2"
    echo "::endgroup::"
  done < "$configs/$variant/targets.tsv"
done
