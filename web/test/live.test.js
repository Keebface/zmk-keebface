import {describe, it, before} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {DESIGN_VERSION, capacity, decodeDesign, crc16, encodeDesign, frame, frameParser, connectedHalves, helloFlag, link, mismatch,
  pusher, request, status, GAP_MS, REPLY, NO_EFFECT, WIRE_VERSION} from '../live.js'

// The firmware's own decoder and framing (src/design.c, src/wire.c), built by scripts/build-web.py.
let firmware
before(async () => {
  let bytes
  try {
    bytes = await readFile(new URL('./live.wasm', import.meta.url))
  } catch {
    throw Error('web/test/live.wasm is missing: run python3 scripts/build-web.py first')
  }
  firmware = (await WebAssembly.instantiate(bytes)).instance.exports
  firmware._initialize()
})

// Widget ids and sizes as in src/widgets.h, in the shape of wasm/widgets.json.
const widgets = () => ({
  battery: {id:0, w:30, h:10, styles:[{id:'percent', w:30, h:10}, {id:'icon', w:16, h:10}]},
  link: {id:1, w:12, h:14},
  layer: {id:2, w:30, h:12, styles:[{id:'number', w:30, h:12}, {id:'dots', w:29, h:11}, {id:'name', w:30, h:12}]},
  profile: {id:3, w:14, h:12, styles:[{id:'number', w:14, h:12}, {id:'dots', w:27, h:7}]},
  wpm: {id:4, w:32, h:10},
  graph: {id:5, w:32, h:16},
  mods: {id:6, w:31, h:9},
  pup: {id:7, w:30, h:24},
  cat: {id:8, w:30, h:24},
})
const effectIds = () => ({plasma:0, helix:7, image:25})
const helix = (over = {}) => ({key:'helix', x:6, y:25, w:56, h:70, ms:125, flip:false, invert:false, ...over})
const widget = (key, x, y, style) => {
  const info = widgets()[key]
  const size = style ? info.styles.find(s => s.id === style) : info.styles?.[0] ?? info
  return {key, x, y, w:size.w, h:size.h, ...(info.styles ? {style:style ?? info.styles[0].id} : {})}
}
const view = items => ({w:68, h:160, items})

/** Runs a blob through the firmware decoder; returns the error code and the decoded fields. */
function decode(blob, w = 68, h = 160) {
  new Uint8Array(firmware.memory.buffer, firmware.input(), blob.length).set(blob)
  const error = firmware.decode(blob.length, w, h)
  const out = new Int32Array(firmware.memory.buffer, firmware.output(), 10 + 5 * 9)
  const [effect, x, y, width, height, invert, flip, ms, image, invertScreen] = out
  const places = Object.fromEntries(Object.entries(widgets()).map(([key, {id}]) => {
    const [px, py, pw, ph, style] = out.subarray(10 + 5 * id, 15 + 5 * id)
    return [key, {x:px, y:py, w:pw, h:ph, style}]
  }).filter(([, place]) => place.x >= 0))
  return {error, effect, x, y, w:width, h:height, invert, flip, ms, image, invertScreen, places}
}

describe('encodeDesign', () => {
  it('writes the animation rectangle, frame time and options into the header', () => {
    const blob = encodeDesign(view([helix({invert:true, ms:300})]), widgets(), effectIds())
    assert.deepEqual([...blob], [DESIGN_VERSION, 1, 7, 6, 25, 56, 70, 300 & 0xff, 300 >> 8, 0])
  })

  it('sets the flip bit separately from the invert bit', () => {
    const blob = encodeDesign(view([helix({flip:true})]), widgets(), effectIds())
    assert.equal(blob[1], 2)
  })

  it('sets the whole-display invert bit, with and without an animation', () => {
    const inverted = items => encodeDesign({...view(items), invert:true}, widgets(), effectIds())
    assert.deepEqual([inverted([widget('link', 5, 2)])[1], inverted([helix({invert:true, flip:true})])[1]], [4, 7])
  })

  it('marks a display without animation with the no-effect id', () => {
    const blob = encodeDesign(view([widget('link', 5, 2)]), widgets(), effectIds())
    assert.equal(blob[2], NO_EFFECT)
    assert.deepEqual([...blob.subarray(9)], [1, 1, 5, 2, 0])
  })

  it('writes each widget as id, x, y and the index of its style', () => {
    const blob = encodeDesign(view([widget('layer', 3, 139, 'name'), widget('battery', 33, 4, 'icon')]),
      widgets(), effectIds())
    assert.deepEqual([...blob.subarray(9)], [2, 2, 3, 139, 2, 0, 33, 4, 1])
  })

  it('appends the bytes of an image after the widgets', () => {
    const image = {key:'image', x:0, y:0, w:8, h:8, ms:125, flip:false, invert:false, bits:'ff00ff00ff00ff81'}
    const blob = encodeDesign(view([image, widget('link', 5, 20)]), widgets(), effectIds())
    assert.equal(blob.length, 10 + 4 + 8)
    assert.deepEqual([...blob.subarray(14)], [0xff, 0, 0xff, 0, 0xff, 0, 0xff, 0x81])
  })

  it('refuses a display larger than 255 pixels', () => {
    assert.throws(() => encodeDesign({w:68, h:256, items:[]}, widgets(), effectIds()), /up to 255/)
  })

  it('refuses an animation the firmware has no id for', () => {
    assert.throws(() => encodeDesign(view([helix({key:'unknown'})]), widgets(), effectIds()), /no animation "unknown"/)
  })

  it('refuses a style the widget does not have', () => {
    const item = {...widget('battery', 1, 1), style:'huge'}
    assert.throws(() => encodeDesign(view([item]), widgets(), effectIds()), /Unknown style "huge"/)
  })
})

