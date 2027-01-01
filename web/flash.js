// Ready-made firmware for the flash wizard: the list that CI publishes as firmware/index.json next to the
// Studio, which design it fits, and checks on the files before they go to a keyboard. The list comes from
// the same site, but it is read as untrusted input: a broken or tampered list must not point the browser
// at another folder or make it write something that is not a firmware file to a drive.
import {displayName} from './model.js'

export const MANIFEST_VERSION = 1
/** Where the list lives, relative to index.html. */
export const MANIFEST = 'firmware/index.json'
/** Keymaps that CI builds; the others exist only in a zmk-config of the user's own. */
export const prebuiltKeymaps = ['default', 'miryoku']
export const halves = ['left', 'right']
/** The largest list read: far above what CI writes, small enough to parse without a second thought. */
export const manifestLimit = 262144
/** The largest firmware file accepted: a UF2 file for the 1 MiB flash of an nRF52840 is about 2 MiB. */
export const firmwareLimit = 4194304

const UF2_BLOCK = 512
const hex40 = /^[0-9a-f]{40}$/
const hex64 = /^[0-9a-f]{64}$/
const safeId = /^[\w.!-]{1,100}$/

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * A path inside the firmware folder: plain segments of letters, digits, '.', '_' and '-', ending in .uf2.
 * No scheme, no leading slash, no backslash, no '.' or '..' segment, so that it cannot leave the folder.
 */
export const safePath = path => typeof path === 'string' && path.length <= 200 && /\.uf2$/.test(path) &&
  path.split('/').every(segment => /^[\w.-]+$/.test(segment) && segment !== '.' && segment !== '..')

function file(entry) {
  if (!object(entry) || !safePath(entry.path) || !Number.isInteger(entry.size) || entry.size <= 0 ||
      entry.size > firmwareLimit || entry.size % UF2_BLOCK || !hex64.test(entry.sha256)) throw Error('bad file')
  return {path:entry.path, size:entry.size, sha256:entry.sha256}
}

/**
 * Checks the parsed list and returns a copy with only the fields the Studio uses. Throws when its shape is
 * wrong. Other top-level fields (such as a `zephyr` commit) are ignored; an unknown `version` is not. A variant for hardware or a keymap that this Studio does not know is left out, not an error: the
 * list may be newer than a page still open in a tab.
 */
export function readManifest(json, hardware) {
  if (!object(json) || json.version !== MANIFEST_VERSION || !hex40.test(json.zmk) || !hex40.test(json.module) ||
      !Array.isArray(json.variants) || (json.settingsReset !== undefined && !object(json.settingsReset))) {
    throw Error('bad manifest')
  }
  const known = (list, id) => hardware[list].some(entry => entry.id === id)
  const variants = json.variants.flatMap(v => {
    if (!object(v) || !object(v.halves) || ![v.id, v.keyboard, v.controller, v.display, v.keymap].every(
      value => typeof value === 'string' && safeId.test(value))) throw Error('bad variant')
    const files = Object.fromEntries(halves.map(half => [half, file(v.halves[half])]))
    const usable = known('keyboards', v.keyboard) && known('controllers', v.controller) &&
      Object.hasOwn(hardware.displays, v.display) && prebuiltKeymaps.includes(v.keymap)
    return usable ? [{id:v.id, keyboard:v.keyboard, controller:v.controller, display:v.display, keymap:v.keymap,
      halves:files}] : []
  })
  const settingsReset = Object.fromEntries(Object.entries(json.settingsReset ?? {})
    .filter(([controller]) => known('controllers', controller)).map(([controller, entry]) => [controller, file(entry)]))
  return {zmk:json.zmk, module:json.module, variants, settingsReset}
}

/**
 * Fetches and reads the list. Returns {manifest} or {problem}, a sentence for the user.
 * `fetcher` is the browser's fetch; `base` the address of index.html.
 */
export async function loadManifest(fetcher, base, hardware) {
  let response
  try {
    // Revalidate, so that a new release is seen without clearing the cache.
    response = await fetcher(new URL(MANIFEST, base), {cache:'no-cache'})
  } catch {
    return {problem:'The list of ready-made firmware could not be loaded. Check the connection and try again.'}
  }
  if (response.status === 404) {
    return {problem:'This copy of Keebface Studio has no ready-made firmware. It comes with the published Studio only.'}
  }
  try {
    if (!response.ok) throw Error()
    const text = await response.text()
    if (text.length > manifestLimit) throw Error()
    return {manifest:readManifest(JSON.parse(text), hardware)}
  } catch {
    return {problem:'The list of ready-made firmware on this site is damaged or from another version.'}
  }
}

const name = (hardware, list, id) => hardware[list].find(entry => entry.id === id)?.name ?? id

/**
 * The variant that fits the design, as {variant}, or {reasons}: sentences that say why none does.
 * The display of each half comes from its size in the design; ready-made firmware has the same display on
 * both halves, the left half as central, and the stock keymap or Miryoku with its default options.
 */
