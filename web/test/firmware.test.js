import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {checkArtifact, expand, halfName, manifest, outputs, pinModule, prebuilt, prebuiltStudio, resetName, zephyrCommit} from '../../scripts/firmware.mjs'
import {exporter} from '../export.js'
import * as fx from './fixtures.js'

const group = (overrides = {}) =>
  ({keyboards:['corne'], controllers:['nice_nano_v2'], displays:['nice!view'], keymaps:['default'], ...overrides})
const variant = (overrides = {}) => expand([group(overrides)], fx.hardware())[0]
const configs = variants => prebuilt(fx.widgets(), fx.effects(), fx.hardware()).configs(variants)
const design = v => prebuilt(fx.widgets(), fx.effects(), fx.hardware()).design(v)
const commit = 'fedcba9876543210fedcba9876543210fedcba98'
const real = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))

describe('variant expansion', () => {
  it('names a variant after its keyboard, controller, display and keymap', () => {
    assert.deepEqual(variant({displays:['nice!view']}), {id:'corne-nice_nano_v2-nice_view-default',
      keyboard:'corne', controller:'nice_nano_v2', display:'nice!view', keymap:'default'})
  })

  it('lowercases the display name in the id', () => {
    assert.equal(variant({displays:['OLED']}).id, 'corne-nice_nano_v2-oled-default')
  })

  it('builds the product of a group, keyboard first and keymap last', () => {
    const variants = expand([group({keyboards:['corne', 'lily58'], displays:['nice!view', 'OLED'],
      keymaps:['default', 'miryoku']})], fx.hardware())

    assert.deepEqual(variants.map(v => v.id), [
      'corne-nice_nano_v2-nice_view-default', 'corne-nice_nano_v2-nice_view-miryoku',
      'corne-nice_nano_v2-oled-default', 'corne-nice_nano_v2-oled-miryoku',
      'lily58-nice_nano_v2-nice_view-default', 'lily58-nice_nano_v2-nice_view-miryoku',
      'lily58-nice_nano_v2-oled-default', 'lily58-nice_nano_v2-oled-miryoku'])
  })

  it('adds the variants of each group in order', () => {
    const variants = expand([group(), group({keyboards:['lily58'], controllers:['nice_nano']})], fx.hardware())

    assert.deepEqual(variants.map(v => v.id), ['corne-nice_nano_v2-nice_view-default', 'lily58-nice_nano-nice_view-default'])
  })

  it('returns no variants for no groups', () => {
    assert.deepEqual(expand([], fx.hardware()), [])
  })

  for (const [list, id] of [['keyboards', 'planck'], ['controllers', 'pro_micro'], ['displays', 'Custom'],
    ['keymaps', 'colemak']]) {
    it('rejects unknown ' + list, () => {
      assert.throws(() => expand([group({[list]:[id]})], fx.hardware()), new RegExp('Unknown ' + list + '.*' + id))
    })
  }

  for (const keymap of ['repo', 'own']) {
    it('rejects the ' + keymap + ' keymap, which needs files from the user', () => {
      assert.throws(() => expand([group({keymaps:[keymap]})], fx.hardware()), /Unknown keymaps/)
    })
  }

  it('rejects a display without a preset size', () => {
    const hardware = {...fx.hardware(), displays:{...fx.hardware().displays, Epaper:{shields:[]}}}

    assert.throws(() => expand([group({displays:['Epaper']})], hardware), /Unknown displays.*Epaper/)
  })

  for (const list of ['keyboards', 'controllers', 'displays', 'keymaps']) {
    it('rejects a group with missing or empty ' + list, () => {
      assert.throws(() => expand([group({[list]:[]})], fx.hardware()), new RegExp('without ' + list))
      assert.throws(() => expand([group({[list]:undefined})], fx.hardware()), new RegExp('without ' + list))
    })
  }

  it('rejects a variant listed twice', () => {
    assert.throws(() => expand([group(), group({keymaps:['default', 'miryoku']})], fx.hardware()),
      /listed twice: corne-nice_nano_v2-nice_view-default$/)
  })

  it('accepts the variant list of the repository', () => {
    const variants = expand(real('../../scripts/firmware-variants.json'), real('../hardware.json'))

    assert.ok(variants.length > 0)
  })
})

