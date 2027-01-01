import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {bitsLength, emptyBits, flood, fromRGBA, getPixel, invert, line, pack, resize, setPixel,
  shift, unpack, validBits} from '../image.js'

// Pixels from rows of '#' (lit) and '.' (off), and back, for readable fixtures.
const pixels = rows => Uint8Array.from(rows.join(''), c => c === '#' ? 1 : 0)
const bits = rows => pack(pixels(rows), rows[0].length, rows.length)
const drawn = (p, w) => Array.from({length:p.length / w}, (_, y) =>
  Array.from(p.subarray(y * w, y * w + w), v => v ? '#' : '.').join(''))
const picture = (hex, w, h) => drawn(unpack(hex, w, h), w)

// RGBA data from rows: '#' black, '.' white, ' ' transparent, 'g' mid grey (128).
const rgba = rows => Uint8ClampedArray.from(Array.from(rows.join('')).flatMap(c => ({
  '#':[0, 0, 0, 255], '.':[255, 255, 255, 255], ' ':[0, 0, 0, 0], g:[128, 128, 128, 255]})[c]))
const convert = (rows, w, h, options) =>
  picture(fromRGBA(rgba(rows), rows[0].length, rows.length, w, h, options), w, h)

describe('bitsLength and emptyBits', () => {
  it('rounds the byte count up and uses two hex characters per byte', () => {
    assert.equal(bitsLength(3, 3), 4)
  })

  it('needs no padding byte when the pixel count is a multiple of 8', () => {
    assert.equal(bitsLength(68, 160), 2720)
  })

  it('fills an empty image with zeros of the expected length', () => {
    assert.equal(emptyBits(3, 3), '0000')
  })
})

describe('validBits', () => {
  it('accepts a correct image with zero padding', () => {
    assert.equal(validBits('ff80', 3, 3), true)
  })

  it('accepts an image without padding', () => {
    assert.equal(validBits('ff', 4, 2), true)
  })

  it('rejects a value that is not a string', () => {
    assert.equal(validBits(null, 3, 3), false)
  })

  it('rejects the wrong length', () => {
    assert.equal(validBits('ff', 3, 3), false)
  })

  it('rejects upper-case and non-hex characters', () => {
    assert.equal(validBits('FF80', 3, 3), false)
    assert.equal(validBits('fg80', 3, 3), false)
  })

  it('rejects set padding bits', () => {
    assert.equal(validBits('ff81', 3, 3), false)
  })
})

describe('pack and unpack', () => {
  it('packs row-major with the most significant bit first and zero padding', () => {
    assert.equal(bits(['#..', '...', '..#']), '8080')
  })

  it('unpacks to one 0/1 entry per pixel', () => {
    assert.deepEqual(Array.from(unpack('8080', 3, 3)), [1, 0, 0, 0, 0, 0, 0, 0, 1])
  })

  it('round-trips a picture', () => {
    const rows = ['#.#.#', '.#.#.', '##..#']

    assert.deepEqual(picture(bits(rows), 5, 3), rows)
  })
})

describe('getPixel and setPixel', () => {
  const hex = bits(['#..', '...', '..#'])

  it('reads lit and off pixels', () => {
    assert.equal(getPixel(hex, 3, 0, 0), 1)
    assert.equal(getPixel(hex, 3, 1, 0), 0)
    assert.equal(getPixel(hex, 3, 2, 2), 1)
  })

  it('reads 0 outside the image', () => {
    assert.deepEqual([[-1, 0], [3, 0], [0, -1], [0, 9]].map(([x, y]) => getPixel(hex, 3, x, y)), [0, 0, 0, 0])
  })

  it('lights a pixel in a new string', () => {
    assert.deepEqual(picture(setPixel(hex, 3, 1, 1, true), 3, 3), ['#..', '.#.', '..#'])
    assert.deepEqual(picture(hex, 3, 3), ['#..', '...', '..#'])
  })

  it('switches a pixel off', () => {
    assert.deepEqual(picture(setPixel(hex, 3, 2, 2, false), 3, 3), ['#..', '...', '...'])
  })

  it('returns the bits unchanged outside the image', () => {
    assert.deepEqual([[-1, 0], [3, 0], [0, -1], [0, 9]].map(([x, y]) => setPixel(hex, 3, x, y, true)),
      [hex, hex, hex, hex])
  })
})

