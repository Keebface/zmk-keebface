import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {unpack, validBits} from '../image.js'
import {presets} from '../model.js'

const load = name => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'))
const groups = load('groups.json')
const stills = load('stills.json')

// The 35 effect keys (web/wasm/effects.json is build output, so the list is fixed here).
const EFFECTS = ['chladni', 'cube', 'dragon', 'fountain', 'galton', 'gyroscope', 'helix', 'hilbert',
  'hourglass', 'kaleidoscope', 'koch', 'lissajous', 'matrix', 'metaballs', 'moire', 'moon',
  'pendulum', 'plasma', 'rain', 'ridgeline', 'rotozoom', 'rule30', 'saturn', 'shoal', 'sierpinski',
  'spring', 'starfield', 'sunflower', 'trefoil', 'truchet', 'tunnel', 'voronoi', 'vortex',
  'wavefronts', 'windtree']
const SIZES = Object.values(presets).map(([w, h]) => [`${w}x${h}`, w, h])

describe('groups.json', () => {
  it('lists every effect exactly once', () => {
    const listed = groups.flatMap(g => g.effects)
    assert.deepEqual([...listed].sort(), [...EFFECTS].sort())
  })

  it('has unique ids', () => {
    assert.equal(new Set(groups.map(g => g.id)).size, groups.length)
  })

  it('has 4 to 7 named, non-empty groups', () => {
    assert.ok(groups.length >= 4 && groups.length <= 7)
    for (const g of groups) assert.ok(g.name && g.effects.length, g.id)
  })
})

describe('stills.json', () => {
  it('has unique ids', () => {
    assert.equal(new Set(stills.map(s => s.id)).size, stills.length)
  })

  it('names every still', () => {
    for (const s of stills) assert.ok(typeof s.name === 'string' && s.name.length, s.id)
  })

  it('has exactly the nice!view and OLED sizes for every still', () => {
    for (const s of stills) assert.deepEqual(Object.keys(s.sizes).sort(), SIZES.map(([k]) => k).sort(), s.id)
  })

  for (const [key, w, h] of SIZES) {
    it(`has valid ${key} bits that are neither empty nor fully lit`, () => {
      for (const s of stills) {
        const bits = s.sizes[key]
        assert.ok(validBits(bits, w, h), `${s.id} ${key}`)
        const lit = unpack(bits, w, h).reduce((a, b) => a + b, 0)
        assert.ok(lit > 0 && lit < w * h, `${s.id} ${key}: ${lit} lit`)
      }
    })
  }
})
