// Prebuilt firmware for the site. Expands scripts/firmware-variants.json into variants, writes the
// zmk-config folder of each with the Studio's own exporter, and writes firmware/index.json for the
// flash wizard once CI has built the .uf2 files.
//
//   node scripts/firmware.mjs configs <dir>   one folder per variant, see configs() below
//   node scripts/firmware.mjs manifest <artifacts dir> <site firmware dir> <commit>
//       copies the built files out of the CI artifacts firmware-<variant id>/ and writes index.json
//   node scripts/firmware.mjs pin <hardware.json> <commit>
//       pins the module in a staged copy of web/hardware.json to the commit being published
import {constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {exporter, fullCommit} from '../web/export.js'
import {editorModel, presets} from '../web/model.js'

// A repository keymap or the user's own keymap needs files from the user, so neither can be prebuilt.
const keymaps = ['default', 'miryoku']
const halves = ['left', 'right']
/**
 * Ready-made firmware is built without ZMK Studio. The stock keymaps have no &studio_unlock key, so it could
 * only run unlocked: anyone who can reach the keyboard could then change its keys.
 */
export const prebuiltStudio = false
const slug = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '_')

/** File names without extension; CI names its .uf2 files with them and the manifest points at them. */
export const halfName = (id, n) => id + '-' + halves[n]
export const resetName = controller => 'settings_reset-' + controller

/**
 * The .uf2 files the build of each variant yields, keyed by variant id. The first variant of each
 * controller also builds ZMK's settings_reset, which clears pairings before halves pair again.
 */
export function outputs(variants) {
  const first = new Set(variants.filter((v, i) => variants.findIndex(w => w.controller === v.controller) === i))
  return Object.fromEntries(variants.map(v => [v.id,
    [halfName(v.id, 0), halfName(v.id, 1), ...(first.has(v) ? [resetName(v.controller)] : [])].map(name => name + '.uf2')]))
}

/** Every variant of the groups. A group stands for the product of its keyboards, controllers, displays and keymaps. */
export function expand(groups, hardware) {
  const known = {
    keyboards: id => hardware.keyboards.some(k => k.id === id),
    controllers: id => hardware.controllers.some(c => c.id === id),
    // The design takes its display size from the preset, so a display needs one.
    displays: id => Object.hasOwn(hardware.displays, id) && Object.hasOwn(presets, id),
    keymaps: id => keymaps.includes(id),
  }
  const variants = []
  for (const group of groups) {
    for (const [list, valid] of Object.entries(known)) {
      if (!Array.isArray(group[list]) || !group[list].length) throw Error('Variant group without ' + list)
      const unknown = group[list].filter(id => !valid(id))
      if (unknown.length) throw Error('Unknown ' + list + ' in variant group: ' + unknown.join(', '))
    }
    for (const keyboard of group.keyboards) for (const controller of group.controllers) {
      for (const display of group.displays) for (const keymap of group.keymaps) {
        variants.push({id:[keyboard, controller, slug(display), keymap].join('-'), keyboard, controller, display, keymap})
      }
    }
  }
  const ids = variants.map(v => v.id)
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i)
  if (twice.length) throw Error('Variant listed twice: ' + [...new Set(twice)].join(', '))
  return variants
}

export function prebuilt(widgets, effects, hardware) {
  const model = editorModel(widgets, effects, hardware)
  const {files} = exporter(widgets, hardware)
  const find = (list, id) => hardware[list].find(entry => entry.id === id)

  /**
   * The Studio's default design on the variant's hardware, as the display dialog resizes it. Live mode
   * is on, so the owner of the keyboard changes the design without another build.
   */
  function design({keyboard, controller, display, keymap}) {
    const doc = model.initial()
    for (const side of doc.sides) model.fit(side, ...presets[display])
    doc.name = find('keyboards', keyboard).name + ', ' + display
    Object.assign(doc.build, {keyboard, controller, keymap, live:true, studio:prebuiltStudio})
    return model.validate(doc)
  }

  /**
   * The board, shields and snippet (or '') of each half, read from the exported build.yaml so the shield
   * and snippet logic stays in one place.
   */
  const targets = (id, folder) => [...folder['build.yaml'].matchAll(/- board: (.+)\n +shield: (.+)\n(?: +snippet: (.+)\n)?/g)]
    .map(([, board, shield, snippet = ''], n) => ({name:halfName(id, n), board, shield, snippet}))

  /**
   * Every file scripts/build-firmware.sh needs, keyed by path: each variant's exported folder plus
   * targets.tsv (name, board, shields and snippet per build, tab-separated; the snippet may be empty), west.yml for the one west workspace
   * all variants share, and matrix.json with the variant ids for CI. Builds are those of outputs().
   */
  function configs(variants) {
    if (!variants.length) throw Error('No firmware variants')
    // The Miryoku export's manifest: ZMK plus upstream Miryoku, a superset of the stock keymap's. A
    // prebuilt variant's manifest depends on its keymap only, as no variant has a fork or repository.
    const workspace = files(design({...variants[0], keymap:'miryoku'}))['config/west.yml']
    const out = {'west.yml':workspace}
    const built = outputs(variants)
    for (const variant of variants) {
      const folder = files(design(variant))
      const builds = targets(variant.id, folder)
      if (built[variant.id].includes(resetName(variant.controller) + '.uf2')) {
        builds.push({name:resetName(variant.controller), board:find('controllers', variant.controller).board, shield:'settings_reset', snippet:''})
      }
      for (const [path, text] of Object.entries(folder)) out[variant.id + '/' + path] = text
      out[variant.id + '/targets.tsv'] = builds.map(b => [b.name, b.board, b.shield, b.snippet].join('\t') + '\n').join('')
    }
    out['matrix.json'] = JSON.stringify({variant:variants.map(v => v.id)}) + '\n'
    return out
  }

  return {design, configs}
}

