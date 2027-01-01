// Turns a design into ZMK configuration: .conf lines per half and a complete zmk-config folder.
import {displayName, shareable} from './model.js'

const alphas = ['AZERTY','BEAKL15','Colemak','ColemakDHK','Dvorak','Halmak','QWERTY','QWERTZ','Workman']
export const miryokuOptions = {
  alphas: {label:'Base layer alphas', fallback:'Colemak-DH', values:alphas},
  extra: {label:'Extra layer alphas', fallback:'QWERTY', values:[...alphas.slice(0,3),'ColemakDH',...alphas.slice(3)]},
  tap: {label:'Tap layer alphas', fallback:'Colemak-DH', values:alphas},
  nav: {label:'Navigation', fallback:'Home position', values:['invertedT','vi']},
  clipboard: {label:'Clipboard keys', fallback:'Fun cluster', values:['Mac','Win']},
  layers: {label:'Layer thumbs', fallback:'Standard', values:['Flip']},
}
export const keymaps = {default:'Stock keymap of the keyboard', miryoku:'Miryoku',
  repo:'From a GitHub repository', own:'My own keymap: paste or upload'}
const sideNames = ['left','right']
// ZMK's own headers. Anything else comes from a file or module that the exported folder lacks.
const zmkInclude = /^(behaviors\.dtsi|dt-bindings\/.+|input\/processors\.dtsi)$/

// The USB serial port of live mode, as in the module's README.
const liveOverlay = `/ { chosen { panim,live-uart = &panim_live_uart; }; };
&zephyr_udc0 {
    panim_live_uart: panim_live_uart {
        compatible = "zephyr,cdc-acm-uart";
    };
};
`

/** ZMK's snippet that gives ZMK Studio a USB serial port on the central half. */
export const studioSnippet = 'studio-rpc-usb-uart'
/** The keymaps this exporter writes itself. They have no &studio_unlock key, so ZMK Studio's lock stays off. */
const generatedKeymaps = ['default', 'miryoku']
/** ZMK's documentation for setting up its build tools without a container. */
export const nativeSetup = 'https://zmk.dev/docs/development/local-toolchain/setup/native'
/** ZMK's build container for build-local.sh, pinned as in .github/workflows/pages.yml (a test keeps them equal). */
export const buildImage = 'zmkfirmware/zmk-build-arm:4.1@sha256:edb1c953438c6f720ddb79c3762f3972013b7fbbaf4fff3592fc869983e7afc5'

/** Labels of the Miryoku options set away from their default while a fork is the Miryoku source. */
export const forkOverrides = ({keymap, fork, miryoku}) => keymap === 'miryoku' && fork.repo
  ? Object.keys(miryokuOptions).filter(k => miryoku[k]).map(k => miryokuOptions[k].label) : []

/** True for a full 40-character commit hash, the only revision that cannot move. */
export const fullCommit = revision => /^[0-9a-f]{40}$/i.test(revision)

/** Text as literal Markdown: HTML characters become entities, Markdown punctuation is backslash-escaped.
 *  GitHub also links bare web addresses, so "www." and "://" are broken up too (checked against
 *  GitHub's renderer; a mail address still becomes a mailto link, which no escape prevents). */