describe('variant design', () => {
  it('is the default design with live mode on the variant hardware', () => {
    const doc = design(variant({keyboards:['lily58'], controllers:['nice_nano'], keymaps:['miryoku']}))

    assert.deepEqual([doc.build.keyboard, doc.build.controller, doc.build.keymap, doc.build.live],
      ['lily58', 'nice_nano', 'miryoku', true])
  })

  it('sizes both displays to the preset', () => {
    const doc = design(variant({displays:['OLED']}))

    assert.deepEqual(doc.sides.map(s => [s.w, s.h]), [[32, 128], [32, 128]])
  })

  it('names the design after keyboard and display', () => {
    assert.equal(design(variant({displays:['OLED']})).name, 'Corne, OLED')
  })
})

describe('variant config folders', () => {
  it('hold exactly the files the export dialog writes for the variant design', () => {
    const v = variant({keymaps:['miryoku']})
    const exported = exporter(fx.widgets(), fx.hardware()).files(design(v))

    const out = configs([v])

    for (const [path, text] of Object.entries(exported)) assert.equal(out[v.id + '/' + path], text, path)
  })

  it('give every variant a folder with a west manifest and a conf file per half', () => {
    const variants = expand([group({keyboards:['corne', 'corne5', 'lily58'], displays:['nice!view', 'OLED'],
      keymaps:['default', 'miryoku']})], fx.hardware())

    const out = configs(variants)

    for (const {id, keyboard} of variants) {
      const shield = keyboard === 'corne5' ? 'corne' : keyboard
      for (const path of ['config/west.yml', 'config/' + shield + '_left.conf', 'config/' + shield + '_right.conf']) {
        assert.ok(out[id + '/' + path], id + '/' + path)
      }
    }
  })

  it('leave live mode on, as the keebface shield sets it, by writing no live-mode setting', () => {
    const v = variant()
    const out = configs([v])

    for (const path of ['config/corne.conf', 'config/corne_left.conf', 'config/corne_right.conf']) {
      assert.doesNotMatch(out[v.id + '/' + path], /PANIM_LIVE/, path)
    }
  })

  it('list a build per half with board, shields and snippet from build.yaml, tab-separated', () => {
    const v = variant({controllers:['nice_nano']})

    const lines = configs([v])[v.id + '/targets.tsv'].split('\n')

    assert.deepEqual(lines.slice(0, 2), [
      'corne-nice_nano-nice_view-default-left\tnice_nano@1.0.0//zmk\tcorne_left nice_view_adapter nice_view keebface\t',
      'corne-nice_nano-nice_view-default-right\tnice_nano@1.0.0//zmk\tcorne_right nice_view_adapter nice_view keebface\t'])
  })

  it('leave ZMK Studio out: no snippet, no ZMK Studio settings, and the variant design has it off', () => {
    const v = variant({keymaps:['miryoku']})

    const out = configs([v])

    assert.equal(design(v).build.studio, false)
    assert.equal(prebuiltStudio, false)
    assert.doesNotMatch(out[v.id + '/config/corne.conf'], /ZMK_STUDIO/)
    assert.doesNotMatch(out[v.id + '/build.yaml'], /snippet/)
  })

  it('list no display shields for the OLED, which the keyboard shield already has', () => {
    const v = variant({displays:['OLED']})

    const lines = configs([v])[v.id + '/targets.tsv'].trimEnd().split('\n')

    assert.equal(lines[0], 'corne-nice_nano_v2-oled-default-left\tnice_nano//zmk\tcorne_left keebface\t')
  })

  it('build settings_reset once per controller, with its first variant', () => {
    const variants = expand([group({keymaps:['default', 'miryoku'], controllers:['nice_nano_v2', 'nice_nano']})], fx.hardware())

    const out = configs(variants)

    const resets = variants.map(v => out[v.id + '/targets.tsv'].split('\n').filter(l => l.includes('settings_reset')))
    assert.deepEqual(resets, [['settings_reset-nice_nano_v2\tnice_nano//zmk\tsettings_reset\t'], [],
      ['settings_reset-nice_nano\tnice_nano@1.0.0//zmk\tsettings_reset\t'], []])
  })

  it('share one west workspace whose manifest has every project of every variant', () => {
    const projects = yml => yml.split('  projects:\n')[1].split('  self:\n')[0].split(/(?=    - name: )/)
    const variants = expand([group({keyboards:['corne', 'lily58'], keymaps:['default', 'miryoku']})], fx.hardware())

    const out = configs(variants)

    const workspace = projects(out['west.yml'])
    assert.ok(workspace.some(p => p.includes('miryoku_zmk')))
    for (const {id} of variants) {
      for (const project of projects(out[id + '/config/west.yml'])) assert.ok(workspace.includes(project), id + ': ' + project)
    }
  })

  it('give the workspace the Miryoku manifest even when only stock keymaps are listed', () => {
    const v = variant()

    assert.equal(configs([v])['west.yml'],
      exporter(fx.widgets(), fx.hardware()).files(design({...v, keymap:'miryoku'}))['config/west.yml'])
  })

  it('refuse an empty variant list', () => {
    assert.throws(() => configs([]), /No firmware variants/)
  })

  it('list the variant ids in matrix.json for the CI build matrix', () => {
    const variants = expand([group({keymaps:['default', 'miryoku']})], fx.hardware())

    assert.deepEqual(JSON.parse(configs(variants)['matrix.json']),
      {variant:['corne-nice_nano_v2-nice_view-default', 'corne-nice_nano_v2-nice_view-miryoku']})
  })
})