describe('firmware decoder on encoded designs', () => {
  it('reads back the animation and every widget of a full design', () => {
    const side = view([helix(), widget('graph', 4, 106), widget('wpm', 36, 115), widget('layer', 3, 139, 'dots'),
      widget('mods', 35, 145), widget('battery', 33, 4, 'icon'), widget('link', 5, 2)])
    const got = decode(encodeDesign(side, widgets(), effectIds()))
    assert.equal(got.error, 0)
    assert.deepEqual({effect:got.effect, x:got.x, y:got.y, w:got.w, h:got.h, invert:got.invert, flip:got.flip, ms:got.ms},
      {effect:7, x:6, y:25, w:56, h:70, invert:0, flip:0, ms:125})
    assert.deepEqual(got.places, {
      battery: {x:33, y:4, w:16, h:10, style:1},
      link: {x:5, y:2, w:12, h:14, style:0},
      layer: {x:3, y:139, w:29, h:11, style:1},
      wpm: {x:36, y:115, w:32, h:10, style:0},
      graph: {x:4, y:106, w:32, h:16, style:0},
      mods: {x:35, y:145, w:31, h:9, style:0},
    })
  })

  it('knows the size of every widget style the editor knows', () => {
    for (const [key, info] of Object.entries(widgets())) {
      for (const style of info.styles ?? [undefined]) {
        const got = decode(encodeDesign(view([widget(key, 0, 0, style?.id)]), widgets(), effectIds()))
        const size = style ?? info
        assert.deepEqual([got.error, got.places[key].w, got.places[key].h], [0, size.w, size.h], key)
      }
    }
  })

  it('reads the invert and flip options', () => {
    const got = decode(encodeDesign(view([helix({invert:true, flip:true})]), widgets(), effectIds()))
    assert.deepEqual([got.error, got.invert, got.flip], [0, 1, 1])
  })

  it('reads the whole-display invert apart from the animation invert', () => {
    const read = (side, animation) => {
      const got = decode(encodeDesign({...view([helix({invert:animation})]), invert:side}, widgets(), effectIds()))
      return [got.error, got.invertScreen, got.invert]
    }
    assert.deepEqual([read(true, false), read(false, true), read(true, true)], [[0, 1, 0], [0, 0, 1], [0, 1, 1]])
  })

  it('points at the image bytes behind the widgets', () => {
    const image = {key:'image', x:2, y:3, w:9, h:8, ms:125, flip:false, invert:false, bits:'ff'.repeat(8) + '00'}
    const got = decode(encodeDesign(view([image, widget('link', 5, 20)]), widgets(), effectIds()))
    assert.deepEqual([got.error, got.effect, got.image], [0, 25, 14])
  })

  it('accepts a display with widgets only', () => {
    const got = decode(encodeDesign(view([widget('pup', 2, 4)]), widgets(), effectIds()))
    assert.deepEqual([got.error, got.effect, Object.keys(got.places)], [0, NO_EFFECT, ['pup']])
  })

  it('accepts an animation that fills the display exactly', () => {
    assert.equal(decode(encodeDesign(view([helix({x:0, y:0, w:68, h:160})]), widgets(), effectIds())).error, 0)
  })
})

describe('firmware decoder on invalid blobs', () => {
  const valid = () => encodeDesign(view([helix(), widget('link', 5, 2)]), widgets(), effectIds())
  const errors = {version:1, truncated:2, flags:3, effect:4, rectangle:5, frameTime:6, widget:7, length:8, image:9}
  const broken = change => { const blob = valid(); change(blob); return decode(blob).error }

  it('rejects an empty blob', () => assert.equal(decode(new Uint8Array()).error, errors.version))
  it('rejects a newer version', () => assert.equal(broken(b => { b[0] = DESIGN_VERSION + 1 }), errors.version))
  it('rejects a version older than the oldest it can read', () => assert.equal(broken(b => { b[0] = 1 }), errors.version))
  it('reads a design stored by firmware of the previous version', () => assert.equal(broken(b => { b[0] = 2 }), 0))
  it('rejects a blob shorter than the header', () => assert.equal(decode(valid().subarray(0, 9)).error, errors.truncated))
  it('rejects unknown flag bits', () => assert.equal(broken(b => { b[1] = 8 }), errors.flags))
  it('rejects an effect id past the last effect', () =>
    assert.equal(broken(b => { b[2] = firmware.effect_count() }), errors.effect))
  it('rejects an animation narrower than 8 pixels', () => assert.equal(broken(b => { b[5] = 7 }), errors.rectangle))
  it('rejects an animation lower than 8 pixels', () => assert.equal(broken(b => { b[6] = 7 }), errors.rectangle))
  it('rejects an animation past the right edge', () => assert.equal(broken(b => { b[3] = 13 }), errors.rectangle))
  it('rejects an animation past the bottom edge', () => assert.equal(broken(b => { b[4] = 91 }), errors.rectangle))
  it('rejects a frame time under 40 ms', () => assert.equal(broken(b => { b[7] = 39; b[8] = 0 }), errors.frameTime))
  it('rejects a frame time over 1000 ms', () =>
    assert.equal(broken(b => { b[7] = 1001 & 0xff; b[8] = 1001 >> 8 }), errors.frameTime))
  it('accepts the frame time limits', () => {
    assert.equal(broken(b => { b[7] = 40; b[8] = 0 }), 0)
    assert.equal(broken(b => { b[7] = 1000 & 0xff; b[8] = 1000 >> 8 }), 0)
  })
  it('rejects more widgets than exist', () => assert.equal(broken(b => { b[9] = 10 }), errors.widget))
  it('rejects an unknown widget id', () => assert.equal(broken(b => { b[10] = firmware.widget_count() }), errors.widget))
  it('rejects an unknown style', () => assert.equal(broken(b => { b[13] = 1 }), errors.widget))
  it('rejects a widget past the right edge', () => assert.equal(broken(b => { b[11] = 57 }), errors.widget))
  it('rejects a widget past the bottom edge', () => assert.equal(broken(b => { b[12] = 147 }), errors.widget))
  it('rejects a widget listed twice', () => {
    const blob = new Uint8Array([...valid(), 1, 20, 20, 0])
    blob[9] = 2
    assert.equal(decode(blob).error, errors.widget)
  })
  it('rejects trailing bytes', () => assert.equal(decode(new Uint8Array([...valid(), 0])).error, errors.length))
  it('rejects a widget count that does not match the length', () =>
    assert.equal(broken(b => { b[9] = 0 }), errors.length))
  it('rejects an image without its pixels', () => assert.equal(broken(b => { b[2] = 25 }), errors.length))
  it('rejects set padding bits in the last image byte', () => {
    const image = {key:'image', x:0, y:0, w:9, h:9, ms:125, flip:false, invert:false, bits:'00'.repeat(10) + '01'}
    assert.equal(decode(encodeDesign(view([image]), widgets(), effectIds())).error, errors.image)
  })
  it('rejects a design made for a larger display', () =>
    assert.equal(decode(valid(), 32, 128).error, errors.rectangle))
  it('ignores the rectangle and frame time when there is no animation', () =>
    assert.equal(decode(new Uint8Array([DESIGN_VERSION, 0, NO_EFFECT, 200, 200, 0, 0, 0, 0, 0])).error, 0))
})