export const markdownText = text => text
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/[\\`*_{}\[\]()#+!|~]/g, c => '\\' + c)
  .replace(/:(?=\/\/)/g, '\\:').replace(/www(?=\.)/gi, www => www + '\\')


// The exported folder's own build script. It cannot use this repository's scripts: the folder is all the user
// has. It reads the builds from build.yaml, so the two never disagree, and takes only values made of the
// characters that ZMK board, shield and snippet names use, so nothing from the file runs as shell code.
export const buildLocal = `#!/bin/sh
# Builds the firmware of this folder on your own computer, without GitHub.
#
#   sh build-local.sh            uses your ZMK build environment if you have one, else Docker or Podman
#   sh build-local.sh --native   uses your ZMK build environment (west, cmake, ninja, a Zephyr toolchain)
#   sh build-local.sh --docker   uses ZMK's build container through Docker or Podman
#
# The first run downloads ZMK and Zephyr into build-cache/ in this folder; later runs reuse them and a
# compiler cache. The .uf2 files land in firmware/, one per entry of build.yaml. Delete build-cache/
# to free the space or to start over.
set -eu

# ZMK's build container, pinned to the image Keebface Studio builds its own firmware with.
image=${buildImage}
here=$(cd "$(dirname "$0")" && pwd)
setup=${nativeSetup}

# The build itself, the same for both ways: $1 is this folder as the build sees it.
build() {
  root=$1
  cache=$root/build-cache
  workspace=$cache/workspace
  export CCACHE_DIR="$cache/ccache"
  # ccache refuses to cache a compile with -specs=picolibc.specs; the spec is the same in every build.
  export CCACHE_IGNOREOPTIONS='-specs=*'
  # The folder can belong to another user than the build's (a container): let git work in it all the same.
  export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0='*'
  mkdir -p "$workspace" "$CCACHE_DIR" "$root/firmware"

  # build.yaml as Keebface Studio writes it: a "- board:" line per build, then "shield:" and an optional
  # "snippet:". Other keys are ignored. Only values made of the characters of ZMK board, shield and
  # snippet names are taken, so nothing from the file runs as shell code. This does not make a folder
  # from someone else safe to build: west.yml and the config decide what code the build runs.
  board='' shield='' snippet=''
  while IFS= read -r line || [ -n "$line" ]; do
    line=$(printf '%s' "$line" | tr -d '\\r')
    case $line in
      *'- board: '*) [ -z "$board" ] || entry; board=\${line#*board: } shield='' snippet='' ;;
      *' shield: '*) shield=\${line#*shield: } ;;
      *' snippet: '*) snippet=\${line#*snippet: } ;;
    esac
  done < "$root/build.yaml" > "$cache/builds.tsv"
  [ -z "$board" ] || entry >> "$cache/builds.tsv"

  # The workspace gets a copy of config/, fresh on every run, with the times kept so that only changed
  # files rebuild. A Miryoku keymap includes ../miryoku_zmk, which west checks out next to that copy.
  rm -rf "$workspace/config"
  cp -Rp "$root/config" "$workspace/config"
  cd "$workspace"
  [ -d .west ] || west init -l config
  # A stamp records the last complete update: an interrupted one runs again, an unchanged one is skipped.
  if ! cmp -s config/west.yml .west/updated.yml; then
    west update --fetch-opt=--filter=tree:0 < /dev/null
    cp config/west.yml .west/updated.yml
  fi
  west zephyr-export > /dev/null

  tab=$(printf '\\t')
  while IFS=$tab read -r board shield snippet; do
    # Named after the first shield of the entry, the keyboard half.
    name=\${shield%% *}
    case $name in *[!A-Za-z0-9_-]*) echo "build.yaml: unexpected shield '$name'" >&2; exit 1 ;; esac
    dir=$cache/build/$name
    set -- -b "$board"
    [ -z "$snippet" ] || set -- "$@" -S "$snippet"
    set -- "$@" -- -DSHIELD="$shield" -DZMK_CONFIG="$workspace/config"
    echo "== Building $name"
    # With unchanged arguments ninja rebuilds only what changed; new arguments start the build over.
    if [ -f "$dir/build.ninja" ] && [ "$(cat "$dir/keebface-args" 2> /dev/null)" = "$*" ]; then
      west build -d "$dir" < /dev/null
    else
      west build -p always -s zmk/app -d "$dir" "$@" < /dev/null
      echo "$*" > "$dir/keebface-args"
    fi
    cp "$dir/zephyr/zmk.uf2" "$root/firmware/$name.uf2"
    echo "== firmware/$name.uf2"
  done < "$cache/builds.tsv"
}

# No '..' either, so that a file name made from a shield cannot point outside firmware/ or build-cache/.
valid() { case $1 in '' | *..* | *[!A-Za-z0-9_@/.\\ -]*) return 1 ;; esac; }
entry() {
  for value in "$board" "$shield" \${snippet:+"$snippet"}; do
    valid "$value" || { echo "build.yaml: unexpected value '$value'" >&2; exit 1; }
  done
  printf '%s\\t%s\\t%s\\n' "$board" "$shield" "$snippet"
}

# A ZMK build environment has these tools. dtc is optional (ZMK's own build container has none), and a
# missing Zephyr toolchain is left to west build to report.
native() {
  missing=''
  for tool in west cmake ninja; do command -v "$tool" > /dev/null 2>&1 || missing="$missing $tool"; done
  [ -z "$missing" ]
}
engine() {
  if command -v docker > /dev/null 2>&1; then echo docker
  elif command -v podman > /dev/null 2>&1; then echo podman
  else return 1
  fi
}
container() {
  # Run as you, so that the files the build writes belong to you. The container runs this script again
  # with --inside, which builds with this folder at /keebface.
  case $1 in
    docker) set -- docker run --rm --user "$(id -u):$(id -g)" ;;
    podman) set -- podman run --rm --userns=keep-id ;;
  esac
  echo "== Building in ZMK's build container ($1)"
  exec "$@" -e HOME=/tmp -v "$here:/keebface" -w /keebface "$image" sh /keebface/build-local.sh --inside
}
nothing() {
  echo "This script needs a ZMK build environment or Docker. Either:" >&2
  echo "  - install Docker Desktop (https://www.docker.com) or Podman, and run it again; or" >&2
  echo "  - set up ZMK's build tools on this computer: $setup" >&2
  [ -z "\${missing:-}" ] || echo "Not found on this computer:$missing" >&2
  exit 1
}

