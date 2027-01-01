import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {MANIFEST, bootloaderInfo, fetchFirmware, fileName, firmwareLimit, firmwareProblem, loadManifest, manifestLimit,
  match, readManifest, restartOutcome, safePath, sha256} from '../flash.js'
import * as fx from './fixtures.js'

const BASE = 'https://example.test/studio/index.html'
const commit = 'a'.repeat(40)
const digest = 'b'.repeat(64)
const half = (path, size = 1024, hash = digest) => ({path, size, sha256:hash})
const hashOf = bytes => createHash('sha256').update(bytes).digest('hex')
const variant = (overrides = {}) => ({id:'corne-nice_nano_v2-nice_view-default', keyboard:'corne',
  controller:'nice_nano_v2', display:'nice!view', keymap:'default',
  halves:{left:half('corne-left.uf2'), right:half('corne-right.uf2')}, ...overrides})
const manifest = (overrides = {}) => ({version:1, zmk:commit, module:commit, variants:[variant()],
  settingsReset:{nice_nano_v2:half('settings_reset-nice_nano_v2.uf2')}, ...overrides})
const read = json => readManifest(json, fx.hardware())
const oled = items => ({w:32, h:128, invert:false, items})
const custom = () => ({w:40, h:100, invert:false, items:[]})
/** A design with nice!view halves; `build` overrides fields of the build. */
const doc = (build = {}, overrides = {}) => fx.design({build:fx.build(build), ...overrides})

/** UF2 blocks: the magic numbers of each 512-byte block, the rest zero. */
function uf2(blocks = 2) {
  const bytes = new Uint8Array(512 * blocks), view = new DataView(bytes.buffer)
  for (let n = 0; n < blocks; n++) {
    view.setUint32(512 * n, 0x0A324655, true)
    view.setUint32(512 * n + 4, 0x9E5D5157, true)
    view.setUint32(512 * n + 508, 0x0AB16F30, true)
  }
  return bytes
}
/** A fake fetch that records the requests and answers from `reply(url)`. */
function fetcher(reply) {
  const calls = []
  const fetch = async (url, options) => {
    calls.push({url:String(url), options})
    return reply(String(url))
  }
  return {fetch, calls}
}
const response = (body, status = 200) => ({status, ok:status >= 200 && status < 300,
  text:async () => body, arrayBuffer:async () => body.buffer})

describe('safePath', () => {
  it('accepts a file name and a file in a subfolder', () => {
    assert.equal(safePath('corne-left.uf2'), true)
    assert.equal(safePath('v1/corne_left.uf2'), true)
  })

  for (const [why, path] of [['a parent segment', '../x.uf2'], ['a parent segment inside', 'a/../x.uf2'],
    ['a dot segment', './x.uf2'], ['a leading slash', '/x.uf2'], ['a scheme', 'https://evil.test/x.uf2'],
    ['a backslash', 'a\\x.uf2'], ['an empty segment', 'a//x.uf2'], ['another extension', 'x.bin'],
    ['a query', 'x.uf2?y'], ['an encoded character', 'x%2e.uf2'], ['a non-string', 42],
    ['an overlong path', 'a'.repeat(200) + '.uf2']]) {
    it('rejects ' + why, () => {
      assert.equal(safePath(path), false)
    })
  }
})