describe('decodeDesign', () => {
  const full = () => view([helix({invert:true, flip:true, ms:300}), widget('battery', 33, 4, 'icon'), widget('link', 5, 2),
    widget('layer', 3, 139, 'name'), widget('profile', 40, 20, 'dots'), widget('wpm', 36, 115)])
  const read = blob => decodeDesign(blob, widgets(), effectIds()).items
  const blob = () => encodeDesign(full(), widgets(), effectIds())
  const broken = change => { const bytes = blob(); change(bytes); return () => read(bytes) }

  it('returns the items that encodeDesign was given', () => assert.deepEqual(read(blob()), full().items))

  it('returns an image with its pixels', () => {
    const image = {key:'image', x:2, y:3, w:9, h:9, ms:125, flip:false, invert:false, bits:'0f'.repeat(10) + '80'}
    const side = view([image, widget('link', 5, 20)])
    assert.deepEqual(read(encodeDesign(side, widgets(), effectIds())), side.items)
  })

  it('returns whether the whole display is inverted', () => {
    const inverted = invert => decodeDesign(encodeDesign({...full(), invert}, widgets(), effectIds()), widgets(), effectIds())
    assert.deepEqual([inverted(true).invert, inverted(false).invert, inverted(true).items], [true, false, full().items])
  })

  it('returns only widgets when the keyboard shows no animation', () => {
    const side = view([widget('pup', 2, 4)])
    assert.deepEqual(read(encodeDesign(side, widgets(), effectIds())), side.items)
  })

  it('rejects an empty blob', () => assert.throws(() => read(new Uint8Array()), /does not understand/))
  it('rejects a newer design version', () => assert.throws(broken(b => { b[0]++ }), /does not understand/))
  it('rejects a design version older than the oldest it can read', () => assert.throws(broken(b => { b[0] = 1 }), /does not understand/))
  it('reads a design of the previous version from the keyboard', () => {
    const old = blob()
    old[0] = 2
    assert.deepEqual(read(old), read(blob()))
  })
  it('rejects an animation it does not know', () => assert.throws(broken(b => { b[2] = 99 }), /does not understand/))
  it('rejects a widget it does not know', () => assert.throws(broken(b => { b[10] = 99 }), /does not understand/))
  it('rejects a style it does not know', () => assert.throws(broken(b => { b[13] = 9 }), /does not understand/))
  it('rejects a style on a widget without styles', () => assert.throws(broken(b => { b[17] = 1 }), /does not understand/))
  it('rejects a blob with bytes missing', () => assert.throws(() => read(blob().subarray(0, 20)), /does not understand/))
  it('rejects a blob with extra bytes', () => assert.throws(() => read(Uint8Array.from([...blob(), 0])), /does not understand/))
})

describe('firmware encoder', () => {
  const again = blob => {
    new Uint8Array(firmware.memory.buffer, firmware.input(), blob.length).set(blob)
    const size = firmware.reencode(blob.length, 68, 160)
    return [...new Uint8Array(firmware.memory.buffer, firmware.frame_bytes(), size)]
  }

  it('writes a decoded design back as the same bytes', () => {
    const blob = encodeDesign(view([helix({invert:true, ms:300}), widget('battery', 33, 4, 'icon'), widget('link', 5, 2),
      widget('profile', 40, 20, 'dots'), widget('wpm', 36, 115)]), widgets(), effectIds())
    assert.deepEqual(again(blob), [...blob])
  })

  it('writes the image pixels after the widgets', () => {
    const image = {key:'image', x:2, y:3, w:9, h:9, ms:125, flip:true, invert:false, bits:'0f'.repeat(10) + '80'}
    const blob = encodeDesign(view([image, widget('link', 5, 20)]), widgets(), effectIds())
    assert.deepEqual(again(blob), [...blob])
  })

  it('writes the whole-display invert', () => {
    const blob = encodeDesign({...view([helix({flip:true}), widget('link', 5, 2)]), invert:true}, widgets(), effectIds())
    assert.deepEqual(again(blob), [...blob])
  })

  it('writes a design without animation', () => {
    const blob = encodeDesign(view([widget('pup', 2, 4)]), widgets(), effectIds())
    assert.deepEqual(again(blob), [...blob])
  })
})

