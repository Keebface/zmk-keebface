// 1-bit images for the animation slot. Pure: no canvas, no DOM.
//
// Bit format (shared with the firmware): width * height bits, row-major from the top-left
// pixel, most significant bit of each byte first, no per-row padding, the last byte padded
// with zero bits. Serialised as lowercase hex, two characters per byte. 1 = lit (ink) pixel.
// "Pixels" below means an unpacked Uint8Array with one 0/1 entry per pixel, row-major.

const bytes = (w, h) => Math.ceil(w * h / 8)
const inside = (w, h, x, y) => x >= 0 && y >= 0 && x < w && y < h

/** Hex length of a w x h image: 2 characters per byte, ceil(w * h / 8) bytes. */
export const bitsLength = (w, h) => 2 * bytes(w, h)

/** A w x h image with every pixel off, as a hex string of bitsLength(w, h) zeros. */
export const emptyBits = (w, h) => '0'.repeat(bitsLength(w, h))

/**
 * True when `bits` is a valid w x h image: a string of exactly bitsLength(w, h) lowercase hex
 * characters whose padding bits (after the last pixel) are zero.
 */
export function validBits(bits, w, h) {
  if (typeof bits !== 'string' || bits.length !== bitsLength(w, h) || !/^[0-9a-f]*$/.test(bits)) return false
  const spare = bytes(w, h) * 8 - w * h
  return spare === 0 || (parseInt(bits.slice(-2), 16) & ((1 << spare) - 1)) === 0
}

/** Unpacks hex `bits` of a w x h image into pixels: a Uint8Array of w * h entries, 0 or 1. */
export function unpack(bits, w, h) {
  const pixels = new Uint8Array(w * h)
  for (let i = 0; i < pixels.length; i++)
    pixels[i] = parseInt(bits.substr((i >> 3) * 2, 2), 16) >> (7 - (i & 7)) & 1
  return pixels
}

/** Packs w x h pixels (any truthy entry is lit) into the hex bit format, padding bits zero. */
export function pack(pixels, w, h) {
  const out = new Uint8Array(bytes(w, h))
  for (let i = 0; i < w * h; i++) if (pixels[i]) out[i >> 3] |= 0x80 >> (i & 7)
  return Array.from(out, b => b.toString(16).padStart(2, '0')).join('')
}

/**
 * The pixel at (x, y) of an image `w` pixels wide: 1 when lit, 0 when off. Coordinates left or
 * right of the image, above it or below its last stored row read as 0.
 */
export function getPixel(bits, w, x, y) {
  if (x < 0 || x >= w || y < 0) return 0
  const i = y * w + x, byte = bits.substr((i >> 3) * 2, 2)
  return byte.length === 2 ? parseInt(byte, 16) >> (7 - (i & 7)) & 1 : 0
}

/**
 * Returns a copy of `bits` (image `w` pixels wide) with pixel (x, y) lit when `on` is truthy and
 * off otherwise. Coordinates outside the image return `bits` unchanged.
 */
export function setPixel(bits, w, x, y, on) {
  const i = y * w + x, at = (i >> 3) * 2
  if (x < 0 || x >= w || y < 0 || at >= bits.length) return bits
  const old = parseInt(bits.substr(at, 2), 16), mask = 0x80 >> (i & 7)
  const byte = on ? old | mask : old & ~mask
  return bits.slice(0, at) + byte.toString(16).padStart(2, '0') + bits.slice(at + 2)
}

/**
 * Converts RGBA pixel data (as from canvas getImageData) to a w x h image.
 *
 * @param {ArrayLike<number>} data srcW * srcH * 4 bytes, RGBA, row-major.
 * @param {number} srcW @param {number} srcH source size.
 * @param {number} w @param {number} h target size.
 * @param {{threshold?:number, invert?:boolean, dither?:boolean}} [options]
 *   threshold (0-255, default 128): a pixel is lit when its luminance is below the threshold
 *   (dark ink on a light background), or at or above it when `invert` is set;
 *   dither: Floyd-Steinberg error diffusion instead of a plain threshold.
 * @returns {string} hex bits.
 *
 * The source is scaled to fit inside w x h with its aspect ratio kept (each target pixel is the
 * average of the source pixels it covers), centred (odd leftover pixels go right and bottom),
 * and the uncovered area stays off. Luminance is 0.299 R + 0.587 G + 0.114 B. Transparency is
 * blended onto the background (white, or black when inverted), so transparent pixels stay off.
 */
