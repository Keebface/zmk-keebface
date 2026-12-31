import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {snap} from '../snap.js'

const display = {w:68, h:160}
const box = (x, y, w = 20, h = 10) => ({x, y, w, h})
const move = (b, others = [], options = {}) => snap(b, others, display, {mode:'move', ...options})
const resize = (mode, b, others = [], options = {}) => snap(b, others, display, {mode, ...options})
const position = ({x, y, w, h}) => ({x, y, w, h})

describe('snap while moving', () => {
  it('leaves a box far from every line unchanged without guides', () => {
    assert.deepEqual(move(box(10, 30)), {...box(10, 30), guides:[]})
  })

  it('snaps the left edge to the display edge within the default threshold', () => {
    const result = move(box(2, 30))

    assert.deepEqual(position(result), box(0, 30))
    assert.deepEqual(result.guides, [{axis:'x', at:0, from:0, to:160}])
  })

  it('does not snap one pixel beyond the threshold', () => {
    assert.deepEqual(move(box(3, 30)).guides, [])
  })

  it('honours a custom threshold', () => {
    assert.equal(move(box(5, 30), [], {threshold:5}).x, 0)
  })

  it('snaps the right edge to the right display edge', () => {
    assert.equal(move(box(47, 30)).x, 48)
  })

  it('snaps the box centre to the display centre', () => {
    const result = move(box(25, 30))

    assert.equal(result.x, 24)
    assert.deepEqual(result.guides, [{axis:'x', at:34, from:0, to:160}])
  })

  it('centres an odd-sized box on the floor of its half size', () => {
    assert.equal(move(box(25, 30, 21)).x, 24)
  })

  it('snaps the top edge to the top of the display with a horizontal guide', () => {
    const result = move(box(10, 1))

    assert.deepEqual(position(result), box(10, 0))
    assert.deepEqual(result.guides, [{axis:'y', at:0, from:0, to:68}])
  })

  it('snaps both axes independently', () => {
    const result = move(box(1, 149))

    assert.deepEqual(position(result), box(0, 150))
    assert.deepEqual(result.guides.map(g => g.axis), ['x', 'y'])
  })

  it('snaps the left edge to the right edge of another item, the guide spanning both', () => {
    const other = box(5, 100, 10, 20)

    const result = move(box(16, 40), [other])

    assert.equal(result.x, 15)
    assert.deepEqual(result.guides, [{axis:'x', at:15, from:40, to:120}])
  })

  it('snaps to another item centre line', () => {
    assert.equal(move(box(26, 60, 10, 10), [box(20, 10, 20, 20)]).x, 25)
  })

  it('prefers the nearest target over an earlier one', () => {
    const result = move(box(4, 30), [box(5, 80, 5, 5)], {threshold:4})

    assert.equal(result.x, 5)
  })

  it('breaks a distance tie in favour of the display before other items', () => {
    const result = move(box(1, 30), [box(2, 80, 2, 5)])

    assert.equal(result.x, 0)
    assert.equal(result.guides[0].to, 160)
  })

  it('breaks a distance tie in favour of the start line over the centre line', () => {
    const result = move(box(20, 30, 10, 10), [box(0, 80, 19, 5), box(0, 90, 26, 5)])

    assert.equal(result.x, 19)
  })

  it('keeps a box that is pushed outside inside the display', () => {
    assert.deepEqual(position(move(box(-15, 200))), box(0, 150))
  })

  it('pins a box larger than the display to the origin', () => {
    assert.equal(move(box(5, 30, 80, 10), [], {threshold:0}).x, 0)
  })
})

describe('snap while resizing', () => {
  it('snaps the right edge of a south-east resize and keeps the top-left corner', () => {
    const result = resize('se', box(10, 20, 23, 30))

    assert.deepEqual(position(result), box(10, 20, 24, 30))
    assert.deepEqual(result.guides, [{axis:'x', at:34, from:0, to:160}])
  })

  it('does not move the fixed edges toward targets', () => {
    assert.deepEqual(resize('se', box(1, 1, 30, 30)).guides, [])
  })

  it('snaps the bottom edge to the top of another item', () => {
    const result = resize('se', box(10, 20, 20, 29), [box(40, 50, 10, 10)])

    assert.equal(result.h, 30)
    assert.deepEqual(result.guides, [{axis:'y', at:50, from:10, to:50}])
  })

  it('snaps the left edge of a north-west resize and keeps the right edge', () => {
    const result = resize('nw', box(2, 30, 20, 20))

    assert.deepEqual(position(result), box(0, 30, 22, 20))
  })

  it('snaps the top edge of a north-east resize and keeps the bottom edge', () => {
    const result = resize('ne', box(10, 2, 20, 20))

    assert.deepEqual(position(result), box(10, 0, 20, 22))
  })

  it('snaps the left and bottom edges of a south-west resize', () => {
    const result = resize('sw', box(1, 100, 20, 59))

    assert.deepEqual(position(result), box(0, 100, 21, 60))
    assert.equal(result.guides.length, 2)
  })

  it('keeps the default minimum size of 8 when shrinking from the start edge', () => {
    assert.deepEqual(position(resize('nw', box(30, 30, 2, 2), [], {threshold:0})), box(24, 24, 8, 8))
  })

  it('keeps the minimum size when shrinking from the end edge', () => {
    assert.deepEqual(position(resize('se', box(30, 30, 2, 2), [], {threshold:0})), box(30, 30, 8, 8))
  })

  it('honours a custom minimum size', () => {
    assert.equal(resize('se', box(30, 30, 2, 2), [], {threshold:0, min:4}).w, 4)
  })

  it('skips a target that would make the box smaller than the minimum', () => {
    const result = resize('se', box(30, 30, 10, 20), [box(39, 80, 1, 5)])

    assert.equal(result.w, 10)
    assert.deepEqual(result.guides, [{axis:'x', at:40, from:30, to:85}])
  })

  it('skips a start-edge target that would make the box smaller than the minimum', () => {
    assert.equal(resize('nw', box(32, 30, 8, 20), [box(33, 80, 1, 5)], {threshold:1}).x, 32)
  })

  it('stops a growing end edge at the display edge', () => {
    assert.deepEqual(position(resize('se', box(60, 150, 20, 20), [], {threshold:0})), box(60, 150, 8, 10))
  })

  it('stops a growing start edge at the display edge', () => {
    assert.deepEqual(position(resize('nw', box(-5, -5, 20, 20), [], {threshold:0})), box(0, 0, 15, 15))
  })

  it('lets the minimum win over the display edge for an end edge', () => {
    assert.equal(resize('se', box(64, 30, 2, 10), [], {threshold:0}).w, 8)
  })

  it('stops a start edge at the display edge even below the minimum', () => {
    assert.deepEqual(position(resize('nw', box(0, 30, 4, 10), [], {threshold:0})), box(0, 30, 4, 10))
  })
})
