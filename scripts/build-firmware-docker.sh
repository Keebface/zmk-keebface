#!/usr/bin/env bash
# Builds prebuilt firmware on this machine in the same container and script as CI.
#
#   scripts/build-firmware-docker.sh [variant...]
#
# Needs Docker, Node.js and the WebAssembly build (python3 scripts/build-web.py), which provides the
# widget list. ZMK_WORKSPACE, CCACHE_DIR and FIRMWARE_OUT work as in build-firmware.sh; the first run
# downloads ZMK and Zephyr into the workspace, later runs reuse it and the compiler cache.
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
# Keep in step with the firmware job in .github/workflows/pages.yml.
image=zmkfirmware/zmk-build-arm:4.1@sha256:edb1c953438c6f720ddb79c3762f3972013b7fbbaf4fff3592fc869983e7afc5
workspace=${ZMK_WORKSPACE:-$repo/tmp/zmk-workspace}
out=${FIRMWARE_OUT:-$repo/tmp/firmware}
ccache=${CCACHE_DIR:-$repo/tmp/ccache}
mkdir -p "$workspace" "$out" "$ccache"

node "$repo/scripts/firmware.mjs" configs "$out/configs" > /dev/null

# The same paths inside as outside: build directories record absolute paths and stay valid between runs.
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$repo:$repo" -v "$workspace:$workspace" -v "$out:$out" -v "$ccache:$ccache" \
  -e ZMK_WORKSPACE="$workspace" -e FIRMWARE_OUT="$out" -e CCACHE_DIR="$ccache" \
  "$image" "$repo/scripts/build-firmware.sh" "$out/configs" "$@"
