// 2D top view of one keyboard half, drawn around the display it carries.
//
// Data comes from web/layouts.json (built by scripts/build-layouts.py from
// ZMK physical layouts). Everything here is pure: no DOM access.
//
// API
//   halfModel(layouts, keyboardId, n, display) -> model | null
//     layouts     parsed web/layouts.json
//     keyboardId  id from hardware.json (e.g. 'corne')
//     n           0 = left half, 1 = right half
//     display     {w, h, name} in pixels; name 'nice!view' | 'OLED' | 'Custom'
//     Returns null when the keyboard has no layout. Otherwise, in millimetres
//     with the half's bounding box (keys, controller, display) at 0,0 plus
//     MARGIN on every side:
//       {width, height,
//        keys: [{index, x, y, w, h, rot, rx, ry}],  index = ZMK key position,
//              rot in degrees clockwise around (rx, ry)
//        controller: {x, y, w, h},
//        slot: {x, y, w, h},     where the display's active area goes
//        pitch,                  mm per display pixel
//        approximate,            true when controller/slot are hand-placed
//        codes: {[code]: index}} KeyboardEvent.code -> key on this half
//
//   halfSvg(model, n) -> SVG string, viewBox in mm. Case outline, keys
//     (<rect class="kb-key" data-key="index">) and controller; not the
//     display. Style with web/keyboard.css; add class "on" to a key to light it.
//
//   keyForCode(model, code) -> key index on this half, or -1.
//
// Typing map (QWERTY onto the physical grid). Rows are found from the ZMK key
// order (each row is a run of consecutive key positions on one half), the
// last run is the thumb cluster, and with four or more grid rows the first is
// the number row. The 5 innermost columns of the top alpha row are the
// letter columns; the key next to them on the outside is the outer column.
//   left  number row  1 2 3 4 5        outer: Escape, Backquote
//         top          Q W E R T        outer: Tab
//         home         A S D F G        outer: CapsLock, ControlLeft
//         bottom       Z X C V B        outer: ShiftLeft
//         thumbs, inner -> outer: Space, AltLeft, MetaLeft, ControlLeft
//   right number row  6 7 8 9 0        outer: Minus, Equal
//         top          Y U I O P        outer: BracketLeft, BracketRight, Backslash
//         home         H J K L ;        outer: Quote, ControlRight
//         bottom       N M , . /        outer: ShiftRight
//         thumbs, inner -> outer: Enter, Backspace, AltRight, MetaRight
// Without a number row, digits map to nothing and the number-row outer codes
// (Escape, Backquote / Minus, Equal) move to the top-row outer key.
// A code is only ever mapped once: the first key that claims it keeps it.

export const MARGIN = 4
const KEY_GAP = 0.6       // inset of a keycap inside its 19.05 mm unit
const CASE_PAD = 2.2      // case edge beyond the keys and controller
const CHAMFER = 2.5       // angled corners of the case outline
const MIN_STEP = 0.8     // outline slivers narrower than this (mm) are bridged

const LETTERS = [
  [['KeyT', 'KeyR', 'KeyE', 'KeyW', 'KeyQ'], ['KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP']],
  [['KeyG', 'KeyF', 'KeyD', 'KeyS', 'KeyA'], ['KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon']],
  [['KeyB', 'KeyV', 'KeyC', 'KeyX', 'KeyZ'], ['KeyN', 'KeyM', 'Comma', 'Period', 'Slash']],
]
const DIGITS = [
  ['Digit5', 'Digit4', 'Digit3', 'Digit2', 'Digit1'],
  ['Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'],
]
const NUMBER_OUTER = [['Escape', 'Backquote'], ['Minus', 'Equal']]
const OUTER = [
  [['Tab'], ['CapsLock', 'ControlLeft'], ['ShiftLeft']],
  [['BracketLeft', 'BracketRight', 'Backslash'], ['Quote', 'ControlRight'], ['ShiftRight']],
]
const THUMBS = [
  [['Space'], ['AltLeft'], ['MetaLeft'], ['ControlLeft']],
  [['Enter'], ['Backspace'], ['AltRight'], ['MetaRight']],
]

export function pitchFor(layouts, display) {
  const d = layouts.displays[display.name] || layouts.displays.Custom
  return d.pitch
}

const rotatePoint = ([x, y], deg, cx, cy) => {
  if (!deg) return [x, y]
  const a = deg * Math.PI / 180, dx = x - cx, dy = y - cy
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)]
}

