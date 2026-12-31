import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {halfModel, halfSvg, keyForCode, keyCorners, outline, pitchFor, MARGIN} from '../keyboard.js'

const layouts = JSON.parse(readFileSync(new URL('../layouts.json', import.meta.url)))
const hardware = JSON.parse(readFileSync(new URL('../hardware.json', import.meta.url)))
const NICE_VIEW = {w: 68, h: 160, name: 'nice!view'}
const OLED = {w: 32, h: 128, name: 'OLED'}
const corne = (n, display = NICE_VIEW) => halfModel(layouts, 'corne', n, display)
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.05, `${msg}: ${a} vs ${b}`)

describe('layouts.json', () => {
  it('has the same number of keys on both halves of every keyboard', () => {
    for (const [id, kb] of Object.entries(layouts.keyboards)) {
      assert.equal(kb.halves[0].keys.length, kb.halves[1].keys.length, id)
    }
  })

  it('only describes keyboards from hardware.json, and accounts for every one', () => {
    const ids = hardware.keyboards.map(k => k.id).sort()
    assert.deepEqual([...Object.keys(layouts.keyboards), ...layouts.missing].sort(), ids)
  })

  it('marks hand-placed controllers and displays as approximate', () => {
    for (const kb of Object.values(layouts.keyboards)) {
      for (const half of kb.halves) {
        assert.equal(half.controller.approximate, true)
        assert.equal(half.display.approximate, true)
      }
    }
  })
})

describe('pitchFor', () => {
  it('uses the nice!view pitch', () => {
    assert.equal(pitchFor(layouts, NICE_VIEW), 0.195)
  })

  it('uses the 128x32 OLED pitch', () => {
    assert.equal(pitchFor(layouts, OLED), 0.175)
  })

  it('uses the custom pitch for custom displays', () => {
    assert.equal(pitchFor(layouts, {w: 100, h: 100, name: 'Custom'}), layouts.displays.Custom.pitch)
  })

  it('falls back to the custom pitch for unknown display names', () => {
    assert.equal(pitchFor(layouts, {w: 100, h: 100, name: 'e-ink 2.9'}), layouts.displays.Custom.pitch)
  })
})

describe('halfModel', () => {
  it('returns null for a keyboard without a layout', () => {
    assert.equal(halfModel(layouts, 'microdox', 0, NICE_VIEW), null)
  })

  it('returns null for an unknown keyboard', () => {
    assert.equal(halfModel(layouts, 'nope', 0, NICE_VIEW), null)
  })

  it('gives both Corne halves the same size', () => {
    near(corne(0).width, corne(1).width, 'width')
    near(corne(0).height, corne(1).height, 'height')
  })

  it('mirrors every left key onto a right key', () => {
    const left = corne(0), right = corne(1)
    for (const k of left.keys) {
      const mx = left.width - k.x - k.w
      const match = right.keys.find(r => Math.abs(r.x - mx) < 0.05 && Math.abs(r.y - k.y) < 0.05)
      assert.ok(match, `no mirror for key ${k.index}`)
      near(match.rot, -k.rot, `rotation of key ${k.index}`)
    }
  })

  it('mirrors the controller and the display slot', () => {
    const left = corne(0), right = corne(1)
    near(right.controller.x, left.width - left.controller.x - left.controller.w, 'controller')
    near(right.slot.x, left.width - left.slot.x - left.slot.w, 'slot')
    near(right.slot.y, left.slot.y, 'slot y')
  })

  it('keeps keys, controller and slot inside the bounding box with a margin', () => {
    for (const n of [0, 1]) {
      const m = corne(n)
      const pts = [...m.keys.flatMap(k => keyCorners(k)),
        [m.controller.x, m.controller.y], [m.controller.x + m.controller.w, m.controller.y + m.controller.h],
        [m.slot.x, m.slot.y], [m.slot.x + m.slot.w, m.slot.y + m.slot.h]]
      for (const [x, y] of pts) {
        assert.ok(x >= MARGIN - 0.01 && x <= m.width - MARGIN + 0.01, `x ${x}`)
        assert.ok(y >= MARGIN - 0.01 && y <= m.height - MARGIN + 0.01, `y ${y}`)
      }
    }
  })

  it('sizes the slot from the display pixels and pitch', () => {
    const m = corne(0)
    assert.equal(m.pitch, 0.195)
    near(m.slot.w, 68 * 0.195, 'width')
    near(m.slot.h, 160 * 0.195, 'height')
  })

  it('makes an OLED slot smaller than a nice!view slot, on the same centre', () => {
    const nv = corne(0), oled = corne(0, OLED)
    assert.equal(oled.pitch, 0.175)
    near(oled.slot.w, 32 * 0.175, 'width')
    const centre = m => [m.slot.x + m.slot.w / 2, m.slot.y + m.slot.h / 2]
    near(centre(oled)[0], centre(nv)[0], 'centre x')
    near(centre(oled)[1], centre(nv)[1], 'centre y')
  })

  it('puts the Corne display over its controller, at the inner side', () => {
    const left = corne(0), c = left.controller, s = left.slot
    assert.ok(s.x >= c.x && s.x + s.w <= c.x + c.w)
    assert.ok(c.x > Math.max(...left.keys.filter(k => !k.rot).map(k => k.x)))
  })

  it('keeps the ZMK key positions as indices', () => {
    assert.deepEqual(corne(0).keys.map(k => k.index),
      [0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 24, 25, 26, 27, 28, 29, 36, 37, 38])
  })

  it('reports hand-placed parts as approximate', () => {
    assert.equal(corne(0).approximate, true)
  })
})