describe('fromRGBA', () => {
  it('lights dark pixels and leaves light pixels off', () => {
    assert.deepEqual(convert(['#.', '.#'], 2, 2), ['#.', '.#'])
  })

  it('treats transparent pixels as background', () => {
    assert.deepEqual(convert(['# ', ' #'], 2, 2), ['#.', '.#'])
  })

  it('lights light pixels when inverted, still leaving transparency off', () => {
    assert.deepEqual(convert(['#.', ' .'], 2, 2, {invert:true}), ['.#', '.#'])
  })

  it('applies the threshold to luminance', () => {
    assert.deepEqual(convert(['g'], 1, 1), ['.'])
    assert.deepEqual(convert(['g'], 1, 1, {threshold:129}), ['#'])
  })

  it('fits a wide source inside the target, centred with the background off', () => {
    assert.deepEqual(convert(['##'], 4, 6), ['....', '....', '####', '####', '....', '....'])
  })

  it('fits a tall source inside a wide target', () => {
    assert.deepEqual(convert(['#', '#'], 3, 2), ['.#.', '.#.'])
  })

  it('averages the source pixels each target pixel covers when shrinking', () => {
    assert.deepEqual(convert(['##..', '#...', '....', '...#'], 2, 2), ['#.', '..'])
  })

  it('upscales by repeating source pixels', () => {
    assert.deepEqual(convert(['#.'], 4, 2), ['##..', '##..'])
  })

  it('keeps at least one pixel for a very thin source', () => {
    assert.deepEqual(convert(['#'.repeat(20)], 2, 2), ['##', '..'])
  })

  it('dithers a flat grey into a checker pattern', () => {
    assert.deepEqual(convert(['gggg', 'gggg', 'gggg', 'gggg'], 4, 4, {dither:true}),
      ['.#.#', '#.#.', '.#.#', '#.#.'])
  })

  it('does not dither when off', () => {
    assert.deepEqual(convert(['gggg', 'gggg'], 4, 2), ['....', '....'])
  })

  it('returns an empty image for an empty source', () => {
    assert.equal(fromRGBA(new Uint8ClampedArray(), 0, 0, 3, 3), '0000')
  })

  it('returns an empty string for an empty target', () => {
    assert.equal(fromRGBA(rgba(['#']), 1, 1, 0, 5), '')
  })
})

describe('resize', () => {
  it('doubles with nearest-neighbour sampling', () => {
    assert.deepEqual(picture(resize(bits(['#.', '.#']), 2, 2, 4, 4), 4, 4), ['##..', '##..', '..##', '..##'])
  })

  it('halves by sampling the top-left of each block', () => {
    assert.deepEqual(picture(resize(bits(['#.#.', '....', '#...', '....']), 4, 4, 2, 2), 2, 2), ['##', '#.'])
  })
})

describe('shift', () => {
  const rows = ['##.', '#..', '...']

  it('moves the picture right and down, dropping pixels that fall off', () => {
    assert.deepEqual(picture(shift(bits(rows), 3, 3, 2, 1), 3, 3), ['...', '..#', '..#'])
  })

  it('moves the picture left and up', () => {
    assert.deepEqual(picture(shift(bits(rows), 3, 3, -1, -1), 3, 3), ['...', '...', '...'])
    assert.deepEqual(picture(shift(bits(['...', '.##', '...']), 3, 3, -1, -1), 3, 3), ['##.', '...', '...'])
  })
})

describe('invert', () => {
  it('flips every pixel and keeps the padding bits zero', () => {
    const result = invert(bits(['#..', '...', '..#']), 3, 3)

    assert.deepEqual(picture(result, 3, 3), ['.##', '###', '##.'])
    assert.equal(validBits(result, 3, 3), true)
  })
})

describe('line', () => {
  it('draws a horizontal line including both ends', () => {
    assert.deepEqual(drawn(line(new Uint8Array(8), 4, 2, 0, 1, 3, 1, true), 4), ['....', '####'])
  })

  it('draws a shallow line right to left', () => {
    assert.deepEqual(drawn(line(new Uint8Array(15), 5, 3, 4, 2, 0, 0, 1), 5), ['##...', '..##.', '....#'])
  })

  it('draws a steep line bottom to top', () => {
    assert.deepEqual(drawn(line(new Uint8Array(9), 3, 3, 0, 2, 1, 0, 1), 3), ['.#.', '.#.', '#..'])
  })

  it('draws a single point', () => {
    assert.deepEqual(drawn(line(new Uint8Array(4), 2, 2, 1, 1, 1, 1, 1), 2), ['..', '.#'])
  })

  it('erases when off', () => {
    assert.deepEqual(drawn(line(pixels(['###']), 3, 1, 0, 0, 1, 0, false), 3), ['..#'])
  })

  it('skips points outside the image', () => {
    assert.deepEqual(drawn(line(new Uint8Array(4), 2, 2, -2, 0, 3, 0, 1), 2), ['##', '..'])
  })

  it('leaves the input unchanged', () => {
    const input = new Uint8Array(4)

    line(input, 2, 2, 0, 0, 1, 1, 1)

    assert.deepEqual(Array.from(input), [0, 0, 0, 0])
  })
})

describe('flood', () => {
  const rows = ['..#..', '..#..', '###..', '.....']

  it('fills the 4-connected region around the start', () => {
    assert.deepEqual(drawn(flood(pixels(rows), 5, 4, 0, 0, 1), 5), ['###..', '###..', '###..', '.....'])
  })

  it('does not leak through diagonal gaps', () => {
    assert.deepEqual(drawn(flood(pixels(['.#', '#.']), 2, 2, 0, 0, 1), 2), ['##', '#.'])
  })

  it('clears a lit region when off', () => {
    assert.deepEqual(drawn(flood(pixels(rows), 5, 4, 2, 0, false), 5), ['.....', '.....', '.....', '.....'])
  })

  it('changes nothing when the start already has the value', () => {
    assert.deepEqual(drawn(flood(pixels(rows), 5, 4, 2, 0, true), 5), rows)
  })

  it('changes nothing for a start outside the image', () => {
    assert.deepEqual(drawn(flood(pixels(rows), 5, 4, 9, 0, true), 5), rows)
  })

  it('leaves the input unchanged', () => {
    const input = pixels(rows)

    flood(input, 5, 4, 0, 0, 1)

    assert.deepEqual(drawn(input, 5), rows)
  })
})