describe('readManifest', () => {
  it('returns the fields the Studio uses', () => {
    const json = manifest({extra:true, variants:[{...variant(), note:'x'}]})

    const result = read(json)

    assert.deepEqual(result, {zmk:commit, module:commit, variants:[variant()],
      settingsReset:{nice_nano_v2:half('settings_reset-nice_nano_v2.uf2')}})
  })

  it('ignores other top-level fields, such as a Zephyr commit', () => {
    assert.deepEqual(read(manifest({zephyr:commit})), read(manifest()))
  })

  it('accepts a list without settings reset files', () => {
    const json = manifest()
    delete json.settingsReset

    assert.deepEqual(read(json).settingsReset, {})
  })

  it('leaves out settings reset files for controllers it does not know', () => {
    const json = manifest({settingsReset:{unknown_board:half('x.uf2')}})

    assert.deepEqual(read(json).settingsReset, {})
  })

  for (const [why, overrides] of [['an unknown keyboard', {keyboard:'planck'}],
    ['an unknown controller', {controller:'rp2040'}], ['an unknown display', {display:'eink'}],
    ['a keymap CI does not build', {keymap:'repo'}]]) {
    it('leaves out a variant with ' + why, () => {
      const json = manifest({variants:[variant(overrides), variant({id:'kept'})]})

      assert.deepEqual(read(json).variants.map(v => v.id), ['kept'])
    })
  }

  it('does not take a display name from the object prototype', () => {
    assert.deepEqual(read(manifest({variants:[variant({display:'toString'})]})).variants, [])
  })

  for (const [why, json] of [
    ['a list that is not an object', []], ['null', null],
    ['an unknown version', manifest({version:2})], ['a missing version', manifest({version:undefined})],
    ['a short ZMK commit', manifest({zmk:'abc'})], ['an upper-case module commit', manifest({module:'A'.repeat(40)})],
    ['variants that are not a list', manifest({variants:{}})],
    ['settings reset files that are not an object', manifest({settingsReset:[]})],
    ['a variant that is not an object', manifest({variants:['x']})],
    ['a variant without halves', manifest({variants:[variant({halves:undefined})]})],
    ['a variant id with a slash', manifest({variants:[variant({id:'a/b'})]})],
    ['a keyboard that is not a string', manifest({variants:[variant({keyboard:1})]})],
    ['a missing right half', manifest({variants:[variant({halves:{left:half('l.uf2')}})]})],
    ['a half that is not an object', manifest({variants:[variant({halves:{left:'l.uf2', right:half('r.uf2')}})]})],
    ['an unsafe path', manifest({variants:[variant({halves:{left:half('../l.uf2'), right:half('r.uf2')}})]})],
    ['a size that is not an integer', manifest({variants:[variant({halves:{left:half('l.uf2', 512.5), right:half('r.uf2')}})]})],
    ['a size given as text', manifest({variants:[variant({halves:{left:half('l.uf2', '1024'), right:half('r.uf2')}})]})],
    ['a size of zero', manifest({variants:[variant({halves:{left:half('l.uf2', 0), right:half('r.uf2')}})]})],
    ['a negative size', manifest({variants:[variant({halves:{left:half('l.uf2', -512), right:half('r.uf2')}})]})],
    ['a size that is not whole UF2 blocks', manifest({variants:[variant({halves:{left:half('l.uf2', 1000), right:half('r.uf2')}})]})],
    ['a size above the limit', manifest({variants:[variant({halves:{left:half('l.uf2', firmwareLimit + 512), right:half('r.uf2')}})]})],
    ['a bad settings reset file', manifest({settingsReset:{nice_nano_v2:half('/x.uf2')}})],
    ['a missing hash', manifest({variants:[variant({halves:{left:{path:'l.uf2', size:1024}, right:half('r.uf2')}})]})],
    ['an upper-case hash', manifest({variants:[variant({halves:{left:half('l.uf2', 1024, 'B'.repeat(64)), right:half('r.uf2')}})]})],
    ['a short hash', manifest({variants:[variant({halves:{left:half('l.uf2', 1024, 'b'.repeat(63)), right:half('r.uf2')}})]})],
    ['a settings reset file without a hash', manifest({settingsReset:{nice_nano_v2:{path:'s.uf2', size:1024}}})],
  ]) {
    it('rejects ' + why, () => {
      assert.throws(() => read(json))
    })
  }
})

describe('loadManifest', () => {
  it('fetches the list next to index.html and revalidates the cache', async () => {
    const {fetch, calls} = fetcher(() => response(JSON.stringify(manifest())))

    await loadManifest(fetch, BASE, fx.hardware())

    assert.deepEqual(calls, [{url:'https://example.test/studio/' + MANIFEST, options:{cache:'no-cache'}}])
  })

  it('returns the checked list', async () => {
    const {fetch} = fetcher(() => response(JSON.stringify(manifest())))

    const result = await loadManifest(fetch, BASE, fx.hardware())

    assert.deepEqual(result.manifest.variants, [variant()])
    assert.equal(result.problem, undefined)
  })

  it('says when the site has no list', async () => {
    const {fetch} = fetcher(() => response('Not found', 404))

    const {problem} = await loadManifest(fetch, BASE, fx.hardware())

    assert.match(problem, /comes with the published Studio only/)
  })

  it('says when the request fails', async () => {
    const fetch = async () => { throw TypeError('Failed to fetch') }

    const {problem} = await loadManifest(fetch, BASE, fx.hardware())

    assert.match(problem, /could not be loaded/)
  })

  for (const [why, reply] of [['a server error', () => response('', 500)],
    ['text that is not JSON', () => response('<html>')],
    ['a list of the wrong shape', () => response(JSON.stringify(manifest({version:9})))],
    ['a list above the size limit', () => response(' '.repeat(manifestLimit + 1))]]) {
    it('says the list is damaged for ' + why, async () => {
      const {fetch} = fetcher(reply)

      const {problem, manifest: result} = await loadManifest(fetch, BASE, fx.hardware())

      assert.match(problem, /damaged or from another version/)
      assert.equal(result, undefined)
    })
  }
})