describe('keyForCode', () => {
  it('maps the Corne alpha block (6 columns, no number row)', () => {
    const left = corne(0), right = corne(1)
    assert.equal(keyForCode(left, 'Tab'), 0)
    assert.equal(keyForCode(left, 'KeyQ'), 1)
    assert.equal(keyForCode(left, 'KeyT'), 5)
    assert.equal(keyForCode(left, 'KeyA'), 13)
    assert.equal(keyForCode(left, 'KeyB'), 29)
    assert.equal(keyForCode(left, 'ShiftLeft'), 24)
    assert.equal(keyForCode(right, 'KeyY'), 6)
    assert.equal(keyForCode(right, 'KeyP'), 10)
    assert.equal(keyForCode(right, 'BracketLeft'), 11)
    assert.equal(keyForCode(right, 'Semicolon'), 22)
    assert.equal(keyForCode(right, 'Slash'), 34)
  })

  it('maps thumbs inner to outer', () => {
    assert.equal(keyForCode(corne(0), 'Space'), 38)
    assert.equal(keyForCode(corne(0), 'MetaLeft'), 36)
    assert.equal(keyForCode(corne(1), 'Enter'), 39)
    assert.equal(keyForCode(corne(1), 'Backspace'), 40)
  })

  it('puts Escape on the top outer key when there is no number row', () => {
    assert.equal(keyForCode(corne(0), 'Escape'), 0)
    assert.equal(keyForCode(corne(1), 'Minus'), 11)
  })

  it('ignores codes of the other hand', () => {
    assert.equal(keyForCode(corne(0), 'KeyJ'), -1)
    assert.equal(keyForCode(corne(1), 'KeyF'), -1)
  })

  it('returns -1 for unmapped codes, digits without a number row, and no model', () => {
    assert.equal(keyForCode(corne(0), 'F5'), -1)
    assert.equal(keyForCode(corne(0), 'Digit1'), -1)
    assert.equal(keyForCode(null, 'KeyQ'), -1)
  })

  it('maps the Lily58 number row and skips its extra inner key', () => {
    const left = halfModel(layouts, 'lily58', 0, NICE_VIEW)
    assert.equal(keyForCode(left, 'Digit1'), 1)
    assert.equal(keyForCode(left, 'Escape'), 0)
    assert.equal(keyForCode(left, 'KeyQ'), 13)
    assert.equal(keyForCode(left, 'KeyZ'), 37)
    assert.ok(!Object.values(left.codes).includes(42), 'inner key 42 stays unmapped')
  })

  it('skips the extra pinky key on the Jorne', () => {
    const left = halfModel(layouts, 'jorne', 0, NICE_VIEW)
    assert.equal(keyForCode(left, 'Tab'), 1)
    assert.equal(keyForCode(left, 'KeyQ'), 2)
    assert.ok(!Object.values(left.codes).includes(0))
  })

  it('maps letters on every keyboard with a layout', () => {
    for (const id of Object.keys(layouts.keyboards)) {
      for (const [n, code] of [[0, 'KeyA'], [1, 'KeyL']]) {
        assert.notEqual(keyForCode(halfModel(layouts, id, n, NICE_VIEW), code), -1, `${id} ${code}`)
      }
    }
  })
})

