// Live link to a keyboard running the module's live mode: the design travels as a small binary
// blob in checksummed frames over USB serial. The firmware side is src/design.c and src/wire.c.

export const WIRE_VERSION = 2
export const DESIGN_VERSION = 3
/** The oldest blob version with the same layout; a keyboard may still hold one in flash. */
export const OLDEST_DESIGN_VERSION = 2
export const NO_EFFECT = 0xff
export const REPLY = 0x80
export const GAP_MS = 1000
export const request = {hello:1, set:2, save:3, reset:4, get:5, bootloader:6,
  peerSet:7, peerSave:8, peerReset:9, peerGet:10, peerBootloader:11}
/** Bits of the last hello byte; firmware from before these requests sends no such byte. */
export const helloFlag = {bootloader:1, peer:2, peerConnected:4}
/** Reply status bytes, as enum panim_wire_status in the firmware. */
export const status = {ok:0, badDesign:1, unknownType:2, failed:3}
/** ZMK's USB vendor and product id, to offer only keyboards in the browser's port list. */
export const usbFilter = {usbVendorId:0x1d50, usbProductId:0x615e}

const statusText = ['', 'The keyboard rejected the design', 'The keyboard does not know this request',
  // The firmware also refuses a store when its flash write budget (src/limit.h) is spent.
  'The keyboard could not store the design. After many saves in a row it takes one a minute: try again later']
const designErrors = ['', 'unknown design version', 'design cut short', 'unknown options', 'unknown animation',
  'animation outside the display', 'frame time out of range', 'widget unknown or outside the display',
  'wrong length', 'image padding not empty']