export function match(manifest, doc, hardware) {
  const {build} = doc
  const displays = doc.sides.map(displayName)
  const reasons = []
  const sideNames = ['left', 'right']
  if (!manifest.variants.some(v => v.keyboard === build.keyboard)) {
    reasons.push('There is no ready-made firmware for the ' + name(hardware, 'keyboards', build.keyboard) + ' yet.')
  }
  if (!manifest.variants.some(v => v.controller === build.controller)) {
    reasons.push('There is no ready-made firmware for the ' + name(hardware, 'controllers', build.controller) +
      ' controller yet.')
  }
  displays.forEach((display, n) => {
    if (display === 'Custom') {
      reasons.push('The ' + sideNames[n] + ' display has a custom size. Ready-made firmware is for the display sizes ' +
        'in the display menu.')
    }
  })
  if (!displays.includes('Custom') && displays[0] !== displays[1]) {
    reasons.push('The halves have different displays. Ready-made firmware has the same display on both halves.')
  }
  if (doc.central !== 0) {
    reasons.push('The right half is the central half in this design. Ready-made firmware has the left half as central.')
  }
  if (!prebuiltKeymaps.includes(build.keymap)) {
    reasons.push('This design uses a keymap of your own. Ready-made firmware has the stock keymap or Miryoku.')
  } else if (build.keymap === 'miryoku' && (build.fork.repo || Object.values(build.miryoku).some(Boolean))) {
    reasons.push('This design changes Miryoku options or uses a fork. Ready-made firmware has Miryoku with its ' +
      'default options.')
  }
  if (reasons.length) return {reasons}
  const variant = manifest.variants.find(v => v.keyboard === build.keyboard && v.controller === build.controller &&
    v.display === displays[0] && v.keymap === build.keymap)
  return variant ? {variant} : {reasons:['There is no ready-made firmware for this combination yet.']}
}

/**
 * Says what is wrong with a downloaded firmware file, or returns '' when it has the size the list gives and
 * starts with a UF2 block. The bootloader skips blocks that are not UF2, so this catches an error page or a
 * cut-off download before the user copies it, not a deliberate forgery.
 */
export function firmwareProblem(bytes, size) {
  if (bytes.length !== size) return 'The file has the wrong size: the download was cut off or the file changed.'
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // UF2 block: magic 'UF2\n', 0x9E5D5157 at the start, 0x0AB16F30 at the end of each 512-byte block.
  const uf2 = view.getUint32(0, true) === 0x0A324655 && view.getUint32(4, true) === 0x9E5D5157 &&
    view.getUint32(UF2_BLOCK - 4, true) === 0x0AB16F30
  return uf2 ? '' : 'The file is not a firmware file for a UF2 bootloader.'
}

/** The SHA-256 of `bytes` as lowercase hex. */
export async function sha256(bytes, subtle = globalThis.crypto.subtle) {
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes))
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Fetches one file of the list and checks its size, UF2 blocks and SHA-256 against the list. `entry` is
 * {path,size,sha256} from readManifest(), so the path is already inside the firmware folder; the resolved
 * address is checked again all the same. The hash ties the file to the list: a file swapped or damaged on
 * its own is refused. `subtle` is the page's SubtleCrypto, missing outside HTTPS and localhost. It cannot catch a list and file replaced together, which only signing would.
 */
export async function fetchFirmware(fetcher, base, entry, subtle = globalThis.crypto.subtle) {
  const folder = new URL('./', new URL(MANIFEST, base))
  const url = new URL(entry.path, folder)
  if (!safePath(entry.path) || url.origin !== folder.origin || !url.pathname.startsWith(folder.pathname)) {
    throw Error('The firmware file is outside the firmware folder.')
  }
  let bytes
  try {
    const response = await fetcher(url, {cache:'no-cache'})
    if (!response.ok) throw Error()
    bytes = new Uint8Array(await response.arrayBuffer())
  } catch {
    throw Error('The firmware file could not be loaded. Check the connection and try again.')
  }
  const problem = firmwareProblem(bytes, entry.size)
  if (problem) throw Error(problem)
  // SubtleCrypto exists on HTTPS pages and on localhost only.
  if (!subtle) throw Error('The firmware file cannot be checked on a page without HTTPS.')
  if (await sha256(bytes, subtle) !== entry.sha256) {
    throw Error('The firmware file does not match the list of ready-made firmware. It was not used.')
  }
  return bytes
}

/** The name a firmware file gets on disk: the last segment of its path. */
export const fileName = entry => entry.path.split('/').pop()

/**
 * True for the INFO_UF2.TXT of a UF2 bootloader drive, which starts with "UF2 Bootloader". Checked before
 * writing, so that a folder picked by mistake gets no file.
 */
export const bootloaderInfo = text => typeof text === 'string' && /^UF2 Bootloader\b/.test(text)

/**
 * After a request to restart a half into its bootloader fails: '' when the failure means it restarted,
 * otherwise the sentence to show. The central half acknowledges and then drops off USB, so a reply that
 * never came (no status byte: a timeout or a closed port) means it went. The peripheral's request is
 * answered by the central half, which stays connected, so any failure there is real.
 */
export function restartOutcome(error, peer) {
  if (!peer && error?.status === undefined) return ''
  return error?.message || 'The keyboard did not restart.'
}