case \${1:-} in
  --inside) build /keebface ;;
  --native) native || nothing; echo "== Building with the ZMK build environment on this computer"; build "$here" ;;
  --docker) e=$(engine) || nothing; container "$e" ;;
  '') if native; then echo "== Building with the ZMK build environment on this computer"; build "$here"
      elif e=$(engine); then container "$e"
      else nothing
      fi ;;
  *) echo "Usage: sh build-local.sh [--native | --docker]" >&2; exit 2 ;;
esac
`

export function exporter(widgets, hardware) {
  const find = (list, id) => hardware[list].find(entry => entry.id === id)

  function halfConf(doc, n) {
    const side = doc.sides[n]
    const effect = side.items.find(i => !widgets[i.key])
    const lines = ['# ' + sideNames[n] + ' half, ' + side.w + 'x' + side.h + ' px portrait']
    if (effect) {
      lines.push('CONFIG_ZMK_PANIM_EFFECT_' + effect.key.toUpperCase() + '=y',
        'CONFIG_ZMK_PANIM_WIDTH=' + effect.w, 'CONFIG_ZMK_PANIM_HEIGHT=' + effect.h,
        'CONFIG_ZMK_PANIM_LEFT=' + effect.x, 'CONFIG_ZMK_PANIM_TOP=' + effect.y,
        'CONFIG_ZMK_PANIM_FRAME_MS=' + effect.ms)
      if (effect.invert) lines.push('CONFIG_ZMK_PANIM_INVERT=y')
      if (effect.flip) lines.push('CONFIG_ZMK_PANIM_ROTATE_180=y')
      if (effect.bits) lines.push('CONFIG_ZMK_PANIM_IMAGE_DATA="' + effect.bits + '"')
    } else lines.push('CONFIG_ZMK_PANIM_HIDE_EFFECT=y')
    if (side.invert) lines.push('CONFIG_ZMK_PANIM_INVERT_SCREEN=y')
    for (const item of side.items.filter(i => widgets[i.key]).sort((a,b) => widgets[a.key].id - widgets[b.key].id)) {
      const name = 'CONFIG_ZMK_PANIM_' + item.key.toUpperCase()
      if (n !== doc.central && widgets[item.key].central) {
        lines.push('# ' + widgets[item.key].name + ' needs data from the central half and shows dashes here.')
      }
      lines.push(name + '_X=' + item.x, name + '_Y=' + item.y)
      // The first style is the firmware default and needs no setting.
      if (item.style && item.style !== widgets[item.key].styles[0].id) {
        lines.push(name + '_STYLE_' + item.style.toUpperCase() + '=y')
      }
    }
    lines.push(...(hardware.displays[displayName(side)]?.conf || []))
    // ZMK makes the left half central unless told otherwise. Shields set the
    // Bluetooth/USB name on the left half only, so a right central needs it too.
    if (doc.central === 1) lines.push('CONFIG_ZMK_SPLIT_ROLE_CENTRAL=' + (n === 1 ? 'y' : 'n'))
    if (doc.central === 1 && n === 1) lines.push('CONFIG_ZMK_KEYBOARD_NAME="' + find('keyboards',doc.build.keyboard).name + '"')
    // Both halves are live: the central takes designs over USB and passes the peripheral's on.
    if (doc.build.live) lines.push('CONFIG_ZMK_PANIM_LIVE=y')
    return lines.join('\n') + '\n'
  }

  // `theirKeymap`: the keymap is the user's own, which may have a &studio_unlock key; the lock then stays on.
  const studioConf = (build, theirKeymap) => !build.studio ? [] : ['CONFIG_ZMK_STUDIO=y',
    ...(theirKeymap ? [] : ['# This keymap has no &studio_unlock key, so ZMK Studio runs unlocked.', 'CONFIG_ZMK_STUDIO_LOCKING=n'])]

  const sharedConf = (build, theirKeymap = !generatedKeymaps.includes(build.keymap)) => [
    '# Shared by both halves',
    // Miryoku's mouse layer needs pointing support, which ZMK leaves off by default.
    ...(build.keymap === 'miryoku' ? ['CONFIG_ZMK_POINTING=y'] : []),
    'CONFIG_ZMK_DISPLAY=y',
    'CONFIG_ZMK_DISPLAY_STATUS_SCREEN_CUSTOM=y',
    'CONFIG_ZMK_DISPLAY_WORK_QUEUE_DEDICATED=y',
    'CONFIG_ZMK_DISPLAY_DEDICATED_THREAD_STACK_SIZE=4096',
    // Below ZMK's Bluetooth and split threads (priority 5), so a heavy frame never delays a keystroke.
    'CONFIG_ZMK_DISPLAY_DEDICATED_THREAD_PRIORITY=7',
    'CONFIG_LV_Z_MEM_POOL_SIZE=8192',
    // The module puts the display to sleep itself, later than ZMK would switch an OLED off.
    'CONFIG_ZMK_DISPLAY_BLANK_ON_IDLE=n',
    'CONFIG_ZMK_PANIM=y',
    'CONFIG_ZMK_PANIM_LAYOUT=y',
    // ZMK Studio's RPC runs on the central half only; the setting is harmless on the peripheral.
    ...studioConf(build, theirKeymap),
  ].join('\n') + '\n'

  // Repository, revision and path were validated by the model (validRepo, validRevision,
  // validKeymapPath): they hold no quotes, spaces, backslashes or newlines, so plain quotes suffice.
  const quote = text => '"' + text + '"'

  /** The repository west checks out at `checkout` for the keymap; null when none is needed. */
  function keymapSource({keymap, fork, remote}) {
    if (keymap === 'repo') return {checkout:'keymap_source', repo:remote.repo, revision:remote.revision}
    if (keymap !== 'miryoku') return null
    return fork.repo ? {checkout:'miryoku_zmk', repo:fork.repo, revision:fork.revision}
      : {checkout:'miryoku_zmk', repo:'manna-harbour/miryoku_zmk', revision:hardware.miryoku.revision}
  }

  /** The ZMK shield of the keyboard; several keyboards can share one (Corne 5 and Corne 6). */
  const shield = build => find('keyboards',build.keyboard).shield || build.keyboard

  /** The devicetree overlay ZMK loads from the config folder for the central half. */
  const overlayPath = doc => 'config/' + shield(doc.build) + '_' + sideNames[doc.central] + '.overlay'

  function miryokuKeymap(build) {
    const defines = Object.keys(miryokuOptions).filter(k => build.miryoku[k])
      .map(k => '#define MIRYOKU_' + k.toUpperCase() + '_' + build.miryoku[k].toUpperCase())
    // custom_config.h comes first, as in Miryoku's own keymaps: a fork keeps its customisations there.
    // Miryoku's build workflow defines the keyboard before it, and fork configs test it, so do the same.
    return ['// Miryoku, https://github.com/' + (build.fork.repo || 'manna-harbour/miryoku'),
      '#define MIRYOKU_KEYBOARD_' + shield(build).toUpperCase().replace(/[^A-Z0-9]/g, '_'),
      '#include "../miryoku_zmk/miryoku/custom_config.h"', ...defines,
      '#include "../miryoku_zmk/miryoku/mapping/' + find('keyboards',build.keyboard).mapping + '.h"',
      '#include "../miryoku_zmk/miryoku/miryoku.dtsi"'].join('\n') + '\n'
  }

  const repoKeymap = ({repo, revision, path}) => ['// Keymap ' + path + ' from https://github.com/' + repo + ' at ' + revision,
    '#include "../keymap_source/' + path + '"'].join('\n') + '\n'

  // Every name and revision is quoted: YAML would read a commit like 1234567, or a name like
  // true or null, as something other than a string.
  const remoteYml = r => '    - name: ' + quote(r) + '\n      url-base: https://github.com/' + r + '\n'
  const projectYml = ({name, remote, revision, extra = ''}) => '    - name: ' + quote(name) +
    '\n      remote: ' + quote(remote) + '\n      revision: ' + quote(revision) + '\n' + extra
  const baseProjects = () => [
    {name:'zmk', remote:'zmkfirmware', revision:hardware.zmk, extra:'      import: app/west.yml\n'},
    {name:hardware.module.name, remote:hardware.module.owner, revision:hardware.module.revision},
  ]

  function westYml(build) {
    const remotes = ['zmkfirmware', hardware.module.owner]
    const projects = baseProjects()
    const source = keymapSource(build)
    if (source) {
      const [owner, name] = source.repo.split('/')
      if (!remotes.includes(owner)) remotes.push(owner)
      // The project is named after its checkout path, which the generated keymap includes from;
      // that also keeps a repository called zmk, or like the module, from clashing with those projects.
      projects.push({name:source.checkout, remote:owner, revision:source.revision,
        extra:name === source.checkout ? '' : '      repo-path: ' + quote(name) + '\n'})
    }
    return 'manifest:\n  remotes:\n' + remotes.map(remoteYml).join('') +
      '  projects:\n' + projects.map(projectYml).join('') + '  self:\n    path: config\n'
  }

  const shields = (doc, n) =>
    [shield(doc.build) + '_' + sideNames[n], ...(hardware.displays[displayName(doc.sides[n])]?.shields || [])].join(' ')

  // Controller ids are stable design-file values; the board is ZMK's build target for them. ZMK's
  // build-user-config.yml and build-local.sh read the snippet key of an entry.
  const buildYaml = doc => 'include:\n' + [0,1].map(n =>
    '  - board: ' + find('controllers',doc.build.controller).board + '\n    shield: ' + shields(doc,n) + '\n' +
    (doc.build.studio && n === doc.central ? '    snippet: ' + studioSnippet + '\n' : '')).join('')

  // Read-only token: module and keymap code from other repositories runs in this build.
  const workflow = () => `name: Build ZMK firmware