/** CRC-16/CCITT-FALSE, as panim_crc16() in the firmware. */
export function crc16(bytes, crc = 0xffff) {
  for (const byte of bytes) {
    crc ^= byte << 8
    for (let bit = 0; bit < 8; bit++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff
  }
  return crc
}

/**
 * Encodes one display of a design (a validated side from model.js) as a blob.
 * `widgets` is wasm/widgets.json; `effectIds` maps effect keys (and 'image') to firmware ids.
 */
export function encodeDesign(side, widgets, effectIds) {
  if (side.w > 255 || side.h > 255) throw Error('Live mode supports displays up to 255 pixels')
  const animation = side.items.find(item => !widgets[item.key])
  const placed = side.items.filter(item => widgets[item.key])
  const image = animation?.bits ? Uint8Array.from(animation.bits.match(/../g) ?? [], pair => parseInt(pair, 16)) : []
  const blob = new Uint8Array(10 + 4 * placed.length + image.length)
  blob[0] = DESIGN_VERSION
  blob[1] = side.invert ? 4 : 0
  blob[2] = NO_EFFECT
  if (animation) {
    const id = effectIds[animation.key]
    if (!Number.isInteger(id)) throw Error('The keyboard firmware has no animation "' + animation.key + '"')
    blob.set([blob[1] | (animation.invert ? 1 : 0) | (animation.flip ? 2 : 0), id, animation.x, animation.y,
      animation.w, animation.h, animation.ms & 0xff, animation.ms >> 8], 1)
  }
  blob[9] = placed.length
  placed.forEach((item, n) => {
    const widget = widgets[item.key]
    const style = widget.styles ? widget.styles.findIndex(s => s.id === item.style) : 0
    if (style < 0) throw Error('Unknown style "' + item.style + '" for ' + item.key)
    blob.set([widget.id, item.x, item.y, style], 10 + 4 * n)
  })
  blob.set(image, 10 + 4 * placed.length)
  return blob
}

/**
 * Decodes a blob read from the keyboard into {invert, items} of a side: the reverse of
 * encodeDesign().
 * The keyboard is outside this page, so pass the result through the model's validate().
 */
export function decodeDesign(blob, widgets, effectIds) {
  const fail = () => { throw Error('The keyboard sent a design that this editor does not understand') }
  if (blob.length < 10 || blob[0] < OLDEST_DESIGN_VERSION || blob[0] > DESIGN_VERSION) fail()
  const count = blob[9], items = []
  let end = 10 + 4 * count
  if (blob[2] !== NO_EFFECT) {
    const key = Object.keys(effectIds).find(k => effectIds[k] === blob[2]) ?? fail()
    const item = {key, x:blob[3], y:blob[4], w:blob[5], h:blob[6], ms:blob[7] | blob[8] << 8,
      flip:!!(blob[1] & 2), invert:!!(blob[1] & 1)}
    if (key === 'image') {
      const start = end
      end += Math.ceil(item.w * item.h / 8)
      item.bits = Array.from(blob.subarray(start, end), byte => byte.toString(16).padStart(2, '0')).join('')
    }
    items.push(item)
  }
  if (blob.length !== end) fail()
  for (let n = 0; n < count; n++) {
    const [id, x, y, index] = blob.subarray(10 + 4 * n)
    const [key, widget] = Object.entries(widgets).find(([, w]) => w.id === id) ?? fail()
    const style = widget.styles ? widget.styles[index] ?? fail() : index === 0 ? null : fail()
    const size = style ?? widget
    items.push(style ? {key, x, y, w:size.w, h:size.h, style:style.id} : {key, x, y, w:size.w, h:size.h})
  }
  return {invert:!!(blob[1] & 4), items}
}

/** Wraps a payload in a frame: 'PA', type, length, payload, CRC. */
export function frame(type, payload = []) {
  const out = new Uint8Array(payload.length + 7)
  out.set([0x50, 0x41, type, payload.length & 0xff, payload.length >> 8])
  out.set(payload, 5)
  const crc = crc16(out.subarray(2, 5 + payload.length))
  out.set([crc & 0xff, crc >> 8], 5 + payload.length)
  return out
}

/**
 * Returns feed(bytes), which calls onFrame(type, payload) for every intact frame in the stream.
 * Damaged frames are skipped; a frame interrupted for GAP_MS is abandoned.
 */
export function frameParser(onFrame, {capacity = 4096, now = Date.now} = {}) {
  let state = 0, type = 0, length = 0, payload = [], last = 0
  return bytes => {
    for (const byte of bytes) {
      const time = now()
      if (state && time - last > GAP_MS) state = 0
      last = time
      if (state === 0) state = byte === 0x50 ? 1 : 0
      else if (state === 1) state = byte === 0x41 ? 2 : byte === 0x50 ? 1 : 0
      else if (state === 2) { type = byte; state = 3 }
      else if (state === 3) { length = byte; state = 4 }
      else if (state === 4) {
        length |= byte << 8
        payload = []
        state = length > capacity ? 0 : length ? 5 : 6
      } else if (state === 5) {
        payload.push(byte)
        if (payload.length === length) state = 6
      } else {
        const crc = crc16([type, length & 0xff, length >> 8, ...payload])
        if (state === 6) state = byte === (crc & 0xff) ? 7 : 0
        else {
          state = 0
          if (byte === crc >> 8) onFrame(type, Uint8Array.from(payload))
        }
      }
    }
  }
}

/**
 * Talks to the keyboard over `transport`: {send(bytes) -> Promise, onData} where the transport
 * calls onData(bytes) for received bytes. Requests run one at a time; each rejects after
 * `timeout` ms without a reply. Replies carry no sequence number, so a late reply could pass for
 * the answer to a newer request of the same type: after a timeout the link is out of step and
 * rejects every further request without sending it. Close the transport and connect again.
 */
export function link(transport, {timeout = 2000, setTimer = setTimeout, clearTimer = clearTimeout} = {}) {
  let waiting = null, queue = Promise.resolve(), lost = false
  transport.onData = frameParser((type, payload) => {
    if (!waiting || type !== (waiting.type | REPLY)) return
    clearTimer(waiting.timer)
    const {resolve} = waiting
    waiting = null
    resolve(payload)
  })

  function ask(type, payload) {
    const result = queue.then(() => new Promise((resolve, reject) => {
      if (lost) return reject(Error('The keyboard stopped answering. Connect it again.'))
      const timer = setTimer(() => {
        waiting = null
        lost = true
        reject(Error('The keyboard did not answer'))
      }, timeout)
      waiting = {type, resolve, timer}
      Promise.resolve(transport.send(frame(type, payload))).catch(error => {
        clearTimer(timer)
        waiting = null
        reject(error)
      })
    }))
    queue = result.catch(() => {})
    return result
  }

  /** Rejects with an Error whose `status` is the status byte when the keyboard refuses. */
  async function checked(type, payload) {
    const reply = await ask(type, payload)
    if (reply[0] === status.ok) return reply
    const detail = reply[0] === status.badDesign && designErrors[reply[1]] ? ': ' + designErrors[reply[1]] : ''
    throw Object.assign(Error((statusText[reply[0]] || 'The keyboard reported error ' + reply[0]) + detail),
      {status:reply[0]})
  }

  /** Restarts a half into its UF2 bootloader; the keyboard acknowledges first, then drops off USB.
   *  Firmware built without CONFIG_ZMK_PANIM_LIVE_BOOTLOADER answers as if it did not know the request. */
  const bootloader = (type, failed) => checked(type).then(() => {}, error => {
    if (error.status === status.unknownType) {
      error.message = 'This keyboard firmware cannot restart into its bootloader on request. ' +
        'Double-tap the reset button instead.'
    } else if (failed && error.status === status.failed) error.message = failed
    throw error
  })

  return {
    /**
     * What the firmware is: {version, w, h, effects, widgets, bootloader, peer, peerConnected}. `peer`: this
     * is the central half of a split keyboard and reaches the peripheral's design through the methods of
     * `peer`; `peerConnected`: the peripheral half is connected now.
     */
    async hello() {
      const reply = await checked(request.hello)
      if (reply.length < 6) throw Error('The keyboard sent an incomplete answer')
      const flags = reply[6] ?? 0
      return {version:reply[1], w:reply[2], h:reply[3], effects:reply[4], widgets:reply[5],
        bootloader:!!(flags & helloFlag.bootloader), peer:!!(flags & helloFlag.peer),
        peerConnected:!!(flags & helloFlag.peerConnected)}
    },
    /** Shows a design blob on the keyboard without storing it. */
    set: blob => checked(request.set, blob).then(() => {}),
    /** Stores the shown design in the keyboard's flash. */
    save: () => checked(request.save).then(() => {}),
    /** Forgets the stored design and shows the one built into the firmware. */
    reset: () => checked(request.reset).then(() => {}),
    /** The blob of the design that the keyboard shows. */
    get: () => checked(request.get).then(reply => reply.subarray(1)),
    /** Restarts the connected half into its bootloader, to copy a firmware file onto it. */
    bootloader: () => bootloader(request.bootloader),
    /**
     * The peripheral half of a split keyboard, through the central half, which keeps the design and passes
     * it on over the split link. Only when hello() reports `peer`.
     */
    peer: {
      /** Sends a design blob to the peripheral without storing it. */
      set: blob => checked(request.peerSet, blob).then(() => {}),
      /** Stores the peripheral's design, on both halves. */
      save: () => checked(request.peerSave).then(() => {}),
      /** Forgets the peripheral's design: it shows the one built into its firmware. */
      reset: () => checked(request.peerReset).then(() => {}),
      /** The central's copy of the peripheral's design; empty when the peripheral shows its built-in one. */
      get: () => checked(request.peerGet).then(reply => reply.subarray(1)),
      /** Restarts the peripheral into its bootloader. Nothing confirms that it arrived. */
      bootloader: () => bootloader(request.peerBootloader, 'The other half is not connected.'),
    },
  }
}

/**
 * The largest blob the keyboard accepts, from its hello: PANIM_DESIGN_MAX for its display. The central keeps
 * the peripheral's design in a buffer of the same size.
 */
export const capacity = hello => 10 + 4 * hello.widgets + Math.ceil(hello.w * hello.h / 8)

/** Says which halves a keyboard that answered `hello` lets the editor change. */
export function connectedHalves(hello, centralName, peerName) {
  if (!hello.peer) return centralName + ' half connected.'
  return centralName + ' half connected. ' + (hello.peerConnected
    ? peerName + ' half reached through it.'
    : peerName + ' half not reachable now: it gets its design when it connects.')
}

/**
 * Explains why a keyboard that answered `hello` cannot show `side`, or returns '' when it can.
 * `effectCount` and `widgetCount` are what this editor knows.
 */
export function mismatch(hello, side, effectCount, widgetCount) {
  if (hello.version !== WIRE_VERSION || hello.effects !== effectCount || hello.widgets !== widgetCount) {
    return 'The keyboard firmware and this editor are different versions. Rebuild the firmware.'
  }
  if (hello.w !== side.w || hello.h !== side.h) {
    return 'The keyboard display is ' + hello.w + ' × ' + hello.h + ', but the central display in this design is ' +
      side.w + ' × ' + side.h + '.'
  }
  return ''
}

/**
 * Keeps the keyboard in step with the editor: update(blob) sends the blob unless it equals the
 * last one sent, and while a send is in flight only the newest blob is kept. onError(error) is
 * called when a send fails; the next update tries again.
 */
export function pusher(send, onError = () => {}) {
  let sent = null, wanted = null, busy = false
  const same = (a, b) => a && b && a.length === b.length && a.every((byte, i) => byte === b[i])
  async function run() {
    busy = true
    while (wanted) {
      const blob = wanted
      wanted = null
      try {
        await send(blob)
        sent = blob
      } catch (error) {
        sent = null
        onError(error)
      }
    }
    busy = false
  }
  return {
    update(blob) {
      if (same(blob, wanted) || (!wanted && same(blob, sent))) return
      wanted = blob
      if (!busy) run()
    },
    /** Forget what was sent, so the next update is sent even when unchanged. */
    forget() { sent = null },
  }
}

/** Adapts an open Web Serial port to the transport that link() expects. */
export function serialTransport(port, onClosed) {
  const writer = port.writable.getWriter()
  const transport = {send: bytes => writer.write(bytes), onData: () => {}}
  const reader = port.readable.getReader()
  const pump = async () => {
    try {
      for (;;) {
        const {value, done} = await reader.read()
        if (done) break
        transport.onData(value)
      }
    } catch { /* unplugged */ }
    onClosed()
  }
  pump()
  transport.close = async () => {
    await reader.cancel().catch(() => {})
    writer.releaseLock()
    await port.close().catch(() => {})
  }
  return transport
}