describe('build outputs', () => {
  it('are both halves of every variant, plus settings_reset with the first variant of each controller', () => {
    const variants = expand([group({keymaps:['default', 'miryoku'], controllers:['nice_nano_v2', 'nice_nano']})], fx.hardware())

    assert.deepEqual(outputs(variants), {
      'corne-nice_nano_v2-nice_view-default': ['corne-nice_nano_v2-nice_view-default-left.uf2',
        'corne-nice_nano_v2-nice_view-default-right.uf2', 'settings_reset-nice_nano_v2.uf2'],
      'corne-nice_nano_v2-nice_view-miryoku': ['corne-nice_nano_v2-nice_view-miryoku-left.uf2',
        'corne-nice_nano_v2-nice_view-miryoku-right.uf2'],
      'corne-nice_nano-nice_view-default': ['corne-nice_nano-nice_view-default-left.uf2',
        'corne-nice_nano-nice_view-default-right.uf2', 'settings_reset-nice_nano.uf2'],
      'corne-nice_nano-nice_view-miryoku': ['corne-nice_nano-nice_view-miryoku-left.uf2',
        'corne-nice_nano-nice_view-miryoku-right.uf2'],
    })
  })

  it('match the builds listed in targets.tsv', () => {
    const variants = expand([group({keymaps:['default', 'miryoku']})], fx.hardware())

    const out = configs(variants)

    for (const {id} of variants) {
      const names = out[id + '/targets.tsv'].trimEnd().split('\n').map(line => line.split('\t')[0] + '.uf2')
      assert.deepEqual(names, outputs(variants)[id])
    }
  })
})