describe('match', () => {
  const list = (...variants) => read(manifest({variants:variants.length ? variants : [variant()]}))

  it('finds the variant for the keyboard, controller, display and keymap', () => {
    const m = list(variant({id:'other', keymap:'miryoku'}), variant())

    assert.equal(match(m, doc(), fx.hardware()).variant.id, 'corne-nice_nano_v2-nice_view-default')
  })

  it('finds the OLED variant for 128 x 32 displays', () => {
    const m = list(variant(), variant({id:'oled', display:'OLED'}))
    const design = doc({}, {sides:[oled([]), oled([])]})

    assert.equal(match(m, design, fx.hardware()).variant.id, 'oled')
  })

  it('finds the Miryoku variant when the options are the defaults', () => {
    const m = list(variant(), variant({id:'miryoku', keymap:'miryoku'}))

    assert.equal(match(m, doc({keymap:'miryoku'}), fx.hardware()).variant.id, 'miryoku')
  })

  it('names a keyboard without ready-made firmware', () => {
    const {reasons} = match(list(), doc({keyboard:'lily58'}), fx.hardware())

    assert.deepEqual(reasons, ['There is no ready-made firmware for the Lily58 yet.'])
  })

  it('names a controller without ready-made firmware', () => {
    const {reasons} = match(list(), doc({controller:'nice_nano'}), fx.hardware())

    assert.deepEqual(reasons, ['There is no ready-made firmware for the nice!nano v1 controller yet.'])
  })

  it('falls back to the id for a keyboard missing from the hardware list', () => {
    const {reasons} = match(list(), doc({keyboard:'gone'}), fx.hardware())

    assert.match(reasons[0], /for the gone yet/)
  })

  it('names each half with a custom display size, without also calling the displays different', () => {
    const {reasons} = match(list(), doc({}, {sides:[custom(), fx.design().sides[1]]}), fx.hardware())

    assert.deepEqual(reasons, ['The left display has a custom size. Ready-made firmware is for the display sizes in the display menu.'])
  })

  it('names both halves when both have a custom size', () => {
    const {reasons} = match(list(), doc({}, {sides:[custom(), custom()]}), fx.hardware())

    assert.equal(reasons.length, 2)
    assert.match(reasons[1], /^The right display/)
  })

  it('says when the halves have different displays', () => {
    const {reasons} = match(list(), doc({}, {sides:[fx.design().sides[0], oled([])]}), fx.hardware())

    assert.deepEqual(reasons, ['The halves have different displays. Ready-made firmware has the same display on both halves.'])
  })

  it('says when the right half is central', () => {
    const {reasons} = match(list(), doc({}, {central:1}), fx.hardware())

    assert.match(reasons[0], /right half is the central half/)
  })

  for (const keymap of ['repo', 'own']) {
    it('says when the keymap is ' + keymap, () => {
      const {reasons} = match(list(), doc({keymap}), fx.hardware())

      assert.deepEqual(reasons, ['This design uses a keymap of your own. Ready-made firmware has the stock keymap or Miryoku.'])
    })
  }

  it('says when Miryoku options differ from the defaults', () => {
    const design = doc({keymap:'miryoku', miryoku:{...fx.noMiryoku(), alphas:'colemakdh'}})

    assert.match(match(list(), design, fx.hardware()).reasons[0], /changes Miryoku options/)
  })

  it('says when Miryoku comes from a fork', () => {
    const design = doc({keymap:'miryoku', fork:{repo:'someone/miryoku_zmk', revision:'main'}})

    assert.match(match(list(), design, fx.hardware()).reasons[0], /uses a fork/)
  })

  it('ignores Miryoku options while the stock keymap is chosen', () => {
    const design = doc({miryoku:{...fx.noMiryoku(), alphas:'colemakdh'}})

    assert.ok(match(list(), design, fx.hardware()).variant)
  })

  it('lists every reason at once', () => {
    const design = doc({keyboard:'lily58', keymap:'own'}, {central:1})

    assert.equal(match(list(), design, fx.hardware()).reasons.length, 3)
  })

  it('says when each part exists but not this combination', () => {
    const m = list(variant(), variant({id:'lily', keyboard:'lily58', keymap:'miryoku'}))

    const {reasons} = match(m, doc({keyboard:'lily58'}), fx.hardware())

    assert.deepEqual(reasons, ['There is no ready-made firmware for this combination yet.'])
  })

  it('finds nothing in an empty list', () => {
    const {reasons} = match(read(manifest({variants:[]})), doc(), fx.hardware())

    assert.equal(reasons.length, 2)
  })
})

