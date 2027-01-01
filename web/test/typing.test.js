import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {counts, modifierBits, typingMeter} from '../typing.js'

const pressEvery = (meter, count, gap, start = 0) => {
  for (let i = 0; i < count; i++) meter.press(start + i * gap)
}

describe('typingMeter', () => {
  it('reads 0 wpm and idle before any press', () => {
    const meter = typingMeter()

    assert.equal(meter.wpm(1000), 0)
    assert.equal(meter.idle(1000), true)
  })

  it('reports words per minute over the default five second window', () => {
    const meter = typingMeter()
    pressEvery(meter, 25, 200)

    assert.equal(meter.wpm(4999), 60)
  })

  it('ramps up during the first window instead of spiking', () => {
    const meter = typingMeter()
    meter.press(0)
    meter.press(100)

    assert.equal(meter.wpm(100), 5)
  })

  it('stops counting presses that left the window', () => {
    const meter = typingMeter()
    pressEvery(meter, 25, 200)

    assert.equal(meter.wpm(9700), 2)
  })

  it('decays to 0 and turns idle once a full window passes without presses', () => {
    const meter = typingMeter()
    pressEvery(meter, 10, 100)

    assert.equal(meter.wpm(5900), 0)
    assert.equal(meter.idle(5900), true)
  })

  it('is not idle while a press is inside the window', () => {
    const meter = typingMeter()
    meter.press(0)

    assert.equal(meter.idle(4999), false)
  })

  it('ignores presses later than the time asked about', () => {
    const meter = typingMeter()
    meter.press(500)

    assert.equal(meter.idle(400), true)
  })

  it('uses a custom window length', () => {
    const meter = typingMeter({window:1000})
    pressEvery(meter, 5, 100)

    assert.equal(meter.wpm(900), 60)
  })

  it('counts only the latest press after a pause longer than the window', () => {
    const meter = typingMeter({window:1000})
    meter.press(0)
    meter.press(5000)

    assert.equal(meter.wpm(5000), 12)
  })

  it('reads the injected clock when no time is passed', () => {
    let clock = 0
    const meter = typingMeter({window:1000, now:() => clock})
    meter.press()
    clock = 500

    assert.equal(meter.wpm(), 12)
    assert.equal(meter.idle(), false)
  })
})

describe('counts', () => {
  const key = (k, extra = {}) => ({key:k, repeat:false, ctrlKey:false, metaKey:false, altKey:false, ...extra})

  for (const k of ['a', 'Z', '7', ' ', ';', 'é', '😀', 'Backspace', 'Enter'])
    it(`counts ${JSON.stringify(k)}`, () => {
      assert.equal(counts(key(k)), true)
    })

  for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'Tab', 'ArrowLeft', 'F5', 'Dead', 'Escape'])
    it(`does not count ${k}`, () => {
      assert.equal(counts(key(k)), false)
    })

  it('does not count auto-repeat', () => {
    assert.equal(counts(key('a', {repeat:true})), false)
  })

  it('does not count a Ctrl shortcut', () => {
    assert.equal(counts(key('c', {ctrlKey:true})), false)
  })

  it('does not count a Meta shortcut', () => {
    assert.equal(counts(key('v', {metaKey:true})), false)
  })

  it('does not count an Alt shortcut', () => {
    assert.equal(counts(key('f', {altKey:true})), false)
  })

  it('counts an AltGr character, reported as Ctrl and Alt together', () => {
    assert.equal(counts(key('@', {ctrlKey:true, altKey:true})), true)
  })

  it('counts a character from an event without modifier fields', () => {
    assert.equal(counts({key:'a'}), true)
  })
})

describe('modifierBits', () => {
  it('is 0 without modifiers', () => {
    assert.equal(modifierBits({}), 0)
  })

  it('maps Ctrl to 1, Shift to 2, Alt to 4 and Meta to 8', () => {
    assert.deepEqual(
      [{ctrlKey:true}, {shiftKey:true}, {altKey:true}, {metaKey:true}].map(modifierBits), [1, 2, 4, 8])
  })

  it('combines held modifiers', () => {
    assert.equal(modifierBits({ctrlKey:true, shiftKey:true, altKey:true, metaKey:true}), 15)
  })
})