describe('halfSvg', () => {
  const svg = halfSvg(corne(0), 0)

  it('draws one element per key with its data-key', () => {
    const keys = [...svg.matchAll(/data-key="(\d+)"/g)].map(m => +m[1])
    assert.deepEqual(keys, corne(0).keys.map(k => k.index))
  })

  it('uses a viewBox in millimetres', () => {
    const m = corne(0)
    assert.match(svg, new RegExp(`viewBox="0 0 ${m.width} ${m.height}"`))
  })

  it('draws the case and the controller but not the display', () => {
    assert.match(svg, /class="kb-case"/)
    assert.match(svg, /class="kb-ctrl-body"/)
    assert.doesNotMatch(svg, /slot|display|<image|<foreignObject/i)
  })

  it('has no event handlers or external references', () => {
    assert.doesNotMatch(svg, /\son\w+=|href|url\(/i)
  })

  it('rotates angled thumb keys', () => {
    assert.match(svg, /data-key="38"[^>]*transform="rotate\(24 /)
  })

  it('names the half in its class', () => {
    assert.match(svg, /kb-half-left/)
    assert.match(halfSvg(corne(1), 1), /kb-half-right/)
  })
})

describe('outline', () => {
  it('follows a step instead of filling it in', () => {
    const tall = [[0, 0], [10, 0], [10, 20], [0, 20]]
    const short = [[10, 0], [20, 0], [20, 10], [10, 10]]
    const poly = outline([tall, short])
    assert.ok(poly.some(([x, y]) => x === 20 && y === 10), 'corner of the short part')
    assert.ok(poly.some(([x, y]) => x === 10 && y === 20), 'inner corner of the step')
  })
})

describe('typing map edge cases', () => {
  const tiny = (rows, cols) => {
    const keys = []
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      keys.push({index: r * 100 + c, x: c * 19.05, y: r * 19.05, w: 19.05, h: 19.05, rot: 0, rx: 0, ry: 0})
    }
    const half = {keys, controller: {x: 0, y: -40, w: 18, h: 33.3}, display: {cx: 9, cy: -23}}
    return {...layouts, keyboards: {tiny: {halves: [half, half]}}}
  }

  it('maps nothing on a half with fewer than three grid rows', () => {
    assert.deepEqual(halfModel(tiny(3, 6), 'tiny', 0, NICE_VIEW).codes, {})
  })

  it('maps nothing when the top alpha row has fewer than five keys', () => {
    assert.deepEqual(halfModel(tiny(4, 4), 'tiny', 0, NICE_VIEW).codes, {})
  })

  it('reports a half without approximate parts as exact', () => {
    assert.equal(halfModel(tiny(4, 6), 'tiny', 0, NICE_VIEW).approximate, false)
  })

  it('leaves codes unmapped where the grid has no key', () => {
    const l = tiny(4, 6)
    const half = l.keyboards.tiny.halves[0]
    half.keys = half.keys.filter(k => k.index !== 100)
    assert.equal(keyForCode(halfModel(l, 'tiny', 0, NICE_VIEW), 'CapsLock'), -1)
  })

  it('maps a plain grid with thumbs', () => {
    const m = halfModel(tiny(4, 6), 'tiny', 0, NICE_VIEW)
    assert.equal(keyForCode(m, 'KeyT'), 5)
    assert.equal(keyForCode(m, 'Space'), 305)
  })
})

describe('outline gaps', () => {
  it('bridges parts that do not touch', () => {
    const a = [[0, 0], [10, 0], [10, 10], [0, 10]]
    const b = [[20, 0], [30, 0], [30, 10], [20, 10]]
    const poly = outline([a, b])
    assert.ok(poly.length >= 4)
    assert.ok(poly.every(([x]) => x <= 10 || x >= 20))
  })
})