describe('firmwareProblem', () => {
  it('accepts a UF2 file of the listed size', () => {
    assert.equal(firmwareProblem(uf2(), 1024), '')
  })

  it('accepts a file that starts inside a larger buffer', () => {
    const buffer = new Uint8Array(1536)
    buffer.set(uf2(), 512)

    assert.equal(firmwareProblem(buffer.subarray(512), 1024), '')
  })

  it('rejects a file of another size', () => {
    assert.match(firmwareProblem(uf2(), 1536), /wrong size/)
  })

  for (const [why, offset] of [['first magic number', 0], ['second magic number', 4], ['end magic number', 508]]) {
    it('rejects a file without the ' + why, () => {
      const bytes = uf2()
      bytes[offset] ^= 0xff

      assert.match(firmwareProblem(bytes, 1024), /not a firmware file/)
    })
  }
})

describe('sha256', () => {
  it('is the lowercase hex digest', async () => {
    assert.equal(await sha256(new TextEncoder().encode('abc')),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})

describe('fetchFirmware', () => {
  const entry = half('corne-left.uf2', 1024, hashOf(uf2()))

  it('fetches the file from the firmware folder and returns its bytes', async () => {
    const {fetch, calls} = fetcher(() => response(uf2()))

    const bytes = await fetchFirmware(fetch, BASE, entry)

    assert.equal(bytes.length, 1024)
    assert.deepEqual(calls, [{url:'https://example.test/studio/firmware/corne-left.uf2', options:{cache:'no-cache'}}])
  })

  it('refuses a path outside the firmware folder without fetching it', async () => {
    const {fetch, calls} = fetcher(() => response(uf2()))

    await assert.rejects(fetchFirmware(fetch, BASE, half('../index.uf2')), /outside the firmware folder/)
    assert.equal(calls.length, 0)
  })

  it('says when the request fails', async () => {
    const fetch = async () => { throw TypeError('Failed to fetch') }

    await assert.rejects(fetchFirmware(fetch, BASE, entry), /could not be loaded/)
  })

  it('says when the server answers with an error', async () => {
    const {fetch} = fetcher(() => response(uf2(), 404))

    await assert.rejects(fetchFirmware(fetch, BASE, entry), /could not be loaded/)
  })

  it('rejects a file that fails the check', async () => {
    const {fetch} = fetcher(() => response(uf2(1)))

    await assert.rejects(fetchFirmware(fetch, BASE, entry), /wrong size/)
  })

  it('rejects a file whose hash differs from the list', async () => {
    const {fetch} = fetcher(() => response(uf2()))

    await assert.rejects(fetchFirmware(fetch, BASE, half('corne-left.uf2')), /does not match the list/)
  })

  it('refuses to go on without SubtleCrypto', async () => {
    const {fetch} = fetcher(() => response(uf2()))

    await assert.rejects(fetchFirmware(fetch, BASE, entry, null), /without HTTPS/)
  })
})

describe('fileName', () => {
  it('is the last segment of the path', () => {
    assert.equal(fileName(half('v1/corne-left.uf2')), 'corne-left.uf2')
  })
})

describe('bootloaderInfo', () => {
  it('recognises the information file of a UF2 bootloader', () => {
    assert.equal(bootloaderInfo('UF2 Bootloader 0.6.0 lib/nrfx (v2.0.0)\r\nModel: nice!nano\r\n'), true)
  })

  for (const [why, text] of [['other text', 'Hello'], ['the words later in the text', 'Not a UF2 Bootloader'],
    ['a longer first word', 'UF2 Bootloaders'], ['something that is not text', undefined]]) {
    it('rejects ' + why, () => {
      assert.equal(bootloaderInfo(text), false)
    })
  }
})

describe('restartOutcome', () => {
  it('counts a central half that stopped answering as restarted', () => {
    assert.equal(restartOutcome(Error('The keyboard did not answer'), false), '')
  })

  it('reports a central half that refused', () => {
    const error = Object.assign(Error('Double-tap the reset button instead.'), {status:2})

    assert.equal(restartOutcome(error, false), 'Double-tap the reset button instead.')
  })

  it('reports a peripheral that did not answer', () => {
    assert.equal(restartOutcome(Error('The keyboard did not answer'), true), 'The keyboard did not answer')
  })

  it('reports a peripheral that is not connected', () => {
    const error = Object.assign(Error('The other half is not connected.'), {status:3})

    assert.equal(restartOutcome(error, true), 'The other half is not connected.')
  })

  it('has a sentence for a failure without a message', () => {
    assert.equal(restartOutcome(Object.assign(Error(''), {status:3}), false), 'The keyboard did not restart.')
  })
})