describe('crc16', () => {
  it('matches the standard check value for "123456789"', () => {
    assert.equal(crc16(new TextEncoder().encode('123456789')), 0x29b1)
  })

  it('matches the firmware', () => {
    const bytes = Uint8Array.from({length:300}, (_, i) => (i * 37 + 11) & 0xff)
    new Uint8Array(firmware.memory.buffer, firmware.input(), bytes.length).set(bytes)
    assert.equal(crc16(bytes), firmware.crc(bytes.length))
  })
})

/** Feeds bytes to the firmware parser; returns the frames it reports as {type, payload}. */
function firmwareFrames(bytes, {capacity = 4096, times = () => 0} = {}) {
  firmware.wire_reset(capacity)
  const frames = []
  bytes.forEach((byte, i) => {
    if (firmware.wire_feed(byte, times(i))) {
      const payload = new Uint8Array(firmware.memory.buffer, firmware.wire_payload(), firmware.wire_length())
      frames.push({type:firmware.wire_type(), payload:[...payload]})
    }
  })
  return frames
}

/** Collects the frames the editor's parser reports for the byte chunks. */
function editorFrames(chunks, options) {
  const frames = []
  const feed = frameParser((type, payload) => frames.push({type, payload:[...payload]}), options)
  chunks.forEach(feed)
  return frames
}

describe('frame', () => {
  it('produces the same bytes as the firmware', () => {
    const payload = Uint8Array.from({length:40}, (_, i) => i * 5)
    new Uint8Array(firmware.memory.buffer, firmware.input(), payload.length).set(payload)
    const size = firmware.wire_frame(request.set, payload.length)
    assert.deepEqual([...frame(request.set, payload)],
      [...new Uint8Array(firmware.memory.buffer, firmware.frame_bytes(), size)])
  })

  it('is the same when the firmware builds it with the payload already in place', () => {
    const payload = Uint8Array.from({length:1415}, (_, i) => i * 7)
    new Uint8Array(firmware.memory.buffer, firmware.input(), payload.length).set(payload)
    const size = firmware.wire_frame_in_place(request.get | REPLY, payload.length)
    assert.deepEqual([...new Uint8Array(firmware.memory.buffer, firmware.frame_bytes(), size)],
      [...frame(request.get | REPLY, payload)])
  })

  it('is read by the firmware parser, with and without payload', () => {
    assert.deepEqual(firmwareFrames([...frame(request.hello), ...frame(request.set, [1, 2, 3])]),
      [{type:request.hello, payload:[]}, {type:request.set, payload:[1, 2, 3]}])
  })
})

for (const [name, frames] of [['firmware frame parser', bytes => firmwareFrames(bytes)],
  ['editor frame parser', bytes => editorFrames([bytes])]]) {
  describe(name, () => {
    const good = [...frame(request.set, [9, 8, 7])]

    it('skips noise before a frame', () => {
      assert.deepEqual(frames([0, 0x50, 0x50, 0x00, ...good]), [{type:request.set, payload:[9, 8, 7]}])
    })

    it('accepts a frame right after a repeated first magic byte', () => {
      assert.deepEqual(frames([0x50, ...good]), [{type:request.set, payload:[9, 8, 7]}])
    })

    it('drops a frame with a damaged payload and reads the next one', () => {
      const damaged = [...good]
      damaged[6] ^= 1
      assert.deepEqual(frames([...damaged, ...good]), [{type:request.set, payload:[9, 8, 7]}])
    })

    it('drops a frame whose second checksum byte is wrong', () => {
      const damaged = [...good]
      damaged[damaged.length - 1] ^= 1
      assert.deepEqual(frames(damaged), [])
    })
  })
}

describe('firmware frame parser limits', () => {
  it('drops a frame longer than its buffer and reads the next one', () => {
    const bytes = [...frame(request.set, new Uint8Array(20)), ...frame(request.hello)]
    assert.deepEqual(firmwareFrames(bytes, {capacity:10}), [{type:request.hello, payload:[]}])
  })

  it('accepts a frame that fills its buffer exactly', () => {
    assert.equal(firmwareFrames([...frame(request.set, new Uint8Array(10))], {capacity:10}).length, 1)
  })

  it('abandons a frame after a long silence', () => {
    const half = [...frame(request.set, [1, 2, 3])].slice(0, 6)
    const bytes = [...half, ...frame(request.hello)]
    const times = i => i < half.length ? 0 : GAP_MS + 1
    assert.deepEqual(firmwareFrames(bytes, {times}), [{type:request.hello, payload:[]}])
  })

  it('keeps a frame together across a silence just under the limit', () => {
    const bytes = [...frame(request.set, [1, 2, 3])]
    assert.equal(firmwareFrames(bytes, {times:i => i < 6 ? 0 : GAP_MS}).length, 1)
  })
})

describe('editor frame parser limits', () => {
  it('reads a frame split over several chunks', () => {
    const bytes = [...frame(request.set, [1, 2, 3])]
    assert.deepEqual(editorFrames([bytes.slice(0, 4), bytes.slice(4, 7), bytes.slice(7)]),
      [{type:request.set, payload:[1, 2, 3]}])
  })

  it('drops a frame longer than its capacity and reads the next one', () => {
    const bytes = [...frame(request.set, new Uint8Array(20)), ...frame(request.hello)]
    assert.deepEqual(editorFrames([bytes], {capacity:10}), [{type:request.hello, payload:[]}])
  })

  it('abandons a frame after a long silence', () => {
    let time = 0
    const half = [...frame(request.set, [1, 2, 3])].slice(0, 6)
    const frames = []
    const feed = frameParser((type, payload) => frames.push({type, payload:[...payload]}), {now:() => time})
    feed(half)
    time = GAP_MS + 1
    feed(frame(request.hello))
    assert.deepEqual(frames, [{type:request.hello, payload:[]}])
  })
})