describe('artifact check', () => {
  it('accepts exactly the expected files in any order', () => {
    assert.doesNotThrow(() => checkArtifact('a', ['b.uf2', 'a.uf2'], ['a.uf2', 'b.uf2']))
  })

  it('rejects an unexpected file', () => {
    assert.throws(() => checkArtifact('firmware-x', ['a.uf2', 'evil.html'], ['a.uf2']),
      /firmware-x holds unexpected entries: evil.html/)
  })

  it('rejects a folder', () => {
    assert.throws(() => checkArtifact('a', ['a.uf2', 'sub/'], ['a.uf2']), /unexpected entries: sub\//)
  })

  it('rejects a missing file', () => {
    assert.throws(() => checkArtifact('firmware-x', ['a.uf2'], ['a.uf2', 'b.uf2']), /firmware-x lacks b.uf2/)
  })

  it('accepts an empty folder when nothing is expected', () => {
    assert.doesNotThrow(() => checkArtifact('site', [], []))
  })
})

describe('Zephyr commit', () => {
  const zephyr = '1111111111111111111111111111111111111111'
  const revisions = (overrides = {}) => Object.entries({manifest:'N/A', zmk:fx.hardware().zmk, zephyr, lvgl:'abc', ...overrides})
    .map(([name, sha]) => name + ' ' + sha).join('\n') + '\n'

  it('is the commit every build recorded', () => {
    assert.equal(zephyrCommit([revisions(), revisions()], fx.hardware()), zephyr)
  })

  it('is refused when builds disagree', () => {
    assert.throws(() => zephyrCommit([revisions(), revisions({zephyr:'2'.repeat(40)})], fx.hardware()),
      /different Zephyr commits/)
  })

  it('is refused when a build used another ZMK commit', () => {
    assert.throws(() => zephyrCommit([revisions({zmk:'3'.repeat(40)})], fx.hardware()), /another ZMK commit/)
  })
})

describe('firmware manifest', () => {
  const zephyr = '1111111111111111111111111111111111111111'
  const commits = {module:commit, zephyr}
  const file = name => ({size:name.length, sha256:'ab'.repeat(32)})

  it('records the commits the files were built from', () => {
    const index = manifest([variant()], fx.hardware(), commits, file)

    assert.deepEqual([index.version, index.zmk, index.zephyr, index.module], [1, fx.hardware().zmk, zephyr, commit])
  })

  it('describes each variant with its design ids and the path, size and hash of each half', () => {
    const index = manifest([variant({displays:['OLED']})], fx.hardware(), commits, file)

    const left = 'corne-nice_nano_v2-oled-default-left.uf2', right = 'corne-nice_nano_v2-oled-default-right.uf2'
    assert.deepEqual(index.variants, [{id:'corne-nice_nano_v2-oled-default', keyboard:'corne',
      controller:'nice_nano_v2', display:'OLED', keymap:'default', studio:false, halves:{
        left:{path:left, size:left.length, sha256:'ab'.repeat(32)},
        right:{path:right, size:right.length, sha256:'ab'.repeat(32)}}}])
  })

  it('points at the file names CI builds', () => {
    const index = manifest([variant()], fx.hardware(), commits, file)

    assert.equal(index.variants[0].halves.right.path, halfName(variant().id, 1) + '.uf2')
    assert.equal(index.settingsReset.nice_nano_v2.path, resetName('nice_nano_v2') + '.uf2')
  })

  it('lists settings_reset once per controller, with size and hash', () => {
    const variants = expand([group({keymaps:['default', 'miryoku'], controllers:['nice_nano_v2', 'nice_nano']})], fx.hardware())

    const index = manifest(variants, fx.hardware(), commits, file)

    assert.deepEqual(index.settingsReset, {
      nice_nano_v2:{path:'settings_reset-nice_nano_v2.uf2', size:'settings_reset-nice_nano_v2.uf2'.length, sha256:'ab'.repeat(32)},
      nice_nano:{path:'settings_reset-nice_nano.uf2', size:'settings_reset-nice_nano.uf2'.length, sha256:'ab'.repeat(32)}})
  })

  it('is not written when a built file is missing', () => {
    const missing = path => { throw Error('ENOENT: ' + path) }

    assert.throws(() => manifest([variant()], fx.hardware(), commits, missing), /ENOENT/)
  })

  for (const [name, change] of [['Module', {module:'main'}], ['Zephyr', {zephyr:'v4.1.0+zmk-fixes'}]]) {
    it('rejects a ' + name + ' revision that is not a full commit hash', () => {
      assert.throws(() => manifest([variant()], fx.hardware(), {...commits, ...change}, file),
        new RegExp(name + ' revision is not a full commit hash'))
    })
  }

  it('rejects a ZMK revision that is not a full commit hash', () => {
    const hardware = {...fx.hardware(), zmk:'main'}

    assert.throws(() => manifest([variant()], hardware, commits, file), /ZMK revision .* main/)
  })
})

describe('module pin for the published Studio', () => {
  it('sets the module revision to the commit and keeps everything else', () => {
    const hardware = fx.hardware()

    const pinned = pinModule(hardware, commit)

    assert.deepEqual(pinned, {...fx.hardware(), module:{...fx.hardware().module, revision:commit}})
  })

  it('leaves the given hardware unchanged', () => {
    const hardware = fx.hardware()

    pinModule(hardware, commit)

    assert.equal(hardware.module.revision, 'main')
  })

  it('makes the exported west.yml pin the module to the commit', () => {
    const west = exporter(fx.widgets(), pinModule(fx.hardware(), commit)).files(fx.design())['config/west.yml']

    assert.match(west, new RegExp('- name: "zmk-peripheral-animations"\n      remote: "example"\n      revision: "' + commit + '"'))
  })

  for (const bad of ['main', 'fedcba9', 'x'.repeat(40)]) {
    it('rejects ' + bad + ', which is not a full commit hash', () => {
      assert.throws(() => pinModule(fx.hardware(), bad), /not a full commit hash/)
    })
  }
})
