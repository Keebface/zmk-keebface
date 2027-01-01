import {describe, it, before} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

// The firmware's canvas helpers (src/canvas.c), built by scripts/build-web.py.
let firmware
before(async () => {
  let bytes
  try {
    bytes = await readFile(new URL('./canvas.wasm', import.meta.url))
  } catch {
    throw Error('web/test/canvas.wasm is missing: run python3 scripts/build-web.py first')
  }
  firmware = (await WebAssembly.instantiate(bytes)).instance.exports
  firmware._initialize()
})

const pixels = size => new Uint8Array(firmware.memory.buffer, firmware.buffer(), size)

/** The per-pixel mapping of put_pixel() in src/keebface.c: portrait (x, y) inside the rectangle at
 * (left, top) to an index in a landscape buffer whose rows are `rowsH` long. */
function fillPerPixel(buf, rowsH, left, top, w, h, color, flip = false) {
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      const [px, py] = flip ? [w - 1 - x, h - 1 - y] : [x, y]
      buf[(left + px) * rowsH + (rowsH - 1 - top - py)] = color
    }
  }
}

describe('keebface_fill_area', () => {
  // nice!view (68 x 160 portrait, rows 68 long) and 128x32 OLED (32 x 128, rows 32 long).
  const screens = [{w:68, h:160}, {w:32, h:128}]
  const areas = screen => [
    {left:0, top:0, w:screen.w, h:screen.h},
    {left:0, top:0, w:4, h:6},
    {left:screen.w - 4, top:screen.h - 6, w:4, h:6},
    {left:5, top:17, w:screen.w - 9, h:screen.h - 30},
  ]

  for (const screen of screens) {
    for (const area of areas(screen)) {
      for (const flip of [false, true]) {
        it(`matches a clear per pixel: ${screen.w}x${screen.h} screen, ${area.w}x${area.h} at ${area.left},${area.top}${flip ? ', flipped' : ''}`, () => {
          const size = screen.w * screen.h
          const expected = new Uint8Array(size).fill(0x55)
          fillPerPixel(expected, screen.w, area.left, area.top, area.w, area.h, 0xff, flip)
          const actual = pixels(size)
          actual.fill(0x55)

          firmware.keebface_fill_area(firmware.buffer(), screen.w, area.left, area.top, area.w, area.h, 0xff)

          assert.deepEqual(pixels(size), expected)
        })
      }
    }
  }
})

describe('keebface_hash', () => {
  const size = 68 * 160
  const hash = (len = size) => firmware.keebface_hash(firmware.buffer(), len) >>> 0

  it('is the same for the same picture', () => {
    pixels(size).fill(0xff)
    const first = hash()

    pixels(size).fill(0xff)

    assert.equal(hash(), first)
  })

  it('changes when any one pixel changes', () => {
    const buf = pixels(size)
    buf.fill(0xff)
    const unchanged = hash()
    const missed = []

    for (let i = 0; i < size; i++) {
      buf[i] = 0x00
      if (hash() === unchanged) missed.push(i)
      buf[i] = 0xff
    }

    assert.deepEqual(missed, [])
  })

  it('counts the bytes after the last whole word', () => {
    const buf = pixels(7)
    buf.fill(0)
    const before = hash(7)

    buf[6] = 0xff

    assert.notEqual(hash(7), before)
  })

  it('tells apart every pair of lit pixels along one row', () => {
    // Changes in two places, as when a widget redraws a digit, must not cancel out.
    const buf = pixels(size)
    buf.fill(0x00)
    const seen = new Set([hash()])
    let pictures = 1

    for (let a = 0; a < 68; a++) {
      for (let b = a + 1; b < 68; b++) {
        buf[a] = buf[b] = 0xff
        seen.add(hash())
        pictures++
        buf[a] = buf[b] = 0x00
      }
    }

    assert.equal(seen.size, pictures)
  })
})