// Corners of a key (optionally grown by pad on every side), rotated.
export function keyCorners(k, pad = 0) {
  const x0 = k.x - pad, y0 = k.y - pad, x1 = k.x + k.w + pad, y1 = k.y + k.h + pad
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(p => rotatePoint(p, k.rot, k.rx, k.ry))
}

const keyCentre = k => rotatePoint([k.x + k.w / 2, k.y + k.h / 2], k.rot, k.rx, k.ry)
const rectCorners = (r, pad = 0) => keyCorners({...r, rot: 0}, pad)

export function halfModel(layouts, keyboardId, n, display) {
  const half = layouts?.keyboards?.[keyboardId]?.halves?.[n]
  if (!half) return null
  const pitch = pitchFor(layouts, display)
  const sw = display.w * pitch, sh = display.h * pitch
  const slot = {x: half.display.cx - sw / 2, y: half.display.cy - sh / 2, w: sw, h: sh}
  const c = half.controller
  const pts = [
    ...half.keys.flatMap(k => keyCorners(k, CASE_PAD)),
    ...rectCorners(c, CASE_PAD),
    ...rectCorners(slot),
  ]
  const minX = Math.min(...pts.map(p => p[0])), minY = Math.min(...pts.map(p => p[1]))
  const maxX = Math.max(...pts.map(p => p[0])), maxY = Math.max(...pts.map(p => p[1]))
  const dx = MARGIN - minX, dy = MARGIN - minY
  const move = r => ({...r, x: round(r.x + dx), y: round(r.y + dy)})
  const keys = half.keys
    .map(k => ({...move(k), rx: round(k.rx + dx), ry: round(k.ry + dy)}))
    .sort((a, b) => a.index - b.index)
  const model = {
    width: round(maxX - minX + 2 * MARGIN),
    height: round(maxY - minY + 2 * MARGIN),
    keys,
    controller: move({x: c.x, y: c.y, w: c.w, h: c.h}),
    slot: {...move(slot), w: round(sw), h: round(sh)},
    pitch,
    approximate: Boolean(c.approximate || half.display.approximate),
  }
  model.codes = typingMap(keys, n)
  return model
}

const round = v => Math.round(v * 100) / 100

// Split keys (sorted by index) into runs of consecutive key positions.
function runs(keys) {
  const out = []
  keys.forEach((k, i) => {
    if (i === 0 || k.index !== keys[i - 1].index + 1) out.push([])
    out[out.length - 1].push(k)
  })
  return out
}

function typingMap(keys, n) {
  const codes = {}
  const claim = (list, key) => {
    if (!key) return
    for (const code of list) if (!(code in codes)) codes[code] = key.index
  }
  const all = runs(keys)
  if (all.length < 4) return codes
  const thumbs = all[all.length - 1]
  const grid = all.slice(0, -1)
  const numberRow = grid.length >= 4 ? grid[0] : null
  const alpha = grid.slice(-3)
  // inner -> outer ordering: towards the other half first
  const inward = (a, b) => n === 0 ? b - a : a - b
  const byInner = row => [...row].sort((a, b) => inward(keyCentre(a)[0], keyCentre(b)[0]))
  const top = byInner(alpha[0])
  if (top.length < 5) return codes
  const cols = top.slice(0, 5).map(k => keyCentre(k)[0])
  const unit = top[0].w
  const step = n === 0 ? -unit : unit
  const outerX = cols[4] + step
  const at = (row, x) => row.find(k => Math.abs(keyCentre(k)[0] - x) < unit / 2)
  const fill = (row, letters, outer) => {
    letters.forEach((code, i) => claim([code], at(row, cols[i])))
    claim(outer, at(row, outerX))
  }
  if (numberRow) fill(numberRow, DIGITS[n], NUMBER_OUTER[n])
  alpha.forEach((row, r) => fill(row, LETTERS[r][n], OUTER[n][r]))
  if (!numberRow) claim(NUMBER_OUTER[n], at(alpha[0], outerX))
  byInner(thumbs).forEach((k, i) => claim(THUMBS[n][i] || [], k))
  return codes
}

export function keyForCode(model, code) {
  return model?.codes?.[code] ?? -1
}

// Vertical extent [top, bottom] of a convex polygon at x, or null.
function span(poly, x) {
  let lo = Infinity, hi = -Infinity
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length]
    // vertical edges are never sampled: outline() probes just inside each interval
    if (x <= Math.min(a[0], b[0]) || x >= Math.max(a[0], b[0])) return
    const y = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])
    lo = Math.min(lo, y); hi = Math.max(hi, y)
  })
  return lo === Infinity ? null : [lo, hi]
}

