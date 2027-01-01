import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {crc32, zip} from '../zip.js'

const fixedDate = new Date(2026, 4, 17, 13, 45, 30)
const files = () => ({
  'README.md': '# Hello\n',
  '.github/workflows/build.yml': 'name: Build\n',
  'config/nested/greeting.conf': 'CONFIG_GRÜSSE=y # naïve ☃ ✓\n',
})

async function withArchive(bytes, use) {
  const dir = await mkdtemp(join(tmpdir(), 'zmk-display-designer-zip-'))
  try {
    const archive = join(dir, 'out.zip')
    await writeFile(archive, bytes)
    return await use(dir, archive)
  } finally {
    await rm(dir, {recursive:true, force:true})
  }
}

describe('crc32', () => {
  it('matches the standard check value for "123456789"', () => {
    assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926)
  })

  it('is 0 for no bytes', () => {
    assert.equal(crc32(new Uint8Array()), 0)
  })
})

describe('zip', () => {
  it('passes the integrity test of the system unzip', async () => {
    await withArchive(zip(files(), fixedDate), (dir, archive) => {
      const out = execFileSync('unzip', ['-t', archive], {encoding:'utf8'})

      assert.match(out, /No errors detected/)
    })
  })

  it('extracts every file, including nested paths and non-ASCII text, with its content', async () => {
    await withArchive(zip(files(), fixedDate), async (dir, archive) => {
      const target = join(dir, 'x')
      execFileSync('unzip', ['-q', archive, '-d', target])

      for (const [path, text] of Object.entries(files())) {
        assert.equal(await readFile(join(target, path), 'utf8'), text)
      }
    })
  })

  it('stores non-ASCII paths as UTF-8 and flags them as such', () => {
    const path = 'config/naïve ✓.conf'
    const bytes = zip({[path]:''}, fixedDate)
    const view = new DataView(bytes.buffer)
    const length = view.getUint16(26, true)

    // macOS ships unzip without Unicode support, so check the bytes instead of extracting.
    assert.equal(view.getUint16(6, true) & 0x0800, 0x0800)
    assert.equal(new TextDecoder().decode(bytes.subarray(30, 30 + length)), path)
  })

  it('stores the given date and time', async () => {
    await withArchive(zip({'a.txt':'a'}, fixedDate), (dir, archive) => {
      const out = execFileSync('unzip', ['-Z', '-T', archive], {encoding:'utf8'})

      assert.match(out, /20260517\.134530 a\.txt/)
    })
  })

  it('writes an empty but valid archive for no files', () => {
    const bytes = zip({}, fixedDate)

    assert.deepEqual([...bytes], [0x50,0x4b,5,6, ...Array(18).fill(0)])
  })

  it('clamps dates before 1980 to the DOS epoch year', () => {
    const early = zip({'a':'a'}, new Date(1970, 0, 1, 0, 0, 0))
    const epoch = zip({'a':'a'}, new Date(1980, 0, 1, 0, 0, 0))

    assert.deepEqual(early, epoch)
  })

  it('produces identical bytes for identical input and date', () => {
    assert.deepEqual(zip(files(), fixedDate), zip(files(), fixedDate))
  })

  it('uses the current date when none is given', () => {
    const bytes = zip({'a':'a'})
    const day = new DataView(bytes.buffer).getUint16(12, true)

    assert.ok((day >> 9) + 1980 >= 2026)
  })
})