/**
 * A keyboard for link(): answers frames like src/live_usb.c, using the firmware's parser and decoder.
 * `silent` makes it ignore requests; `failStore` makes save and reset fail. `flags` is the last hello byte,
 * null for firmware from before it; the peer requests work when it has helloFlag.peer. `answers` overrides
 * the status byte per request type.
 */
function keyboard({w = 68, h = 160, silent = false, failStore = false, shown = null, flags = null, peer = [],
  answers = {}} = {}) {
  const sets = [], peerSets = []
  const transport = {
    sent: [],
    onData: () => {},
    async send(bytes) {
      transport.sent.push([...bytes])
      for (const {type, payload} of firmwareFrames([...bytes])) {
        if (silent) continue
        let answer = [2]
        const relays = flags !== null && flags & helloFlag.peer
        if (type === request.hello) {
          answer = [0, WIRE_VERSION, w, h, firmware.effect_count(), firmware.widget_count(), ...flags === null ? [] : [flags]]
        }
        if (type === request.set) {
          const {error} = decode(Uint8Array.from(payload), w, h)
          answer = error ? [1, error] : [0]
          if (!error) sets.push(payload)
        }
        if (type === request.save || type === request.reset) answer = [failStore ? 3 : 0]
        if (type === request.get) answer = shown ? [0, ...shown] : [3]
        if (flags !== null && type === request.bootloader) answer = [flags & helloFlag.bootloader ? 0 : 3]
        if (relays && type === request.peerSet) {
          const {error} = decode(Uint8Array.from(payload), 255, 255)
          answer = error ? [1, error] : [0]
          if (!error) peerSets.push(payload)
        }
        if (relays && (type === request.peerSave || type === request.peerReset)) answer = [failStore ? 3 : 0]
        if (relays && type === request.peerGet) answer = [0, ...peer]
        if (relays && type === request.peerBootloader) answer = [flags & helloFlag.peerConnected ? 0 : 3]
        if (type in answers) answer = [answers[type]]
        transport.onData(frame(type | REPLY, answer))
      }
    },
  }
  return {transport, sets, peerSets}
}

/** Timers that fire only when the test says so. */
function manualTimers() {
  const pending = new Map()
  let next = 1
  return {
    setTimer: fn => { pending.set(next, fn); return next++ },
    clearTimer: id => pending.delete(id),
    fire: () => { for (const [id, fn] of [...pending]) { pending.delete(id); fn() } },
    count: () => pending.size,
  }
}

describe('link', () => {
  const blob = () => encodeDesign(view([helix(), widget('link', 5, 2)]), widgets(), effectIds())

  it('reports the display size and counts from hello', async () => {
    const {transport} = keyboard({w:32, h:128})
    assert.deepEqual(await link(transport).hello(),
      {version:WIRE_VERSION, w:32, h:128, effects:firmware.effect_count(), widgets:firmware.widget_count(),
        bootloader:false, peer:false, peerConnected:false})
  })

  it('reads each flag of the last hello byte', async () => {
    const read = async flags => {
      const {bootloader, peer, peerConnected} = await link(keyboard({flags}).transport).hello()
      return [bootloader, peer, peerConnected]
    }
    assert.deepEqual(await Promise.all([1, 2, 4, 0].map(read)),
      [[true, false, false], [false, true, false], [false, false, true], [false, false, false]])
  })

  it('ignores hello bytes after the flags, which newer firmware may add', async () => {
    const transport = {onData: () => {}, async send() {
      transport.onData(frame(request.hello | REPLY, [0, WIRE_VERSION, 68, 160, 26, 9, helloFlag.peer, 99]))
    }}
    assert.equal((await link(transport).hello()).peer, true)
  })

  it('sends a design that the keyboard accepts', async () => {
    const {transport, sets} = keyboard()
    await link(transport).set(blob())
    assert.deepEqual(sets, [[...blob()]])
  })

  it('explains why the keyboard rejected a design', async () => {
    const {transport} = keyboard({w:32, h:128})
    await assert.rejects(link(transport).set(blob()), /rejected the design: animation outside the display/)
  })

  it('reads the design that the keyboard shows', async () => {
    const {transport} = keyboard({shown:blob()})
    assert.deepEqual([...await link(transport).get()], [...blob()])
  })

  it('rejects get when the keyboard cannot report its design', async () => {
    const {transport} = keyboard()
    await assert.rejects(link(transport).get())
  })

  it('resolves save and reset when the keyboard stores them', async () => {
    const {transport} = keyboard()
    const connection = link(transport)
    await connection.save()
    await connection.reset()
    assert.deepEqual(transport.sent.map(bytes => bytes[2]), [request.save, request.reset])
  })

  it('rejects save when the keyboard cannot store', async () => {
    const {transport} = keyboard({failStore:true})
    await assert.rejects(link(transport).save(), /could not store/)
  })

  it('tells to try again later when the keyboard cannot store', async () => {
    const {transport} = keyboard({failStore:true})
    await assert.rejects(link(transport).save(), /try again later/)
  })

  it('gives the status byte of a refusal with the error', async () => {
    const {transport} = keyboard({failStore:true})
    await assert.rejects(link(transport).save(), error => error.status === status.failed)
  })

  it('rejects an answer with an unknown status', async () => {
    const transport = {onData: () => {}, async send() { transport.onData(frame(request.save | REPLY, [9])) }}
    await assert.rejects(link(transport).save(), /reported error 9/)
  })

  it('rejects a hello answer that is too short', async () => {
    const transport = {onData: () => {}, async send() { transport.onData(frame(request.hello | REPLY, [0, 1])) }}
    await assert.rejects(link(transport).hello(), /incomplete answer/)
  })

  it('rejects when the keyboard does not answer in time', async () => {
    const timers = manualTimers()
    const {transport} = keyboard({silent:true})
    const pending = link(transport, timers).hello()
    await Promise.resolve()
    await Promise.resolve()
    timers.fire()
    await assert.rejects(pending, /did not answer/)
  })

  describe('after a request timed out', () => {
    /** A keyboard that answers nothing by itself; the test delivers replies with transport.onData. */
    async function timedOut(ask) {
      const timers = manualTimers()
      const {transport} = keyboard({silent:true})
      const connection = link(transport, timers)
      const first = ask(connection)
      await Promise.resolve()
      await Promise.resolve()
      timers.fire()
      await assert.rejects(first, /did not answer/)
      return {transport, connection, timers}
    }

    it('does not take the late reply as the answer to the next request of that type', async () => {
      const {transport, connection} = await timedOut(c => c.get())
      const next = connection.get()
      transport.onData(frame(request.get | REPLY, [0, ...blob()]))
      await assert.rejects(next, /stopped answering/)
    })

    it('rejects later requests without sending them', async () => {
      const {transport, connection, timers} = await timedOut(c => c.save())
      await assert.rejects(connection.save(), /stopped answering/)
      await assert.rejects(connection.set(blob()), /stopped answering/)
      assert.deepEqual([transport.sent.map(bytes => bytes[2]), timers.count()], [[request.save], 0])
    })

    it('rejects the requests that were queued behind it', async () => {
      let queued
      const {transport} = await timedOut(c => {
        const first = c.save()
        queued = assert.rejects(c.hello(), /stopped answering/)
        return first
      })
      await queued
      assert.equal(transport.sent.length, 1)
    })
  })

  it('ignores an answer to another request and clears the timer on the right one', async () => {
    const timers = manualTimers()
    const transport = {onData: () => {}, async send() {
      transport.onData(frame(request.set | REPLY, [0]))
      transport.onData(frame(request.save | REPLY, [0]))
    }}
    await link(transport, timers).save()
    assert.equal(timers.count(), 0)
  })

  it('rejects when sending fails, and still runs the next request', async () => {
    const {transport} = keyboard()
    const send = transport.send
    let fail = true
    transport.send = bytes => fail ? Promise.reject(Error('unplugged')) : send(bytes)
    const connection = link(transport)
    await assert.rejects(connection.save(), /unplugged/)
    fail = false
    await connection.save()
  })

  it('runs requests one at a time, in order', async () => {
    const {transport} = keyboard()
    const connection = link(transport)
    await Promise.all([connection.set(blob()), connection.save(), connection.hello()])
    assert.deepEqual(transport.sent.map(bytes => bytes[2]), [request.set, request.save, request.hello])
  })
})