/**
 * Throws unless a CI artifact holds exactly the expected files. Build jobs run third-party code
 * (ZMK, Zephyr, Miryoku), and whatever the site takes from them is served from the Studio's origin.
 * `entries` are the artifact's names, folders and other non-files with a trailing slash.
 */
export function checkArtifact(name, entries, expected) {
  const extra = entries.filter(e => !expected.includes(e))
  const missing = expected.filter(e => !entries.includes(e))
  if (extra.length) throw Error(name + ' holds unexpected entries: ' + extra.join(', '))
  if (missing.length) throw Error(name + ' lacks ' + missing.join(', '))
}

/**
 * The Zephyr commit all builds used, from each build's revisions.txt (`west list -f '{name} {sha}'`).
 * ZMK takes Zephyr from a branch, so only the build itself knows the commit.
 */
export function zephyrCommit(texts, hardware) {
  const commits = texts.map(text => Object.fromEntries(text.trim().split('\n').map(line => line.split(' '))))
  const zephyr = new Set(commits.map(c => c.zephyr))
  if (commits.some(c => c.zmk !== hardware.zmk)) throw Error('A build used another ZMK commit than ' + hardware.zmk)
  if (zephyr.size !== 1) throw Error('The builds used different Zephyr commits: ' + [...zephyr].join(', '))
  return [...zephyr][0]
}

/**
 * The manifest of the built files, index.json. Paths are relative to it; `file(name)` gives the byte
 * size and SHA-256 (hex) of a built file and throws when it is missing.
 */
export function manifest(variants, hardware, {module, zephyr}, file) {
  for (const [name, commit] of [['ZMK', hardware.zmk], ['Zephyr', zephyr], ['Module', module]]) {
    if (!fullCommit(commit)) throw Error(name + ' revision is not a full commit hash: ' + commit)
  }
  const entry = name => ({path:name + '.uf2', ...file(name + '.uf2')})
  return {
    version: 1,
    zmk: hardware.zmk,
    zephyr,
    module,
    variants: variants.map(({id, keyboard, controller, display, keymap}) => ({id, keyboard, controller, display, keymap,
      studio:prebuiltStudio, halves:Object.fromEntries(halves.map((half, n) => [half, entry(halfName(id, n))]))})),
    settingsReset: Object.fromEntries([...new Set(variants.map(v => v.controller))].map(c => [c, entry(resetName(c))])),
  }
}

/**
 * hardware.json with the module pinned to `commit`. The published Studio writes this revision into
 * every exported west.yml, so user builds get the module the Studio was built from, not whatever
 * main is at build time.
 */
export function pinModule(hardware, commit) {
  if (!fullCommit(commit)) throw Error('Module revision is not a full commit hash: ' + commit)
  return {...hardware, module:{...hardware.module, revision:commit}}
}

if (import.meta.main) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const json = path => JSON.parse(readFileSync(join(root, path), 'utf8'))
  const [command, ...args] = process.argv.slice(2)
  const dir = args[0]
  const hardware = json('web/hardware.json')
  const variants = expand(json('scripts/firmware-variants.json'), hardware)
  if (command === 'configs' && args.length === 1) {
    // The widget list comes from the firmware headers through scripts/build-web.py.
    const out = prebuilt(json('web/wasm/widgets.json'), json('web/wasm/effects.json'), hardware).configs(variants)
    // Unchanged files keep their time stamp, so a local rebuild does not reconfigure for nothing.
    for (const [path, text] of Object.entries(out)) {
      const file = join(dir, path)
      if (existsSync(file) && readFileSync(file, 'utf8') === text) continue
      mkdirSync(dirname(file), {recursive:true})
      writeFileSync(file, text)
    }
    process.stdout.write(out['matrix.json'])
  } else if (command === 'manifest' && args.length === 3) {
    const [artifacts, site, module] = args
    const built = outputs(variants)
    mkdirSync(site, {recursive:true})
    checkArtifact(site, readdirSync(site), [])
    // Artifacts are read by their exact expected names only; any other artifact of the run is ignored.
    const revisions = variants.map(({id}) => {
      const dir = join(artifacts, 'firmware-' + id)
      const entries = readdirSync(dir, {withFileTypes:true}).map(e => e.isFile() ? e.name : e.name + '/')
      checkArtifact('firmware-' + id, entries, [...built[id], 'revisions.txt'])
      for (const name of built[id]) copyFileSync(join(dir, name), join(site, name), constants.COPYFILE_EXCL)
      return readFileSync(join(dir, 'revisions.txt'), 'utf8')
    })
    const file = name => {
      const data = readFileSync(join(site, name))
      return {size:data.length, sha256:createHash('sha256').update(data).digest('hex')}
    }
    const index = manifest(variants, hardware, {module, zephyr:zephyrCommit(revisions, hardware)}, file)
    writeFileSync(join(site, 'index.json'), JSON.stringify(index, null, 2) + '\n')
  } else if (command === 'pin' && args.length === 2) {
    const [path, commit] = args
    writeFileSync(path, JSON.stringify(pinModule(JSON.parse(readFileSync(path, 'utf8')), commit), null, 2) + '\n')
  } else {
    console.error('Usage: node scripts/firmware.mjs configs <dir> | manifest <artifacts> <site> <commit> | pin <hardware.json> <commit>')
    process.exit(2)
  }
}