// Outline of a set of convex polygons as one x-monotone polygon: for every x
// the case runs from the highest top to the lowest bottom of the parts there.
// It follows the column stagger and the thumb cluster like a real PCB edge.
export function outline(polys) {
  const xs = [...new Set(polys.flat().map(p => round(p[0])))].sort((a, b) => a - b)
  const top = [], bottom = []
  const at = x => {
    let lo = Infinity, hi = -Infinity
    for (const p of polys) {
      const s = span(p, x)
      if (s) { lo = Math.min(lo, s[0]); hi = Math.max(hi, s[1]) }
    }
    return lo === Infinity ? null : [lo, hi]
  }
  const eps = 1e-3
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i], b = xs[i + 1]
    if (b - a < MIN_STEP) continue
    const sa = at(a + eps), sb = at(b - eps)
    if (!sa || !sb) continue
    top.push([a, sa[0]], [b, sb[0]])
    bottom.push([a, sa[1]], [b, sb[1]])
  }
  return simplify([...top, ...bottom.reverse()])
}

// Drop repeated and collinear points.
function simplify(poly) {
  const out = []
  for (const p of poly) {
    const q = out[out.length - 1]
    if (q && Math.abs(q[0] - p[0]) < 1e-6 && Math.abs(q[1] - p[1]) < 1e-6) continue
    out.push(p)
  }
  let changed = true
  while (changed && out.length > 3) {
    changed = false
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length], b = out[i], c = out[(i + 1) % out.length]
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
      if (Math.abs(cross) < 1e-3) { out.splice(i, 1); changed = true; break }
    }
  }
  return out
}

// Cut every corner of a polygon at an angle: the Tron notch.
function chamfer(poly, size) {
  const out = []
  poly.forEach((v, i) => {
    const prev = poly[(i + poly.length - 1) % poly.length], next = poly[(i + 1) % poly.length]
    const towards = (to) => {
      const len = Math.hypot(to[0] - v[0], to[1] - v[1])
      const t = Math.min(size, len / 2) / len
      return [v[0] + (to[0] - v[0]) * t, v[1] + (to[1] - v[1]) * t]
    }
    out.push(towards(prev), towards(next))
  })
  return out
}

const f = v => String(round(v))
const pathOf = poly => 'M' + poly.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L') + ' Z'

export function halfSvg(model, n) {
  const c = model.controller
  const edge = chamfer(outline([
    ...model.keys.map(k => keyCorners(k, CASE_PAD)),
    rectCorners(c, CASE_PAD),
  ]), CHAMFER)
  const keys = model.keys.map(k => {
    const rot = k.rot ? ` transform="rotate(${f(k.rot)} ${f(k.rx)} ${f(k.ry)})"` : ''
    return `<rect class="kb-key" data-key="${Number(k.index)}" x="${f(k.x + KEY_GAP)}" y="${f(k.y + KEY_GAP)}"` +
      ` width="${f(k.w - 2 * KEY_GAP)}" height="${f(k.h - 2 * KEY_GAP)}" rx="1.6"${rot}/>`
  }).join('')
  const pins = []
  for (let i = 0; i < 12; i++) {
    const y = c.y + 3.2 + i * 2.54
    for (const x of [c.x + 1.6, c.x + c.w - 1.6]) pins.push(`<circle class="kb-pin" cx="${f(x)}" cy="${f(y)}" r="0.55"/>`)
  }
  const usb = `<rect class="kb-usb" x="${f(c.x + c.w / 2 - 4.5)}" y="${f(c.y - 1.2)}" width="9" height="3.2" rx="1"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" class="kb-half kb-half-${n === 0 ? 'left' : 'right'}"` +
    ` viewBox="0 0 ${f(model.width)} ${f(model.height)}" role="img" aria-label="${n === 0 ? 'Left' : 'Right'} keyboard half">` +
    `<path class="kb-case" d="${pathOf(edge)}"/>` +
    `<g class="kb-keys">${keys}</g>` +
    `<g class="kb-ctrl"><rect class="kb-ctrl-body" x="${f(c.x)}" y="${f(c.y)}" width="${f(c.w)}" height="${f(c.h)}" rx="1"/>` +
    `${usb}${pins.join('')}</g>` +
    `</svg>`
}