describe('link to the peripheral half', () => {
  const blob = () => encodeDesign(view([helix(), widget('link', 5, 2)]), widgets(), effectIds())
  const relaying = (over = {}) => keyboard({flags:helloFlag.peer | helloFlag.peerConnected, ...over})

  it('sends a design for the peripheral with its own request', async () => {
    const {transport, sets, peerSets} = relaying()
    await link(transport).peer.set(blob())
    assert.deepEqual([transport.sent.map(bytes => bytes[2]), peerSets, sets], [[request.peerSet], [[...blob()]], []])
  })

  it('explains why the central rejected a design for the peripheral', async () => {
    const {transport} = relaying()
    const broken = blob()
    broken[9] = 5
    await assert.rejects(link(transport).peer.set(broken), /rejected the design: wrong length/)
  })

  it('stores and forgets the peripheral design with their own requests', async () => {
    const {transport} = relaying()
    const connection = link(transport)
    await connection.peer.save()
    await connection.peer.reset()
    assert.deepEqual(transport.sent.map(bytes => bytes[2]), [request.peerSave, request.peerReset])
  })

  it('rejects storing the peripheral design when the central cannot store', async () => {
    const {transport} = relaying({failStore:true})
    await assert.rejects(link(transport).peer.save(), /could not store/)
  })

  it('reads the central copy of the peripheral design', async () => {
    const {transport} = relaying({peer:[...blob()]})
    assert.deepEqual([...await link(transport).peer.get()], [...blob()])
  })

  it('reads an empty blob when the peripheral shows its built-in design', async () => {
    const {transport} = relaying()
    assert.equal((await link(transport).peer.get()).length, 0)
  })

  it('reports firmware that cannot relay as not knowing the request', async () => {
    const {transport} = keyboard()
    await assert.rejects(link(transport).peer.get(), error => error.status === status.unknownType &&
      /does not know this request/.test(error.message))
  })
})

describe('bootloader', () => {
  it('asks the connected half to restart into its bootloader', async () => {
    const {transport} = keyboard({flags:helloFlag.bootloader})
    await link(transport).bootloader()
    assert.deepEqual(transport.sent.map(bytes => bytes[2]), [request.bootloader])
  })

  it('asks for the peripheral through the central', async () => {
    const {transport} = keyboard({flags:helloFlag.peer | helloFlag.peerConnected})
    await link(transport).peer.bootloader()
    assert.deepEqual(transport.sent.map(bytes => bytes[2]), [request.peerBootloader])
  })

  it('tells to double-tap reset when the firmware does not know the request', async () => {
    const {transport} = keyboard()
    const connection = link(transport)
    await assert.rejects(connection.bootloader(), error => error.status === status.unknownType &&
      /cannot restart into its bootloader on request\. Double-tap the reset button/.test(error.message))
    await assert.rejects(connection.peer.bootloader(), /Double-tap the reset button/)
  })

  it('passes a failed restart of the connected half on unchanged', async () => {
    const {transport} = keyboard({answers:{[request.bootloader]:status.failed}})
    await assert.rejects(link(transport).bootloader(), error => error.status === status.failed && !/other half/.test(error.message))
  })

  it('reports a peripheral that is not connected', async () => {
    const {transport} = keyboard({flags:helloFlag.peer})
    await assert.rejects(link(transport).peer.bootloader(), /other half is not connected/)
  })

  it('passes other refusals on unchanged', async () => {
    const {transport} = keyboard({answers:{[request.bootloader]:7}})
    await assert.rejects(link(transport).bootloader(), error => error.status === 7 && /reported error 7/.test(error.message))
  })
})

