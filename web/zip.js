// Minimal ZIP writer (stored, no compression) for small text files.
const table = Uint32Array.from({length:256}, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})

export function crc32(bytes) {
  let c = ~0
  for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8)
  return ~c >>> 0
}

function record(...fields) {
  const out = new Uint8Array(fields.reduce((n, [size]) => n + size, 0))
  const view = new DataView(out.buffer)
  let at = 0
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += size
  }
  return out
}

/** files: {path: text}. Returns the archive as a Uint8Array. */
export function zip(files, date = new Date()) {
  const encoder = new TextEncoder()
  const time = date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1
  const day = Math.max(0, date.getFullYear() - 1980) << 9 | (date.getMonth() + 1) << 5 | date.getDate()
  const local = [], central = []
  let offset = 0
  for (const [path, text] of Object.entries(files)) {
    const name = encoder.encode(path), data = encoder.encode(text)
    // version 20, UTF-8 names, stored, time, date, crc, sizes, name length, no extra field
    const common = [[2,20],[2,0x0800],[2,0],[2,time],[2,day],[4,crc32(data)],[4,data.length],[4,data.length],[2,name.length],[2,0]]
    local.push(record([4,0x04034b50], ...common), name, data)
    central.push(record([4,0x02014b50],[2,20], ...common,[2,0],[2,0],[2,0],[4,0],[4,offset]), name)
    offset += 30 + name.length + data.length
  }
  const size = central.reduce((n, part) => n + part.length, 0)
  const count = central.length / 2
  const end = record([4,0x06054b50],[2,0],[2,0],[2,count],[2,count],[4,size],[4,offset],[2,0])
  const out = new Uint8Array(offset + size + end.length)
  let at = 0
  for (const part of [...local, ...central, end]) {
    out.set(part, at)
    at += part.length
  }
  return out
}