on: [push, pull_request, workflow_dispatch]

permissions:
  contents: read

jobs:
  build:
    uses: zmkfirmware/zmk/.github/workflows/build-user-config.yml@${hardware.zmk}
`

  /** Reasons the downloaded folder may not build or behave as previewed. */
  function warnings(doc) {
    const out = []
    const {build} = doc
    doc.sides.forEach((side, n) => {
      if (displayName(side) === 'Custom') {
        out.push('The ' + sideNames[n] + ' display has a custom resolution: add its display shield to build.yaml yourself.')
      }
    })
    const untested = [find('keyboards',build.keyboard), find('controllers',build.controller)].filter(e => !e.verified)
    if (untested.length) out.push(untested.map(e => e.name).join(' and ') +
      (untested.length > 1 ? ' have' : ' has') + ' not been build-tested with this designer yet.')
    const source = build.keymap === 'miryoku' && build.fork.repo ? build.fork : build.keymap === 'repo' ? build.remote : null
    if (source) {
      out.push((build.keymap === 'repo'
        ? 'The keymap from ' + source.repo + ' has not been build-tested with this designer: it must be written for the ' +
          find('keyboards',build.keyboard).name + '.'
        : 'The Miryoku fork ' + source.repo + ' has not been build-tested with this designer.') +
        ' Its code is compiled into your firmware and runs during the build in your GitHub Actions: use only a repository you trust.')
      if (!fullCommit(source.revision)) {
        out.push('Revision ' + source.revision + ' of ' + source.repo + ' is a branch or tag, which can change after you checked it: ' +
          'pin a full 40-character commit hash to build exactly what you reviewed.')
      }
    }
    // The generated keymap includes the fork's custom_config.h before these options, so both can apply.
    const overrides = forkOverrides(build)
    if (overrides.length) out.push('The Miryoku fork ' + build.fork.repo + ' can set its own options in custom_config.h. ' +
      'Your choice for ' + overrides.join(', ') + ' may then have no effect: check the fork, or set ' +
      (overrides.length > 1 ? 'these options' : 'this option') + ' back to default.')
    if (build.keymap === 'own') out.push(...keymapChecks(build))
    return out
  }

  // A light check of the pasted keymap that helps without pretending to be a compiler. Include
  // names are user text: they reach the page as text and the README through markdownText only,
  // and only plain file names are listed, so that a name cannot become a link in the README.
  function keymapChecks({ownKeymap:text, ...build}) {
    const file = shield(build) + '.keymap'
    if (!text.trim()) return ['No keymap pasted yet: paste or upload your ' + file + ', or copy it into the config folder before building.']
    const out = []
    if (!/compatible\s*=\s*"zmk,keymap"/.test(text)) {
      out.push('The pasted keymap has no node with compatible = "zmk,keymap": check that it is your complete ' + file + '.')
    }
    const missing = [...new Set([...text.matchAll(/^[ \t]*#[ \t]*include[ \t]*(<([\w.\/+-]{1,120})>|"[\w.\/+ -]{1,120}")/gm)]
      .filter(([, , system]) => system === undefined || !zmkInclude.test(system)).map(([, name]) => name))]
    if (missing.length) {
      out.push('The pasted keymap includes ' + missing.slice(0, 5).join(', ') + (missing.length > 5 ? ' and ' + (missing.length - 5) + ' more' : '') +
        ', which ' + (missing.length > 1 ? 'are' : 'is') + ' not part of ZMK or the exported folder: add ' +
        (missing.length > 1 ? 'these files' : 'this file') + ', or the module ' + (missing.length > 1 ? 'they come' : 'it comes') +
        ' from, yourself.')
    }
    return out
  }

  function keymapText({keymap, fork, remote, ownKeymap, ...build}) {
    if (keymap === 'own') return ownKeymap.trim() ? 'Own keymap in config/' + shield(build) + '.keymap' : 'Own keymap, not included'
    if (keymap === 'repo') return keymaps.repo + ': ' + remote.path + ' from ' + remote.repo + ' at ' + remote.revision
    if (keymap === 'miryoku' && fork.repo) return keymaps.miryoku + ' fork ' + fork.repo + ' at ' + fork.revision
    return keymaps[keymap]
  }

  const liveReadme = doc => `