describe('capacity', () => {
  it('is the largest design for the display, as PANIM_DESIGN_MAX', () => {
    assert.equal(capacity({w:68, h:160, widgets:9}), 10 + 36 + 1360)
  })

  it('rounds the image up to whole bytes', () => assert.equal(capacity({w:3, h:3, widgets:0}), 12))
})

describe('connectedHalves', () => {
  it('names only the connected half of firmware without relay', () =>
    assert.equal(connectedHalves({peer:false}, 'Left', 'Right'), 'Left half connected.'))
  it('says that the other half is reached through the central', () =>
    assert.equal(connectedHalves({peer:true, peerConnected:true}, 'Left', 'Right'), 'Left half connected. Right half reached through it.'))
  it('says that the other half is not reachable now', () =>
    assert.match(connectedHalves({peer:true, peerConnected:false}, 'Right', 'Left'), /^Right half connected\. Left half not reachable now/))
})

describe('relay (firmware)', () => {
  const bytes = n => Uint8Array.from({length:n}, (_, i) => (i * 37 + 11) & 0xff)
  /** The messages of a transfer of `blob`, made by the firmware sender. */
  function messages(blob, flags = 0) {
    new Uint8Array(firmware.memory.buffer, firmware.input(), blob.length).set(blob)
    return Array.from({length:firmware.relay_count(blob.length)}, (_, i) => {
      firmware.relay_message(blob.length, flags, i)
      return [...new Uint32Array(firmware.memory.buffer, firmware.relay_out(), 3)]
    })
  }
  /** Feeds messages to the firmware receiver; returns how many completed a transfer. */
  const feed = list => list.filter(([index, p1, p2]) => firmware.relay_feed(index, p1, p2)).length
  const received = () => [...new Uint8Array(firmware.memory.buffer, firmware.relay_blob(), firmware.relay_len())]
  const reset = (capacity = 4096) => firmware.relay_reset(capacity)

  it('counts a header and one message per 8 bytes', () =>
    assert.deepEqual([0, 1, 8, 9, 1406].map(n => firmware.relay_count(n)), [1, 2, 2, 3, 177]))

  it('packs the header as version, flags, length and CRC, little endian', () => {
    const blob = bytes(300)
    const crc = crc16(blob)
    const [index, p1, p2] = messages(blob, 1)[0]
    assert.deepEqual([index, p1, p2], [0, (1 | 1 << 8 | (300 & 0xff) << 16 | (300 >> 8) << 24) >>> 0, crc])
  })

  it('carries a blob whole', () => {
    reset()
    const blob = bytes(61)
    assert.deepEqual([feed(messages(blob, 1)), received(), firmware.relay_flags()], [1, [...blob], 1])
  })

  it('carries an empty blob in the header alone', () => {
    reset()
    assert.deepEqual([feed(messages(new Uint8Array())), received()], [1, []])
  })

  it('carries the largest blob the index allows', () => {
    reset()
    const blob = bytes(2040)
    assert.deepEqual([feed(messages(blob)), received().length], [1, 2040])
  })

  it('fills a lost message from the repeated transfer', () => {
    reset()
    const list = messages(bytes(40))
    assert.equal(feed(list.filter((_, i) => i !== 3)), 0)
    assert.equal(feed(list.filter((_, i) => i !== 1)), 1)
    assert.deepEqual(received(), [...bytes(40)])
  })

  it('completes a transfer once, however often it is repeated', () => {
    reset()
    const list = messages(bytes(20))
    assert.deepEqual([feed(list), feed(list), feed(list)], [1, 0, 0])
  })

  it('takes the same blob again when its flags change', () => {
    reset()
    feed(messages(bytes(20)))
    assert.deepEqual([feed(messages(bytes(20), 1)), firmware.relay_flags()], [1, 1])
  })

  it('starts over at a new header', () => {
    reset()
    const first = messages(bytes(40)), second = messages(bytes(24).map(b => b ^ 0xff))
    feed(first.slice(0, 3))
    assert.equal(feed(second), 1)
    assert.deepEqual(received(), [...bytes(24).map(b => b ^ 0xff)])
  })

  it('rejects a blob mixed from two transfers by its CRC, then takes a clean repeat', () => {
    reset()
    const good = messages(bytes(24)), other = messages(bytes(24).map(b => b + 1))
    assert.equal(feed([good[0], good[1], other[2], good[3]]), 0)
    assert.equal(feed(good), 1)
  })

  it('ignores data without a header', () => {
    reset()
    assert.equal(feed(messages(bytes(16)).slice(1)), 0)
  })

  it('ignores a message index past the blob', () => {
    reset()
    const list = messages(bytes(16))
    assert.equal(feed([list[0], [3, 0, 0], list[1]]), 0)
    assert.equal(feed([list[2]]), 1)
  })

  it('ignores a blob larger than its buffer', () => {
    reset(16)
    assert.equal(feed(messages(bytes(17))), 0)
  })

  it('ignores a header of another relay version', () => {
    reset()
    const list = messages(bytes(8))
    list[0][1] = (list[0][1] & ~0xff | 2) >>> 0
    assert.equal(feed(list), 0)
  })

  it('ignores unknown flags', () => {
    reset()
    assert.equal(feed(messages(bytes(8), 2)), 0)
  })

  it('ignores a header with its reserved bytes set', () => {
    reset()
    const list = messages(bytes(8))
    list[0][2] = (list[0][2] | 1 << 16) >>> 0
    assert.equal(feed(list), 0)
  })

  it('forgets the transfer under way at an invalid header', () => {
    reset()
    const list = messages(bytes(16))
    feed(list.slice(0, 2))
    feed([[0, 9, 0]])
    assert.equal(feed(list.slice(2)), 0)
  })
})