export function fromRGBA(data, srcW, srcH, w, h, {threshold = 128, invert = false, dither = false} = {}) {
  const pixels = new Uint8Array(w * h)
  if (!srcW || !srcH || !w || !h) return pack(pixels, w, h)
  const scale = Math.min(w / srcW, h / srcH)
  const dw = Math.max(1, Math.round(srcW * scale)), dh = Math.max(1, Math.round(srcH * scale))
  const ox = Math.floor((w - dw) / 2), oy = Math.floor((h - dh) / 2)
  const background = invert ? 0 : 255
  const grey = new Float64Array(dw * dh)
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor(y * srcH / dh), y1 = Math.max(y0 + 1, Math.floor((y + 1) * srcH / dh))
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor(x * srcW / dw), x1 = Math.max(x0 + 1, Math.floor((x + 1) * srcW / dw))
      let sum = 0
      for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) {
        const p = (sy * srcW + sx) * 4, a = data[p + 3] / 255
        sum += a * (299 * data[p] + 587 * data[p + 1] + 114 * data[p + 2]) / 1000 + (1 - a) * background
      }
      grey[y * dw + x] = sum / ((y1 - y0) * (x1 - x0))
    }
  }
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const i = y * dw + x, bright = grey[i] >= threshold, error = grey[i] - (bright ? 255 : 0)
    pixels[(oy + y) * w + ox + x] = bright === invert ? 1 : 0
    if (!dither) continue
    if (x + 1 < dw) grey[i + 1] += error * 7 / 16
    if (y + 1 < dh) {
      if (x > 0) grey[i + dw - 1] += error * 3 / 16
      grey[i + dw] += error * 5 / 16
      if (x + 1 < dw) grey[i + dw + 1] += error / 16
    }
  }
  return pack(pixels, w, h)
}

/** Scales a w x h image to newW x newH with nearest-neighbour sampling; returns hex bits. */
export function resize(bits, w, h, newW, newH) {
  const src = unpack(bits, w, h), out = new Uint8Array(newW * newH)
  for (let y = 0; y < newH; y++) for (let x = 0; x < newW; x++)
    out[y * newW + x] = src[Math.floor(y * h / newH) * w + Math.floor(x * w / newW)]
  return pack(out, newW, newH)
}

/**
 * Moves the picture of a w x h image by dx pixels right and dy pixels down (negative: left,
 * up). Pixels moved off the image are dropped; uncovered pixels are off. Returns hex bits.
 */
export function shift(bits, w, h, dx, dy) {
  const src = unpack(bits, w, h), out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (inside(w, h, x + dx, y + dy)) out[(y + dy) * w + x + dx] = src[y * w + x]
  return pack(out, w, h)
}

/** Flips every pixel of a w x h image; the padding bits stay zero. Returns hex bits. */
export const invert = (bits, w, h) => pack(unpack(bits, w, h).map(p => 1 - p), w, h)

/**
 * Draws a Bresenham line from (x0, y0) to (x1, y1), both ends included, on w x h pixels,
 * setting each point to 1 when `on` is truthy and 0 otherwise. Points outside the image are
 * skipped. Returns a new Uint8Array; `pixels` is not changed.
 */
export function line(pixels, w, h, x0, y0, x1, y1, on) {
  const out = Uint8Array.from(pixels), value = on ? 1 : 0
  const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1
  const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1
  let x = x0, y = y0, error = dx + dy
  for (;;) {
    if (inside(w, h, x, y)) out[y * w + x] = value
    if (x === x1 && y === y1) return out
    const e2 = 2 * error
    if (e2 >= dy) { error += dy; x += sx }
    if (e2 <= dx) { error += dx; y += sy }
  }
}

/**
 * Fills the 4-connected region of equal pixels around (x, y) on w x h pixels with 1 when `on`
 * is truthy and 0 otherwise. A start outside the image, or on a pixel that already has that
 * value, changes nothing. Returns a new Uint8Array; `pixels` is not changed.
 */
export function flood(pixels, w, h, x, y, on) {
  const out = Uint8Array.from(pixels), value = on ? 1 : 0
  if (!inside(w, h, x, y) || out[y * w + x] === value) return out
  const from = out[y * w + x], stack = [[x, y]]
  while (stack.length) {
    const [px, py] = stack.pop()
    if (!inside(w, h, px, py) || out[py * w + px] !== from) continue
    out[py * w + px] = value
    stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1])
  }
  return out
}