## Live editing over USB (experimental)

Both halves are built with live mode: \`CONFIG_ZMK_PANIM_LIVE=y\` in their \`.conf\` files. The ${sideNames[doc.central]} half is the central half and also gets a USB serial port in \`${overlayPath(doc)}\`. It keeps the design of the ${sideNames[1 - doc.central]} half and passes it on over the wireless link between the halves, so the ${sideNames[1 - doc.central]} half never needs a cable.

1. Plug the ${sideNames[doc.central]} half into a computer with a USB cable, and switch the ${sideNames[1 - doc.central]} half on.
2. Open the designer in Chrome or Edge and press Connect keyboard. Other browsers lack Web Serial.
3. Edit the design: both displays show it as you go. Save to keyboard stores both designs in flash.

Live mode compiles every effect and costs up to about 30 KB of flash on each half. ZMK loads only one overlay from the \`config\` folder per half: if you add your own, move the contents of the generated overlay into it. Turn the option off in the designer's export dialog to build without live mode.
`

  // One sentence for both the README and the export dialog, so the two never disagree.
  const unlocked = 'Without the lock, anyone who can reach the keyboard over USB, or over Bluetooth once paired, can change its keys.'
  const lockText = build => generatedKeymaps.includes(build.keymap)
    ? 'ZMK Studio normally stays locked until you press a `&studio_unlock` key. This keymap has none, so `CONFIG_ZMK_STUDIO_LOCKING=n` turns the lock off. ' + unlocked
    : 'ZMK Studio starts locked: your keymap needs a `&studio_unlock` key to unlock it, or add `CONFIG_ZMK_STUDIO_LOCKING=n` to `config/' +
      shield(build) + '.conf`. ' + unlocked

  const studioReadme = doc => `
## Change keys with ZMK Studio

The ${sideNames[doc.central]} half is built with ZMK Studio: \`snippet: ${studioSnippet}\` in \`build.yaml\` and \`CONFIG_ZMK_STUDIO=y\` in \`config/${shield(doc.build)}.conf\`.

1. Plug the ${sideNames[doc.central]} half into a computer with a USB cable.
2. Open https://zmk.studio in Chrome or Edge and connect over USB.
${doc.build.live ? '3. The keyboard shows two serial ports with the same name: one is ZMK Studio\'s, the other is Keebface live mode. If you pick the wrong one, nothing is harmed: connect again and pick the other one.\n' : ''}
${lockText(doc.build)}
`

  // Times measured on a Corne export with Docker Desktop on an Apple M3, see the README of the repository.
  const localReadme = doc => `
## Build on your computer

This builds the firmware without GitHub. Unzip this folder anywhere you like, for example in Documents, open a terminal in it and run \`sh build-local.sh\`. On Windows, run it in WSL.

- **You already have a ZMK build environment** (west, cmake, ninja and a Zephyr toolchain, as after ZMK's native setup): there is nothing to install. The script finds it and builds with it.
- **You do not:** install Docker Desktop or Podman, which is the least work. The script then builds in ZMK's build container, a 0.7 GB download. Or set up ZMK's build tools yourself: ${nativeSetup}

When you have both, \`sh build-local.sh --native\` or \`sh build-local.sh --docker\` picks one.

The first run downloads ZMK and Zephyr, about 350 MB, into \`build-cache\` in this folder, which then takes 3 GB. On a recent Mac with Docker it took about 10 minutes. Later runs reuse the downloads: a few seconds when nothing changed, 1 to 7 minutes after a change to the files in \`config\`.

The firmware appears in the \`firmware\` folder: \`${shield(doc.build)}_left.uf2\` and \`${shield(doc.build)}_right.uf2\`. Put each half in bootloader mode (double-tap reset) and copy its \`.uf2\` file to the drive that appears. Delete \`build-cache\` to free the space; the next run downloads everything again.
`

  function readme(doc) {
    const {build} = doc
    return `# ${markdownText(doc.name)}

ZMK configuration generated by Keebface Studio.

- Keyboard: ${find('keyboards',build.keyboard).name} with ${find('controllers',build.controller).name}
- Displays: ${doc.sides.map((s,n) => sideNames[n] + ' ' + displayName(s) + ' ' + s.w + 'x' + s.h).join(', ')}
- Keymap: ${markdownText(keymapText(build))}

## Build the firmware

1. Create a new repository on GitHub and upload the contents of this folder, including the hidden \`.github\` folder.
2. Open the Actions tab of the repository. The "Build ZMK firmware" workflow starts on every push.
3. When it finishes, download the \`firmware\` artifact. It contains one \`.uf2\` file per half.
4. Put each half in bootloader mode (double-tap reset) and copy its \`.uf2\` file to the drive that appears.

Reopen \`design.json\` in the designer to change the layout later.
${localReadme(doc)}${build.live ? liveReadme(doc) : ''}${build.studio ? studioReadme(doc) : ''}${warnings(doc).length ? '\n## Check before building\n\n' + warnings(doc).map(w => '- ' + markdownText(w)).join('\n') + '\n' : ''}`
  }

  /** Every file of the zmk-config folder, keyed by path, in the order the export dialog lists them. */
  function files(doc) {
    const kb = shield(doc.build)
    // The pasted keymap goes in as it is, always under this fixed path: nothing is derived from its text.
    const keymap = {miryoku:() => miryokuKeymap(doc.build), repo:() => repoKeymap(doc.build.remote),
      own:() => doc.build.ownKeymap.trim() && doc.build.ownKeymap}[doc.build.keymap]?.()
    return {
      ['config/' + kb + '_left.conf']: halfConf(doc,0),
      ['config/' + kb + '_right.conf']: halfConf(doc,1),
      ['config/' + kb + '.conf']: sharedConf(doc.build),
      ...(keymap && {['config/' + kb + '.keymap']: keymap}),
      ...(doc.build.live && {[overlayPath(doc)]: liveOverlay}),
      'build.yaml': buildYaml(doc),
      'config/west.yml': westYml(doc.build),
      '.github/workflows/build.yml': workflow(),
      'README.md': readme(doc),
      'design.json': JSON.stringify(shareable(doc),null,2) + '\n',
      'build-local.sh': buildLocal,
      // Keeps the local build's downloads and output out of the repository.
      '.gitignore': '/build-cache/\n/firmware/\n',
    }
  }

  /**
   * What to add to a zmk-config the user already has, instead of a whole folder: the module in
   * west.yml, then the files of the full export that carry the design. Their own keymap stays, so
   * the pieces are those of the stock keymap. Overlays are taken from files() as it writes them.
   */
  function additions(doc) {
    const existing = {...doc, build:{...doc.build, keymap:'default'}}
    const out = files(existing), kb = shield(doc.build), {module, zmk} = hardware
    const piece = (path, note) => ({path, note, text:out[path]})
    // Their keymap stays, so ZMK Studio keeps its lock, unlike with the stock keymap these pieces come from.
    out['config/' + kb + '.conf'] = sharedConf(existing.build, true)
    const studio = doc.build.studio ? ' ' + lockText({...doc.build, keymap:'own'}).replace(/`/g, '') : ''
    return {pieces:[
      {path:'config/west.yml', note:'Under remotes. Skip it when ' + module.owner + ' is already listed.', text:remoteYml(module.owner)},
      {path:'config/west.yml', note:'Under projects, replacing your zmk entry. ZMK must be at main: this module does not build on ' +
        'ZMK v0.3 or older. Keebface Studio tests against commit ' + zmk + '. Your .github/workflows/build.yml must use ' +
        'build-user-config.yml at the same revision.', text:baseProjects().map(projectYml).join('')},
      piece('config/' + kb + '.conf', 'Both halves. Add these lines; create the file if you do not have it.' + studio),
      piece('config/' + kb + '_left.conf', 'Left half only. Create the file if you do not have it.'),
      piece('config/' + kb + '_right.conf', 'Right half only. Create the file if you do not have it.'),
      ...Object.keys(out).filter(path => path.endsWith('.overlay')).map(path => piece(path, 'Live mode. ZMK loads only one overlay ' +
        'per half from the config folder: if you already have this file, add these lines to it.')),
      piece('build.yaml', 'The board and shields of each half, display shields included' +
        (doc.build.studio ? ', and the ZMK Studio snippet of the central half' : '') + '. Compare them with your build.yaml.'),
    ], warnings:warnings(existing)}
  }

  // Miryoku's main.yml pastes `kconfig` into `echo "..."` in sh, and puts board, shield and module ids into
  // YAML, a shell script and git commands. Everything going there is checked against these patterns first:
  // they leave out quotes other than a Kconfig string's, backslashes, `$`, backticks and newlines.
  const forkId = /^[A-Za-z0-9_@\/. -]{1,200}$/
  const kconfigLine = /^CONFIG_[A-Z0-9_]+=(y|n|-?[0-9]+|"[A-Za-z0-9 ._()!-]*")$/
  const checked = (value, pattern) => {
    if (!pattern.test(value)) throw Error('Cannot write ' + JSON.stringify(value) + ' into the Miryoku workflow')
    return value
  }

  /**
   * The settings of half `n` as the `kconfig` input of Miryoku's main.yml: one JSON string in a folded YAML
   * block. Folding joins the lines with spaces; JSON turns \n into a newline and \\\" into \"; sh's echo
   * then writes ". Comment lines are left out. Lines as in halfConf().
   */
  function kconfigBlock(doc, n) {
    const settings = halfConf(doc, n).trimEnd().split('\n').filter(line => !line.startsWith('#'))
      .map(line => checked(line, kconfigLine).replace(/"/g, '\\\\\\"'))
    return '      kconfig: >-\n' + settings.map((line, i) => '        ' + (i ? '\\n' : '["') + line).join('\n') + '"]\n'
  }

  /**
   * The module as Miryoku's `modules` input, owner/repo/ref. Miryoku clones it with `git clone -b`, which
   * takes a branch or tag but no commit, so a pinned commit falls back to the module's main branch.
   */
  const forkModule = () => {
    const {owner, name, revision} = hardware.module
    return checked(owner + '/' + name + '/' + (fullCommit(revision) ? 'main' : revision), forkId)
  }

  // Read-only token: the fork's own workflow checks the fork out and uploads artifacts, which needs no more.
  // Miryoku's MIRYOKU_DEBUG secret is not passed on: the build needs no secret.
  const forkWorkflow = doc => `# Keebface firmware for the ${find('keyboards',doc.build.keyboard).name}, from Keebface Studio.
# Builds each half with Miryoku's own main.yml, ZMK main and the Keebface module. The settings of each
# half are in its kconfig input: one JSON string, so every setting after the first starts with \\n.
# To change the design, replace the kconfig blocks with new ones from Keebface Studio.
name: Build Keebface firmware
on: workflow_dispatch

permissions:
  contents: read

jobs:
` + [0,1].map(n => `  ${sideNames[n]}:
    uses: ./.github/workflows/main.yml
    with:
      board: '["${checked(find('controllers',doc.build.controller).board, forkId)}"]'
      shield: '["${checked(shields(doc,n), forkId)}"]'
      modules: '["${forkModule()}"]'
      branches: '["zmkfirmware/zmk/main"]'
${kconfigBlock(doc, n)}`).join('')

  /**
   * What to add to a fork of manna-harbour/miryoku_zmk that builds with Miryoku's own workflow, in the
   * shape of additions(). The fork keeps its keymap, so no keymap settings are written, and ZMK Studio is
   * left out: Miryoku's workflow has no input for a snippet.
   */
  function miryokuFork(doc) {
    const fork = {...doc, build:{...doc.build, keymap:'miryoku', studio:false}}
    const kb = shield(doc.build), workflowPath = '.github/workflows/build-keebface.yml', moduleRef = forkModule()
    const central = sideNames[doc.central]
    return {pieces:[
      {path:workflowPath, note:'New file in your fork. It builds both halves with Miryoku\'s own main.yml and the Keebface module ' +
        moduleRef + (fullCommit(hardware.module.revision) ? ', at the head of its main branch: Miryoku\'s workflow cannot take the commit ' +
        hardware.module.revision + ' that this Studio was built from' : '') + '. Run it from the Actions tab: Build Keebface firmware, Run workflow. ' +
        'Each half becomes an artifact with its .uf2 file.', text:forkWorkflow(fork)},
      {path:'.github/workflows/main.yml', note:'One required change in Miryoku\'s workflow. Find the line run_name=`echo $run_name | tr \' \' \'-\'` ' +
        'in the main step, near "echo \\"run_name=$run_name\\"", and replace it with this line, keeping its indentation. Board ids on ZMK main ' +
        'contain /, which artifact names do not allow.', text:"run_name=`echo $run_name | tr ' /' '--'`\n"},
      {path:'config/' + kb + '.conf', note:'Both halves. Add these lines at the end of the file, or create it. CONFIG_ZMK_POINTING=y is ' +
        'needed for Miryoku\'s mouse layer: leave that line out if the file has it already.', text:sharedConf(fork.build)},
      ...[0,1].map(n => ({path:workflowPath, note:'The ' + sideNames[n] + ' half\'s settings, already in the file above as the kconfig ' +
        'of the ' + sideNames[n] + ' job. After a change of the design, replace that block with this one.', text:kconfigBlock(fork, n)})),
      ...(doc.build.live ? [{path:overlayPath(doc), note:'Live mode, ' + central + ' half. ZMK loads only one overlay per half from ' +
        'the config folder: if you already have this file, add these lines to it.', text:liveOverlay}] : []),
      ...(doc.build.studio ? [{path:'ZMK Studio', note:'Not available through this route: Miryoku\'s workflow has no input for the ' +
        'ZMK Studio snippet, so these pieces leave ZMK Studio out. Use New repository or Add to my zmk-config for ZMK Studio.', text:''}] : []),
    ], warnings:warnings({...doc, build:{...doc.build, keymap:'default'}})}
  }

  return {files, warnings, shield, additions, miryokuFork}
}