describe('relay pacing (firmware)', () => {
  // Fresh pacer: a slow put is followed by quick ones until it counts 0 strikes.
  const settle = () => firmware.relay_pace(0)

  it('keeps the normal gap while ZMK takes messages at once', () => {
    settle()
    assert.deepEqual([0, 4, 0].map(ms => firmware.relay_pace(ms)), [20, 20, 20])
  })

  it('leaves a longer gap after a put that waited for a full queue', () => {
    settle()
    assert.deepEqual([firmware.relay_pace(5), firmware.relay_pace(100)], [250, 250])
  })

  it('pauses after three slow puts in a row, then starts counting again', () => {
    settle()
    assert.deepEqual([5, 5, 5, 5].map(ms => firmware.relay_pace(ms)), [250, 250, 5000, 250])
  })

  it('forgets slow puts once one is quick again', () => {
    settle()
    assert.deepEqual([9, 9, 0, 9, 9].map(ms => firmware.relay_pace(ms)), [250, 250, 20, 250, 250])
  })
})

describe('token bucket (firmware)', () => {
  const take = times => times.map(ms => firmware.bucket_take(ms))

  it('allows the burst at once, then refuses', () => {
    firmware.bucket_reset(60000, 8)
    assert.deepEqual(take(Array(9).fill(1000)), [...Array(8).fill(1), 0])
  })

  it('gives one token back per refill time', () => {
    firmware.bucket_reset(60000, 2)
    take([0, 0])
    assert.deepEqual(take([59999, 60000, 60000, 120000]), [0, 1, 0, 1])
  })

  it('refills from the first token spent, not from the last', () => {
    firmware.bucket_reset(1000, 2)
    take([0, 900])
    assert.deepEqual(take([1000, 1000, 1900]), [1, 0, 0])
  })

  it('refills several tokens at once but never above the burst', () => {
    firmware.bucket_reset(1000, 3)
    take([0, 0, 0])
    assert.deepEqual(take([10000, 10000, 10000, 10000]), [1, 1, 1, 0])
  })

  it('answers once per interval with a burst of one, as GET does', () => {
    firmware.bucket_reset(250, 1)
    assert.deepEqual(take([0, 100, 249, 250, 251, 500]), [1, 0, 0, 1, 0, 1])
  })

  it('keeps counting across the wrap of the millisecond clock', () => {
    firmware.bucket_reset(1000, 1)
    assert.deepEqual(take([0xFFFFFF00, 0xFFFFFFF0, 0x2E8, 0x2E9]), [1, 0, 1, 0])
  })
})

describe('mismatch', () => {
  const hello = (over = {}) => ({version:WIRE_VERSION, w:68, h:160, effects:36, widgets:9, ...over})

  it('is empty when firmware and design agree', () => assert.equal(mismatch(hello(), view([]), 36, 9), ''))
  it('reports another wire version', () => assert.match(mismatch(hello({version:WIRE_VERSION + 1}), view([]), 36, 9), /different versions/))
  it('reports another number of effects', () => assert.match(mismatch(hello({effects:35}), view([]), 36, 9), /different versions/))
  it('reports another number of widgets', () => assert.match(mismatch(hello({widgets:8}), view([]), 36, 9), /different versions/))
  it('reports another display width', () => assert.match(mismatch(hello({w:32}), view([]), 36, 9), /32 × 160.*68 × 160/))
  it('reports another display height', () => assert.match(mismatch(hello({h:128}), view([]), 36, 9), /68 × 128/))
})

describe('pusher', () => {
  /** A send whose completion the test controls. */
  function slowSend() {
    const calls = []
    const send = blob => new Promise((resolve, reject) => calls.push({blob:[...blob], resolve, reject}))
    return {calls, send}
  }
  const settle = () => new Promise(resolve => setImmediate(resolve))

  it('sends the first blob at once', () => {
    const {calls, send} = slowSend()
    pusher(send).update(Uint8Array.of(1))
    assert.deepEqual(calls.map(c => c.blob), [[1]])
  })

  it('does not send a blob equal to the last one sent', async () => {
    const {calls, send} = slowSend()
    const push = pusher(send)
    push.update(Uint8Array.of(1))
    calls[0].resolve()
    await settle()
    push.update(Uint8Array.of(1))
    assert.equal(calls.length, 1)
  })

  it('sends a blob that differs from the last one sent', async () => {
    const {calls, send} = slowSend()
    const push = pusher(send)
    push.update(Uint8Array.of(1))
    calls[0].resolve()
    await settle()
    push.update(Uint8Array.of(1, 2))
    assert.deepEqual(calls.map(c => c.blob), [[1], [1, 2]])
  })

  it('keeps only the newest blob while a send is in flight', async () => {
    const {calls, send} = slowSend()
    const push = pusher(send)
    push.update(Uint8Array.of(1))
    push.update(Uint8Array.of(2))
    push.update(Uint8Array.of(3))
    calls[0].resolve()
    await settle()
    assert.deepEqual(calls.map(c => c.blob), [[1], [3]])
  })

  it('reports a failed send and sends the same blob again on the next update', async () => {
    const {calls, send} = slowSend()
    const errors = []
    const push = pusher(send, error => errors.push(error.message))
    push.update(Uint8Array.of(1))
    calls[0].reject(Error('unplugged'))
    await settle()
    push.update(Uint8Array.of(1))
    assert.deepEqual([errors, calls.length], [['unplugged'], 2])
  })

  it('sends an unchanged blob again after forget', async () => {
    const {calls, send} = slowSend()
    const push = pusher(send)
    push.update(Uint8Array.of(1))
    calls[0].resolve()
    await settle()
    push.forget()
    push.update(Uint8Array.of(1))
    assert.equal(calls.length, 2)
  })
})
