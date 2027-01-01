import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildImage, buildLocal, exporter, nativeSetup, forkOverrides, keebfaceShield, keymaps, markdownText, studioSnippet} from '../export.js'
import {editorModel} from '../model.js'
import * as fx from './fixtures.js'

const files = doc => exporter(fx.widgets(), fx.hardware()).files(doc)
const warnings = doc => exporter(fx.widgets(), fx.hardware()).warnings(doc)
const lines = text => text.trimEnd().split('\n')
const left = doc => lines(files(doc)['config/corne_left.conf'])
const right = doc => lines(files(doc)['config/corne_right.conf'])
const oled = items => ({w:32, h:128, items})
const custom = items => ({w:40, h:100, items})
const miryokuBuild = (miryoku = {}, overrides = {}) =>
  fx.build({keymap:'miryoku', miryoku:{...fx.noMiryoku(), ...miryoku}, ...overrides})
const forkBuild = (repo = 'someone/miryoku_zmk', revision = 'v1') => miryokuBuild({}, {fork:{repo, revision}})
const repoBuild = (remote = {}) => fx.build({keymap:'repo', remote:fx.remote(remote)})
const west = build => files(fx.design({build}))['config/west.yml']

describe('half .conf files', () => {
  it('describe the half and its display size on the first line', () => {
    assert.equal(left(fx.design())[0], '# left half, 68x160 px portrait')
  })

  it('select the effect with its bounds and frame time', () => {
    const doc = fx.design({left:[fx.animation({key:'saturn', x:2, y:3, w:40, h:50, ms:90})]})

    assert.deepEqual(left(doc).slice(1, 7), [
      'CONFIG_ZMK_KEEBFACE_EFFECT_SATURN=y', 'CONFIG_ZMK_KEEBFACE_WIDTH=40', 'CONFIG_ZMK_KEEBFACE_HEIGHT=50',
      'CONFIG_ZMK_KEEBFACE_LEFT=2', 'CONFIG_ZMK_KEEBFACE_TOP=3', 'CONFIG_ZMK_KEEBFACE_FRAME_MS=90'])
  })

  it('hide the effect when the half has no animation', () => {
    assert.ok(right(fx.design()).includes('CONFIG_ZMK_KEEBFACE_HIDE_EFFECT=y'))
  })

  it('omit INVERT and ROTATE_180 when neither is set', () => {
    const conf = left(fx.design({left:[fx.animation()]}))

    assert.equal(conf.some(l => /INVERT|ROTATE_180/.test(l)), false)
  })

  it('add INVERT_SCREEN only to the half whose whole display is inverted', () => {
    const doc = fx.design({left:[fx.animation()]})
    doc.sides[1].invert = true

    assert.equal(left(doc).some(l => l.includes('INVERT')), false)
    assert.ok(right(doc).includes('CONFIG_ZMK_KEEBFACE_INVERT_SCREEN=y'))
  })

  it('add INVERT_SCREEN next to INVERT when the display and its animation are both inverted', () => {
    const doc = fx.design({left:[fx.animation({invert:true})]})
    doc.sides[0].invert = true

    const conf = left(doc)

    assert.ok(conf.includes('CONFIG_ZMK_KEEBFACE_INVERT=y') && conf.includes('CONFIG_ZMK_KEEBFACE_INVERT_SCREEN=y'))
  })

  it('add INVERT when the animation is inverted', () => {
    const conf = left(fx.design({left:[fx.animation({invert:true})]}))

    assert.ok(conf.includes('CONFIG_ZMK_KEEBFACE_INVERT=y'))
    assert.equal(conf.some(l => l.includes('ROTATE_180')), false)
  })

  it('add ROTATE_180 when the animation is flipped', () => {
    const conf = left(fx.design({left:[fx.animation({flip:true})]}))

    assert.ok(conf.includes('CONFIG_ZMK_KEEBFACE_ROTATE_180=y'))
    assert.equal(conf.some(l => l.includes('INVERT')), false)
  })

  it('position widgets in widget-id order, whatever the item order', () => {
    const doc = fx.design({left:[fx.battery({x:1, y:2}), {key:'link', x:3, y:20, w:20, h:10}]})

    assert.deepEqual(left(doc).filter(l => /_[XY]=/.test(l)), [
      'CONFIG_ZMK_KEEBFACE_LINK_X=3', 'CONFIG_ZMK_KEEBFACE_LINK_Y=20',
      'CONFIG_ZMK_KEEBFACE_BATTERY_X=1', 'CONFIG_ZMK_KEEBFACE_BATTERY_Y=2'])
  })

  it('set nothing for a widget in its default style', () => {
    const doc = fx.design({left:[fx.battery(), fx.layer()]})

    assert.equal(left(doc).some(l => l.includes('_STYLE_')), false)
  })

  it('select a non-default widget style next to its position', () => {
    const doc = fx.design({left:[fx.battery({style:'icon', w:16, x:1, y:2}), fx.layer({style:'name', w:40, h:12, y:20})]})

    assert.deepEqual(left(doc).filter(l => /_[XY]=|_STYLE_/.test(l)), [
      'CONFIG_ZMK_KEEBFACE_BATTERY_X=1', 'CONFIG_ZMK_KEEBFACE_BATTERY_Y=2', 'CONFIG_ZMK_KEEBFACE_BATTERY_STYLE_ICON=y',
      'CONFIG_ZMK_KEEBFACE_LAYER_X=0', 'CONFIG_ZMK_KEEBFACE_LAYER_Y=20', 'CONFIG_ZMK_KEEBFACE_LAYER_STYLE_NAME=y'])
  })

  it('select an image with its bounds, frame time and data', () => {
    const doc = fx.design({left:[fx.image({x:2, y:3, ms:500})]})

    assert.deepEqual(left(doc).slice(1, 8), [
      'CONFIG_ZMK_KEEBFACE_EFFECT_IMAGE=y', 'CONFIG_ZMK_KEEBFACE_WIDTH=8', 'CONFIG_ZMK_KEEBFACE_HEIGHT=8',
      'CONFIG_ZMK_KEEBFACE_LEFT=2', 'CONFIG_ZMK_KEEBFACE_TOP=3', 'CONFIG_ZMK_KEEBFACE_FRAME_MS=500',
      'CONFIG_ZMK_KEEBFACE_IMAGE_DATA="ff818181818181ff"'])
  })

  it('add INVERT and ROTATE_180 before the data of an inverted, flipped image', () => {
    const doc = fx.design({left:[fx.image({invert:true, flip:true})]})

    assert.deepEqual(left(doc).slice(6, 10), ['CONFIG_ZMK_KEEBFACE_FRAME_MS=125', 'CONFIG_ZMK_KEEBFACE_INVERT=y',
      'CONFIG_ZMK_KEEBFACE_ROTATE_180=y', 'CONFIG_ZMK_KEEBFACE_IMAGE_DATA="ff818181818181ff"'])
  })

  it('give an effect no image data', () => {
    assert.equal(left(fx.design({left:[fx.animation()]})).some(l => l.includes('IMAGE')), false)
  })

  it('explain central-only widgets on the peripheral half', () => {
    const doc = fx.design({right:[{key:'wpm', x:0, y:0, w:28, h:24}]})

    assert.deepEqual(right(doc).slice(2, 5), [
      '# WPM needs data from the central half and shows dashes here.',
      'CONFIG_ZMK_KEEBFACE_WPM_X=0', 'CONFIG_ZMK_KEEBFACE_WPM_Y=0'])
  })

  it('do not explain central-only widgets on the central half', () => {
    const doc = fx.design({left:[{key:'wpm', x:0, y:0, w:28, h:24}]})

    assert.equal(left(doc).some(l => l.includes('needs data')), false)
  })

  it('do not explain widgets that work on both halves', () => {
    const doc = fx.design({right:[{key:'link', x:0, y:0, w:20, h:10}]})

    assert.equal(right(doc).some(l => l.includes('needs data')), false)
  })

  it('leave the nice!view setting to the keebface shield, for every display', () => {
    const docs = [fx.design(), fx.design({sides:[oled([]), oled([])]})]

    assert.equal(docs.some(doc => [...left(doc), ...right(doc)].some(l => l.includes('NICE_VIEW'))), false)
  })

  it('leave out display settings for a custom resolution', () => {
    const doc = fx.design({sides:[custom([]), custom([])]})

    assert.deepEqual(left(doc), ['# left half, 40x100 px portrait', 'CONFIG_ZMK_KEEBFACE_HIDE_EFFECT=y'])
  })

  it('leave the split role to ZMK when the left half is central', () => {
    const doc = fx.design()

    assert.equal([...left(doc), ...right(doc)].some(l => l.includes('SPLIT_ROLE')), false)
  })

  it('make the right half central when chosen', () => {
    const doc = fx.design({central:1})

    assert.equal(left(doc).at(-1), 'CONFIG_ZMK_SPLIT_ROLE_CENTRAL=n')
    assert.deepEqual(right(doc).slice(-2), ['CONFIG_ZMK_SPLIT_ROLE_CENTRAL=y', 'CONFIG_ZMK_KEYBOARD_NAME="Corne"'])
  })

  it('name a right central after the chosen keyboard', () => {
    const doc = fx.design({central:1, build:fx.build({keyboard:'lily58'})})

    assert.equal(lines(files(doc)['config/lily58_right.conf']).at(-1), 'CONFIG_ZMK_KEYBOARD_NAME="Lily58"')
  })

  it('explain central-only widgets on the left half when the right half is central', () => {
    const doc = fx.design({central:1, left:[{key:'wpm', x:0, y:0, w:28, h:24}]})

    assert.ok(left(doc).includes('# WPM needs data from the central half and shows dashes here.'))
  })
})

describe('config folder', () => {
  it('leaves an unused pasted keymap out of design.json', () => {
    const doc = fx.design({build:fx.build({keymap:'default', ownKeymap:'/ { secret }'})})

    assert.equal(JSON.parse(files(doc)['design.json']).build.ownKeymap, '')
  })

  it('contains the expected files for the stock keymap', () => {
    assert.deepEqual(Object.keys(files(fx.design())).sort(), [
      '.github/workflows/build.yml', '.gitignore', 'README.md', 'build-local.sh', 'build.yaml', 'config/corne.conf',
      'config/corne_left.conf', 'config/corne_right.conf', 'config/west.yml', 'design.json'])
  })

  it('lists the per-half files first and the project files last', () => {
    const doc = fx.design({build:miryokuBuild({}, {keyboard:'corne5', live:true})})

    assert.deepEqual(Object.keys(files(doc)), [
      'config/corne_left.conf', 'config/corne_right.conf', 'config/corne.conf', 'config/corne.keymap',
      'build.yaml', 'config/west.yml', '.github/workflows/build.yml',
      'README.md', 'design.json', 'build-local.sh', '.gitignore'])
  })

  it('reports the shield a keyboard builds with', () => {
    const {shield} = exporter(fx.widgets(), fx.hardware())

    assert.equal(shield(fx.build({keyboard:'corne5'})), 'corne')
    assert.equal(shield(fx.build({keyboard:'lily58'})), 'lily58')
  })

  it('names the .conf files after the keyboard', () => {
    const out = files(fx.design({build:fx.build({keyboard:'lily58'})}))

    assert.ok('config/lily58.conf' in out && 'config/lily58_left.conf' in out && 'config/lily58_right.conf' in out)
  })

  it('names the keebface shield on the first line of the shared .conf', () => {
    assert.equal(lines(files(fx.design())['config/corne.conf'])[0],
      '# Shared by both halves. The ' + keebfaceShield + ' shield in build.yaml turns Keebface itself on.')
  })

  it('leaves the display and module settings of the keebface shield out of the shared .conf', () => {
    const docs = [fx.design(), fx.design({build:miryokuBuild({}, {live:true, studio:true})})]

    assert.equal(docs.some(doc => /CONFIG_ZMK_(DISPLAY|KEEBFACE=|KEEBFACE_LAYOUT)|CONFIG_LV_|NICE_VIEW/
      .test(files(doc)['config/corne.conf'])), false)
  })

  it('holds only the keebface line in the shared .conf for the stock keymap with live mode and without ZMK Studio', () => {
    assert.deepEqual(lines(files(fx.design({build:fx.build({live:true})}))['config/corne.conf']),
      ['# Shared by both halves. The keebface shield in build.yaml turns Keebface itself on.'])
  })

  it('leaves pointing off in the shared .conf for the stock keymap', () => {
    assert.equal(files(fx.design())['config/corne.conf'].includes('CONFIG_ZMK_POINTING'), false)
  })

  it('turns pointing on in the shared .conf for Miryoku', () => {
    assert.deepEqual(lines(files(fx.design({build:miryokuBuild({}, {live:true})}))['config/corne.conf']).slice(1),
      ['CONFIG_ZMK_POINTING=y'])
  })

  it('turns live mode off in the shared .conf, with a comment, when live mode is off', () => {
    assert.deepEqual(lines(files(fx.design())['config/corne.conf']).slice(1),
      ['# Without live mode, and without its USB serial port.', 'CONFIG_ZMK_KEEBFACE_LIVE=n'])
  })

  it('writes pointing before the live-mode setting in the shared .conf for Miryoku without live mode', () => {
    assert.deepEqual(lines(files(fx.design({build:miryokuBuild()}))['config/corne.conf']).slice(1),
      ['CONFIG_ZMK_POINTING=y', '# Without live mode, and without its USB serial port.',
        'CONFIG_ZMK_KEEBFACE_LIVE=n'])
  })

  it('writes no .overlay file in any mode', () => {
    const docs = [fx.design(), fx.design({build:fx.build({live:true})}), fx.design({central:1, build:fx.build({live:true, studio:true})})]

    assert.equal(docs.some(doc => Object.keys(files(doc)).some(p => p.endsWith('.overlay'))), false)
  })

  it('contains a keymap for a repository keymap', () => {
    assert.ok('config/corne.keymap' in files(fx.design({build:repoBuild()})))
  })

  it('gives the workflow a read-only token', () => {
    assert.match(files(fx.design())['.github/workflows/build.yml'], /\npermissions:\n  contents: read\n\njobs:\n/)
  })

  it('builds the workflow on the pinned ZMK commit', () => {
    assert.match(files(fx.design())['.github/workflows/build.yml'],
      /uses: zmkfirmware\/zmk\/\.github\/workflows\/build-user-config\.yml@0123456789abcdef0123456789abcdef01234567\n/)
  })

  it('writes a design.json that validates back to the same design', () => {
    const model = editorModel(fx.widgets(), fx.effects(), fx.hardware())
    const doc = model.initial()

    assert.deepEqual(model.validate(JSON.parse(files(doc)['design.json'])), doc)
  })

  it('writes a design.json with an image, styles and keymap sources that validates back unchanged', () => {
    const model = editorModel(fx.widgets(), fx.effects(), fx.hardware())
    const doc = fx.design({left:[fx.image(), fx.battery({style:'icon', w:16, x:20})],
      build:fx.build({keymap:'repo', fork:{repo:'someone/miryoku_zmk', revision:'v1'}, remote:fx.remote()})})

    assert.deepEqual(model.validate(JSON.parse(files(doc)['design.json'])), doc)
  })
})

describe('build.yaml', () => {
  it('adds the nice!view shields and then keebface to both halves, on the board target of the controller', () => {
    assert.equal(files(fx.design())['build.yaml'], 'include:\n' +
      '  - board: nice_nano//zmk\n    shield: corne_left nice_view_adapter nice_view keebface\n' +
      '  - board: nice_nano//zmk\n    shield: corne_right nice_view_adapter nice_view keebface\n')
  })

  it('adds no display shield for an OLED, only keebface', () => {
    const doc = fx.design({sides:[oled([]), {w:68, h:160, items:[]}], build:fx.build({controller:'nice_nano'})})

    assert.equal(files(doc)['build.yaml'], 'include:\n' +
      '  - board: nice_nano@1.0.0//zmk\n    shield: corne_left keebface\n' +
      '  - board: nice_nano@1.0.0//zmk\n    shield: corne_right nice_view_adapter nice_view keebface\n')
  })

  it('adds no display shield for a custom resolution, only keebface', () => {
    const doc = fx.design({sides:[custom([]), custom([])]})

    assert.match(files(doc)['build.yaml'], /shield: corne_left keebface\n.*\n    shield: corne_right keebface\n$/)
  })
})

describe('west.yml', () => {
  it('pins ZMK and the module without Miryoku', () => {
    assert.equal(west(fx.build()), `manifest:
  remotes:
    - name: "zmkfirmware"
      url-base: https://github.com/zmkfirmware
    - name: "example"
      url-base: https://github.com/example
  projects:
    - name: "zmk"
      remote: "zmkfirmware"
      revision: "0123456789abcdef0123456789abcdef01234567"
      import: app/west.yml
    - name: "zmk-keebface"
      remote: "example"
      revision: "main"
  self:
    path: config
`)
  })

  it('pins the module at a commit when hardware.json gives one', () => {
    const hardware = {...fx.hardware(), module:{...fx.hardware().module, revision:'89abcdef0123456789abcdef0123456789abcdef'}}
    const text = exporter(fx.widgets(), hardware).files(fx.design())['config/west.yml']

    assert.match(text, /- name: "zmk-keebface"\n      remote: "example"\n      revision: "89abcdef0123456789abcdef0123456789abcdef"\n/)
  })

  it('adds the upstream Miryoku remote and pinned project with the Miryoku keymap', () => {
    const text = west(miryokuBuild())

    assert.match(text, /- name: "manna-harbour"\n      url-base: https:\/\/github.com\/manna-harbour\n  projects:/)
    assert.match(text, /- name: "miryoku_zmk"\n      remote: "manna-harbour"\n      revision: "abc123"\n  self:\n    path: config\n$/)
  })

  it('checks a Miryoku fork out at the Miryoku path from its own remote and revision', () => {
    const text = west(forkBuild('someone/miryoku_zmk', 'v1'))

    assert.match(text, /- name: "someone"\n      url-base: https:\/\/github.com\/someone\n  projects:/)
    assert.match(text, /- name: "miryoku_zmk"\n      remote: "someone"\n      revision: "v1"\n  self:/)
    assert.equal(text.includes('manna-harbour'), false)
  })

  it('points the Miryoku project at a fork with another repository name', () => {
    const text = west(forkBuild('someone/my-miryoku', 'main'))

    assert.match(text, /- name: "miryoku_zmk"\n      remote: "someone"\n      revision: "main"\n      repo-path: "my-miryoku"\n  self:/)
  })

  it('reuses an existing remote for a fork by the same owner', () => {
    const text = west(forkBuild('example/miryoku_zmk', 'main'))

    assert.equal(text.match(/- name: "example"\n      url-base/g).length, 1)
    assert.match(text, /- name: "miryoku_zmk"\n      remote: "example"\n/)
  })

  it('quotes a revision that YAML would otherwise read as a number', () => {
    assert.match(west(forkBuild('someone/miryoku_zmk', '1234567')), /revision: "1234567"\n/)
  })

  it('ignores a stored fork when Miryoku is not the keymap', () => {
    assert.equal(west(fx.build({fork:{repo:'someone/miryoku_zmk', revision:'v1'}})), west(fx.build()))
  })

  it('checks a repository keymap out as keymap_source', () => {
    const text = west(repoBuild({repo:'someone/zmk-config', revision:'v2'}))

    assert.match(text, /- name: "someone"\n      url-base: https:\/\/github.com\/someone\n  projects:/)
    assert.match(text, /- name: "keymap_source"\n      remote: "someone"\n      revision: "v2"\n      repo-path: "zmk-config"\n  self:/)
  })

  it('needs no repo-path for a repository called keymap_source', () => {
    const text = west(repoBuild({repo:'someone/keymap_source'}))

    assert.match(text, /- name: "keymap_source"\n      remote: "someone"\n      revision: "main"\n  self:/)
  })

  it('reuses the zmkfirmware remote for a repository keymap from that owner', () => {
    const text = west(repoBuild({repo:'zmkfirmware/zmk'}))

    assert.equal(text.match(/url-base/g).length, 2)
    assert.match(text, /- name: "keymap_source"\n      remote: "zmkfirmware"\n      revision: "main"\n      repo-path: "zmk"\n/)
  })

  it('leaves Miryoku out of a repository keymap', () => {
    assert.equal(west(repoBuild()).includes('miryoku'), false)
  })
})

describe('keymap', () => {
  it('is absent for the stock keymap', () => {
    assert.equal('config/corne.keymap' in files(fx.design()), false)
  })

  it('is absent when the user brings their own keymap', () => {
    assert.equal('config/corne.keymap' in files(fx.design({build:fx.build({keymap:'own'})})), false)
  })

  it('includes Miryoku and its custom config without defines when every option is the default', () => {
    assert.equal(files(fx.design({build:miryokuBuild()}))['config/corne.keymap'], [
      '// Miryoku, https://github.com/manna-harbour/miryoku',
      '#define MIRYOKU_KEYBOARD_CORNE',
      '#include "../miryoku_zmk/miryoku/custom_config.h"',
      '#include "../miryoku_zmk/miryoku/mapping/42/corne.h"',
      '#include "../miryoku_zmk/miryoku/miryoku.dtsi"', ''].join('\n'))
  })

  it('includes the custom config of the fork before the option defines', () => {
    const keymap = files(fx.design({build:miryokuBuild({alphas:'QWERTY'})}))['config/corne.keymap']

    assert.deepEqual(lines(keymap).slice(1, 4),
      ['#define MIRYOKU_KEYBOARD_CORNE', '#include "../miryoku_zmk/miryoku/custom_config.h"', '#define MIRYOKU_ALPHAS_QWERTY'])
  })

  it('defines the keyboard the way Miryoku\'s build workflow does, for configs that test it', () => {
    const keymap = files(fx.design({build:miryokuBuild({}, {keyboard:'lily58'})}))['config/lily58.keymap']

    assert.equal(lines(keymap)[1], '#define MIRYOKU_KEYBOARD_LILY58')
  })

  it('defines only the Miryoku options that differ from the default', () => {
    const keymap = files(fx.design({build:miryokuBuild({alphas:'QWERTY', nav:'vi', layers:'Flip'})}))['config/corne.keymap']

    assert.deepEqual(lines(keymap).filter(l => l.startsWith('#define')),
      ['#define MIRYOKU_KEYBOARD_CORNE', '#define MIRYOKU_ALPHAS_QWERTY', '#define MIRYOKU_NAV_VI', '#define MIRYOKU_LAYERS_FLIP'])
  })

  it('credits a Miryoku fork', () => {
    const keymap = files(fx.design({build:forkBuild('someone/my-miryoku')}))['config/corne.keymap']

    assert.deepEqual(lines(keymap), ['// Miryoku, https://github.com/someone/my-miryoku',
      '#define MIRYOKU_KEYBOARD_CORNE', '#include "../miryoku_zmk/miryoku/custom_config.h"',
      '#include "../miryoku_zmk/miryoku/mapping/42/corne.h"', '#include "../miryoku_zmk/miryoku/miryoku.dtsi"'])
  })

  it('includes the keymap file of a repository keymap', () => {
    const keymap = files(fx.design({build:repoBuild({repo:'someone/zmk-config', revision:'v2', path:'config/corne.keymap'})}))['config/corne.keymap']

    assert.equal(keymap, '// Keymap config/corne.keymap from https://github.com/someone/zmk-config at v2\n' +
      '#include "../keymap_source/config/corne.keymap"\n')
  })

  it('uses the mapping of the chosen keyboard', () => {
    const keymap = files(fx.design({build:miryokuBuild({}, {keyboard:'lily58'})}))['config/lily58.keymap']

    assert.ok(keymap.includes('#include "../miryoku_zmk/miryoku/mapping/58/lily58.h"'))
  })
})

describe('warnings', () => {
  it('are empty for the verified default build with nice!views', () => {
    assert.deepEqual(warnings(fx.design()), [])
  })

  it('are empty for OLED displays', () => {
    assert.deepEqual(warnings(fx.design({sides:[oled([]), oled([])]})), [])
  })

  it('mention a display with a custom resolution', () => {
    assert.deepEqual(warnings(fx.design({sides:[{w:68, h:160, items:[]}, custom([])]})),
      ['The right display has a custom resolution: add its display shield to build.yaml yourself.'])
  })

  it('mention an unverified keyboard', () => {
    assert.deepEqual(warnings(fx.design({build:fx.build({keyboard:'lily58'})})),
      ['Lily58 has not been build-tested with this designer yet.'])
  })

  it('mention an unverified keyboard and controller together', () => {
    assert.deepEqual(warnings(fx.design({build:fx.build({keyboard:'lily58', controller:'nice_nano'})})),
      ['Lily58 and nice!nano v1 have not been build-tested with this designer yet.'])
  })

  it('mention an unverified controller', () => {
    assert.deepEqual(warnings(fx.design({build:fx.build({controller:'nice_nano'})})),
      ['nice!nano v1 has not been build-tested with this designer yet.'])
  })

  it('are empty for upstream Miryoku', () => {
    assert.deepEqual(warnings(fx.design({build:miryokuBuild()})), [])
  })

  it('mention a Miryoku fork, that its code runs in the build, and that its branch can move', () => {
    assert.deepEqual(warnings(fx.design({build:forkBuild('someone/my-miryoku')})),
      ['The Miryoku fork someone/my-miryoku has not been build-tested with this designer.' +
        ' Its code is compiled into your firmware and runs during the build in your GitHub Actions: use only a repository you trust.',
       'Revision v1 of someone/my-miryoku is a branch or tag, which can change after you checked it: ' +
        'pin a full 40-character commit hash to build exactly what you reviewed.'])
  })

  it('do not ask to pin a Miryoku fork that is pinned to a full commit hash', () => {
    assert.deepEqual(warnings(fx.design({build:forkBuild('someone/my-miryoku', 'ABCDEF0123456789abcdef0123456789abcdef01')})),
      ['The Miryoku fork someone/my-miryoku has not been build-tested with this designer.' +
        ' Its code is compiled into your firmware and runs during the build in your GitHub Actions: use only a repository you trust.'])
  })

  it('ask to pin a revision that is a short commit hash', () => {
    assert.equal(warnings(fx.design({build:forkBuild('someone/my-miryoku', '1234567')})).length, 2)
  })

  it('ignore a stored fork when Miryoku is not the keymap', () => {
    assert.deepEqual(warnings(fx.design({build:fx.build({fork:{repo:'someone/miryoku_zmk', revision:'v1'}})})), [])
  })

  it('mention a repository keymap, the keyboard it must suit, that its code runs in the build, and that its branch can move', () => {
    assert.deepEqual(warnings(fx.design({build:repoBuild({repo:'someone/zmk-config'})})),
      ['The keymap from someone/zmk-config has not been build-tested with this designer: it must be written for the Corne.' +
        ' Its code is compiled into your firmware and runs during the build in your GitHub Actions: use only a repository you trust.',
       'Revision main of someone/zmk-config is a branch or tag, which can change after you checked it: ' +
        'pin a full 40-character commit hash to build exactly what you reviewed.'])
  })

  it('do not ask to pin a repository keymap that is pinned to a full commit hash', () => {
    const revision = '0123456789abcdef0123456789abcdef01234567'
    assert.equal(warnings(fx.design({build:repoBuild({repo:'someone/zmk-config', revision})})).length, 1)
  })

  it('ask for the own keymap when none is pasted', () => {
    assert.deepEqual(warnings(fx.design({build:fx.build({keymap:'own'})})),
      ['No keymap pasted yet: paste or upload your corne.keymap, or copy it into the config folder before building.'])
  })
})

describe('README.md', () => {
  it('summarises keyboard, displays and keymap', () => {
    const readme = files(fx.design({sides:[oled([]), {w:68, h:160, items:[]}]}))['README.md']

    assert.ok(readme.startsWith('# Test\n'))
    assert.ok(readme.includes('- Keyboard: Corne with nice!nano v2\n'))
    assert.ok(readme.includes('- Displays: left OLED 32x128, right nice!view 68x160\n'))
    assert.ok(readme.includes('- Keymap: Stock keymap of the keyboard\n'))
  })

  it('names the Miryoku fork as keymap, with Markdown punctuation escaped', () => {
    const readme = files(fx.design({build:forkBuild('someone/my_miryoku', 'v1')}))['README.md']

    assert.ok(readme.includes('- Keymap: Miryoku fork someone/my\\_miryoku at v1\n'))
  })

  it('writes the design name as literal text, so it cannot inject links or markup', () => {
    const readme = files(fx.design({name:'[click](https://evil.example) <img src=x onerror=alert(1)> *b* & `c`'}))['README.md']

    assert.equal(lines(readme)[0],
      '# \\[click\\]\\(https\\://evil.example\\) &lt;img src=x onerror=alert\\(1\\)&gt; \\*b\\* &amp; \\`c\\`')
  })

  it('breaks up bare web addresses, which GitHub would turn into links', () => {
    assert.equal(markdownText('see www.evil.example or WWW.x.y and ftp://host, not build.yaml: ok'),
      'see www\\.evil.example or WWW\\.x.y and ftp\\://host, not build.yaml: ok')
  })

  it('escapes the checklist items', () => {
    const readme = files(fx.design({build:forkBuild('someone/my_miryoku', 'v1')}))['README.md']

    assert.ok(readme.includes('- The Miryoku fork someone/my\\_miryoku has not been build-tested'))
  })

  it('names upstream Miryoku as keymap', () => {
    assert.ok(files(fx.design({build:miryokuBuild()}))['README.md'].includes('- Keymap: Miryoku\n'))
  })

  it('names the source of a repository keymap', () => {
    const readme = files(fx.design({build:repoBuild({repo:'someone/zmk-config', revision:'v2', path:'config/corne.keymap'})}))['README.md']

    assert.ok(readme.includes('- Keymap: From a GitHub repository: config/corne.keymap from someone/zmk-config at v2\n'))
  })

  it('has no checklist when there is nothing to check', () => {
    assert.equal(files(fx.design())['README.md'].includes('## Check before building'), false)
  })

  it('lists the warnings under a checklist', () => {
    const readme = files(fx.design({build:fx.build({keymap:'own'})}))['README.md']

    assert.ok(readme.endsWith('## Check before building\n\n- No keymap pasted yet: paste or upload your corne.keymap, ' +
      'or copy it into the config folder before building.\n'))
  })
})

describe('keyboards that share a ZMK shield', () => {
  const corne5 = (build = {}) => fx.design({build:fx.build({keyboard:'corne5', ...build})})

  it('name the config files after the shield, not the keyboard id', () => {
    const paths = Object.keys(files(corne5()))

    assert.ok(paths.includes('config/corne.conf') && paths.includes('config/corne_left.conf') &&
      paths.includes('config/corne_right.conf'))
    assert.equal(paths.some(path => path.includes('corne5')), false)
  })

  it('build the shield of the keyboard', () => {
    assert.match(files(corne5())['build.yaml'], /shield: corne_left /)
    assert.doesNotMatch(files(corne5())['build.yaml'], /corne5/)
  })

  it('define the Miryoku keyboard by its shield and write the keymap under the shield name', () => {
    const keymap = files(corne5({keymap:'miryoku', miryoku:fx.noMiryoku()}))['config/corne.keymap']

    assert.ok(lines(keymap).includes('#define MIRYOKU_KEYBOARD_CORNE'))
  })

  it('ask for an own keymap under the shield name', () => {
    assert.ok(warnings(corne5({keymap:'own'})).some(w => w.includes('your corne.keymap')))
  })

  it('keep the keyboard id as the shield when none is given', () => {
    const doc = fx.design({build:fx.build({keyboard:'lily58'})})

    assert.ok(Object.keys(files(doc)).includes('config/lily58_left.conf'))
  })
})

describe('live mode', () => {
  const live = (overrides = {}, build = {}) => fx.design({build:fx.build({live:true, ...build}), ...overrides})
  const halves = doc => [...left(doc), ...right(doc)]

  it('is turned off in the shared .conf and left out of the halves and the README when off', () => {
    const out = files(fx.design())

    assert.ok(lines(out['config/corne.conf']).includes('CONFIG_ZMK_KEEBFACE_LIVE=n'))
    assert.equal(halves(fx.design()).some(l => l.includes('KEEBFACE_LIVE')), false)
    assert.equal(/keebface,live-uart|Live editing/.test(out['README.md']), false)
  })

  it('is left to the keebface shield when on: no live-mode setting in any .conf file', () => {
    const out = files(live())

    assert.equal(['config/corne.conf', 'config/corne_left.conf', 'config/corne_right.conf']
      .some(path => out[path].includes('KEEBFACE_LIVE')), false)
  })

  it('keeps the central roles as the last lines of both halves when the right half is central', () => {
    const doc = live({central:1})

    assert.deepEqual(right(doc).slice(-2), ['CONFIG_ZMK_SPLIT_ROLE_CENTRAL=y', 'CONFIG_ZMK_KEYBOARD_NAME="Corne"'])
    assert.equal(left(doc).at(-1), 'CONFIG_ZMK_SPLIT_ROLE_CENTRAL=n')
  })

  it('writes no overlay for the central half, whichever half is central', () => {
    for (const central of [0, 1]) {
      assert.deepEqual(Object.keys(files(live({central}))).filter(p => p.endsWith('.overlay')), [])
    }
  })

  it('is explained in the README: both halves, the keebface shield, relay, browser and flash cost', () => {
    const readme = files(live({central:1}))['README.md']

    assert.ok(readme.includes('\n## Live editing over USB (experimental)\n'))
    assert.ok(readme.includes('Both halves are built with live mode, which the `keebface` shield in `build.yaml` turns on.'))
    assert.ok(readme.includes('The right half is the central half and also gets a USB serial port from that shield.'))
    assert.ok(readme.includes('keeps the design of the left half and passes it on'))
    assert.ok(readme.includes('so the left half never needs a cable'))
    assert.ok(readme.includes('switch the left half on'))
    assert.ok(readme.includes('Chrome or Edge'))
    assert.ok(readme.includes('about 30 KB of flash on each half'))
    assert.doesNotMatch(readme, /overlay/)
  })

  it('names the left half as central and the right half as relayed when the left half is central', () => {
    const readme = files(live())['README.md']

    assert.ok(readme.includes('The left half is the central half and also gets a USB serial port from that shield.'))
    assert.ok(readme.includes('keeps the design of the right half'))
  })

  it('names the .conf files of the shield in the README of a keyboard that shares one', () => {
    const readme = files(live({}, {keyboard:'corne5'}))['README.md']

    assert.ok(readme.includes('The settings in `config/corne_left.conf` and `_right.conf` are the design the keyboard shows until you store one.'))
  })

  it('comes before the checklist in the README', () => {
    const readme = files(live({}, {keymap:'own'}))['README.md']

    assert.ok(readme.indexOf('## Live editing over USB') < readme.indexOf('## Check before building'))
    assert.ok(readme.endsWith('or copy it into the config folder before building.\n'))
  })

  it('survives saving and opening a design', () => {
    const saved = JSON.parse(files(live())['design.json'])

    assert.equal(editorModel(fx.widgets(), fx.effects(), fx.hardware()).validate(saved).build.live, true)
  })
})

describe('Miryoku options next to a fork', () => {
  const fork = {repo:'someone/my_miryoku', revision:'v1'}

  it('are none when every option is at its default', () => {
    assert.deepEqual(forkOverrides(miryokuBuild({}, {fork})), [])
  })

  it('are none without a fork', () => {
    assert.deepEqual(forkOverrides(miryokuBuild({alphas:'QWERTY'})), [])
  })

  it('are none when Miryoku is not the keymap, whatever is stored', () => {
    assert.deepEqual(forkOverrides(miryokuBuild({alphas:'QWERTY'}, {fork, keymap:'default'})), [])
  })

  it('are the labels of the changed options, in dialog order', () => {
    assert.deepEqual(forkOverrides(miryokuBuild({layers:'Flip', alphas:'QWERTY'}, {fork})),
      ['Base layer alphas', 'Layer thumbs'])
  })

  it('warn that one changed option may have no effect', () => {
    const doc = fx.design({build:miryokuBuild({nav:'vi'}, {fork})})

    assert.equal(warnings(doc).at(-1), 'The Miryoku fork someone/my_miryoku can set its own options in custom_config.h. ' +
      'Your choice for Navigation may then have no effect: check the fork, or set this option back to default.')
  })

  it('warn about several changed options together', () => {
    const doc = fx.design({build:miryokuBuild({nav:'vi', clipboard:'Mac'}, {fork})})

    assert.ok(warnings(doc).at(-1).includes(
      'Your choice for Navigation, Clipboard keys may then have no effect: check the fork, or set these options back to default.'))
  })

  it('do not warn for a fork with every option at its default', () => {
    assert.equal(warnings(fx.design({build:miryokuBuild({}, {fork})})).some(w => w.includes('custom_config.h')), false)
  })

  it('do not warn for upstream Miryoku with changed options', () => {
    assert.deepEqual(warnings(fx.design({build:miryokuBuild({alphas:'QWERTY'})})), [])
  })

  it('reach the README checklist, escaped', () => {
    const readme = files(fx.design({build:miryokuBuild({nav:'vi'}, {fork})}))['README.md']

    assert.ok(readme.includes('- The Miryoku fork someone/my\\_miryoku can set its own options in custom\\_config.h. Your choice for Navigation'))
  })
})

describe('own keymap', () => {
  const keymap = '#include <behaviors.dtsi>\n#include <dt-bindings/zmk/keys.h>\n\n/ {\n  keymap {\n' +
    '    compatible = "zmk,keymap";\n    base { bindings = <&kp A>; };\n  };\n};\n'
  const own = (text = keymap, build = {}) => fx.design({build:fx.build({keymap:'own', ownKeymap:text, ...build})})
  const checks = text => warnings(own(text))

  it('is offered as pasting or uploading', () => {
    assert.equal(keymaps.own, 'My own keymap: paste or upload')
  })

  it('goes into the folder unchanged, under the keymap path of the shield', () => {
    const text = '// </script><img src=x onerror=alert(1)> $(rm -rf ~) ../../etc/passwd\r\n' + keymap

    const out = files(own(text, {keyboard:'corne5'}))

    assert.equal(out['config/corne.keymap'], text)
    assert.equal(Object.keys(out).filter(p => p.endsWith('.keymap')).length, 1)
  })

  it('is left out of the folder when nothing is pasted', () => {
    assert.equal('config/corne.keymap' in files(own('')), false)
  })

  it('is left out of the folder when only white space is pasted', () => {
    assert.equal('config/corne.keymap' in files(own(' \n\t\n')), false)
  })

  it('is left out of the folder while another keymap is chosen', () => {
    const doc = fx.design({build:fx.build({ownKeymap:keymap})})

    assert.equal('config/corne.keymap' in files(doc), false)
    assert.deepEqual(warnings(doc), [])
  })

  it('is named, not copied, in the README', () => {
    const readme = files(own('// secret-marker\n' + keymap))['README.md']

    assert.ok(readme.includes('- Keymap: Own keymap in config/corne.keymap\n'))
    assert.equal(readme.includes('secret-marker'), false)
  })

  it('is named as missing in the README when nothing is pasted', () => {
    assert.ok(files(own(''))['README.md'].includes('- Keymap: Own keymap, not included\n'))
  })

  it('survives saving and opening a design', () => {
    const saved = JSON.parse(files(own())['design.json'])

    assert.equal(editorModel(fx.widgets(), fx.effects(), fx.hardware()).validate(saved).build.ownKeymap, keymap)
  })

  it('has no warnings when it has a keymap node and includes only ZMK headers', () => {
    assert.deepEqual(checks(keymap + '# include  <input/processors.dtsi>\n\t#include <dt-bindings/led/led.h>\n'), [])
  })

  it('asks for a keymap when only white space is pasted', () => {
    assert.deepEqual(checks('\n  \n'),
      ['No keymap pasted yet: paste or upload your corne.keymap, or copy it into the config folder before building.'])
  })

  it('warns when there is no keymap node', () => {
    assert.deepEqual(checks('#include <behaviors.dtsi>\n/ { combos { compatible = "zmk,combos"; }; };\n'),
      ['The pasted keymap has no node with compatible = "zmk,keymap": check that it is your complete corne.keymap.'])
  })

  it('warns about one include that ZMK and the folder lack', () => {
    assert.deepEqual(checks('#include "../zmk-helpers/helper.h"\n' + keymap),
      ['The pasted keymap includes "../zmk-helpers/helper.h", which is not part of ZMK or the exported folder: ' +
        'add this file, or the module it comes from, yourself.'])
  })

  it('does not list an include whose name is not a plain file name', () => {
    const text = 'compatible = "zmk,keymap";\n#include <https://example.com/x>\n#include "a`b.h"\n'

    assert.deepEqual(checks(text), [])
  })

  it('warns about several includes once each, quoted and angle-bracketed', () => {
    const text = '#include <zmk-helpers/helper.h>\n#include "combos.dtsi"\n#include "combos.dtsi"\n#include <behaviors/num_word.dtsi>\n' + keymap

    assert.deepEqual(checks(text), ['The pasted keymap includes <zmk-helpers/helper.h>, "combos.dtsi", <behaviors/num_word.dtsi>, ' +
      'which are not part of ZMK or the exported folder: add these files, or the module they come from, yourself.'])
  })

  it('names at most five missing includes', () => {
    const text = [1,2,3,4,5,6,7].map(n => '#include "f' + n + '.h"\n').join('') + keymap

    assert.match(checks(text)[0], /^The pasted keymap includes "f1\.h", "f2\.h", "f3\.h", "f4\.h", "f5\.h" and 2 more, which are /)
  })

  it('ignores an include that does not start a line', () => {
    assert.deepEqual(checks('// use #include "combos.dtsi" later\n' + keymap), [])
  })

  it('writes include names into the README as literal text', () => {
    const readme = files(own('#include "my_combos.h"\n' + keymap))['README.md']

    assert.ok(readme.includes('includes "my\\_combos.h", which is'))
  })
})

describe('additions to an existing zmk-config', () => {
  const additions = doc => exporter(fx.widgets(), fx.hardware()).additions(doc)
  const paths = doc => additions(doc).pieces.map(p => p.path)
  const text = (doc, path) => additions(doc).pieces.find(p => p.path === path).text
  const live = (overrides = {}, build = {}) => fx.design({build:fx.build({live:true, ...build}), ...overrides})

  it('lists west.yml twice, build.yaml, the shared .conf and the design of each half without live mode, each with a note', () => {
    const {pieces} = additions(fx.design())

    assert.deepEqual(pieces.map(p => p.path), ['config/west.yml', 'config/west.yml', 'build.yaml',
      'config/corne.conf', 'config/corne_left.conf', 'config/corne_right.conf'])
    assert.ok(pieces.every(p => p.note && p.text))
  })

  it('lists west.yml twice, build.yaml and a note on the design with live mode on, without ZMK Studio', () => {
    assert.deepEqual(paths(live()), ['config/west.yml', 'config/west.yml', 'build.yaml', 'The design'])
  })

  it('says with live mode on that the design is stored from Keebface Studio, in a note without text', () => {
    assert.deepEqual(additions(live()).pieces.at(-1), {path:'The design', text:'', note:'Not part of this build. ' +
      'After flashing, press Connect keyboard and then Save to keyboard: the keyboard stores the design of both halves.'})
  })

  it('tells to add the word keebface at the end of each shield line of build.yaml', () => {
    const {note} = additions(fx.design()).pieces[2]

    assert.equal(note, 'Add the word keebface at the end of the shield line of each half, after the display shields. ' +
      'That word turns on everything Keebface needs. These are the lines for your hardware: compare them with your build.yaml.')
  })

  it('adds the remote of the module under remotes', () => {
    const [remote] = additions(fx.design()).pieces

    assert.equal(remote.text, '    - name: "example"\n      url-base: https://github.com/example\n')
    assert.match(remote.note, /^Under remotes\. Skip it when example is already listed\.$/)
  })

  it('adds ZMK at the tested commit and the module under projects, as in the full west.yml', () => {
    const projects = additions(fx.design()).pieces[1]

    assert.equal(projects.text, '    - name: "zmk"\n      remote: "zmkfirmware"\n' +
      '      revision: "0123456789abcdef0123456789abcdef01234567"\n      import: app/west.yml\n' +
      '    - name: "zmk-keebface"\n      remote: "example"\n      revision: "main"\n')
    assert.ok(files(fx.design())['config/west.yml'].includes(projects.text))
  })

  it('says ZMK must be at main, names the tested commit and the workflow revision', () => {
    const {note} = additions(fx.design()).pieces[1]

    assert.ok(note.includes('ZMK must be at main'))
    assert.ok(note.includes('ZMK v0.3 or older'))
    assert.ok(note.includes('commit 0123456789abcdef0123456789abcdef01234567'))
    assert.ok(note.includes('build-user-config.yml'))
  })

  it('has the same half .conf and build.yaml text as the full export without live mode', () => {
    const doc = fx.design({left:[fx.animation({key:'saturn'})], right:[fx.battery()], central:1})
    const out = files(doc)

    for (const path of ['config/corne_left.conf', 'config/corne_right.conf', 'build.yaml']) {
      assert.equal(text(doc, path), out[path])
    }
  })

  it('gives the shared .conf piece the settings of the full export without its keebface comment line', () => {
    const doc = fx.design()

    assert.deepEqual(lines(text(doc, 'config/corne.conf')), lines(files(doc)['config/corne.conf']).slice(1))
  })

  it('names each half .conf piece as the design of that half', () => {
    const [leftPiece, rightPiece] = additions(fx.design()).pieces.slice(-2)

    assert.equal(leftPiece.note, 'The design of the left half. Add these lines; create the file if you do not have it.')
    assert.equal(rightPiece.note, 'The design of the right half. Add these lines; create the file if you do not have it.')
  })

  it('leaves out the shared .conf piece when there is nothing to set: live mode on, no ZMK Studio', () => {
    assert.equal(paths(live({}, {keymap:'miryoku', miryoku:fx.noMiryoku()})).includes('config/corne.conf'), false)
  })

  it('leaves out the settings of a keymap the user does not take along', () => {
    assert.equal(text(fx.design({build:miryokuBuild()}), 'config/corne.conf').includes('CONFIG_ZMK_POINTING'), false)
  })

  it('has no keymap warnings, but keeps the others', () => {
    const doc = fx.design({build:fx.build({keymap:'own', keyboard:'lily58'})})

    assert.deepEqual(additions(doc).warnings, ['Lily58 has not been build-tested with this designer yet.'])
  })

  it('leaves the design unchanged', () => {
    const doc = fx.design({build:fx.build({keymap:'own'})})

    additions(doc)

    assert.equal(doc.build.keymap, 'own')
  })

  it('name the files after the shield of a keyboard that shares one', () => {
    const doc = fx.design({build:fx.build({keyboard:'corne5'})})

    assert.deepEqual(paths(doc).slice(3), ['config/corne.conf', 'config/corne_left.conf', 'config/corne_right.conf'])
  })

  it('has no overlay, with or without live mode', () => {
    for (const doc of [fx.design(), live(), live({central:1})]) {
      assert.equal(paths(doc).some(p => p.endsWith('.overlay')), false)
    }
  })
})

describe('ZMK Studio', () => {
  const studio = (build = {}, overrides = {}) => fx.design({build:fx.build({studio:true, ...build}), ...overrides})
  const shared = doc => lines(files(doc)['config/corne.conf'])
  const readme = doc => files(doc)['README.md']
  const additions = doc => exporter(fx.widgets(), fx.hardware()).additions(doc)
  const piece = (doc, path) => additions(doc).pieces.find(p => p.path === path)

  it('is left out of the .conf files, build.yaml and the README when off', () => {
    const {'build-local.sh':script, ...out} = files(fx.design({build:fx.build({live:true})}))

    assert.equal(Object.values(out).some(text => /ZMK_STUDIO|snippet|zmk\.studio/.test(text)), false)
  })

  it('is turned on in the shared .conf', () => {
    assert.ok(shared(studio()).includes('CONFIG_ZMK_STUDIO=y'))
  })

  it('gives the left central half the snippet in build.yaml, and the right half none', () => {
    assert.equal(files(studio())['build.yaml'], 'include:\n' +
      '  - board: nice_nano//zmk\n    shield: corne_left nice_view_adapter nice_view keebface\n    snippet: ' + studioSnippet + '\n' +
      '  - board: nice_nano//zmk\n    shield: corne_right nice_view_adapter nice_view keebface\n')
  })

  it('gives a right central half the snippet, and the left half none', () => {
    const yaml = files(studio({}, {central:1}))['build.yaml']

    assert.match(yaml, /corne_right nice_view_adapter nice_view keebface\n    snippet: studio-rpc-usb-uart\n$/)
    assert.equal(yaml.match(/snippet/g).length, 1)
  })

  for (const keymap of ['default', 'miryoku']) {
    it('turns the lock off for the generated ' + keymap + ' keymap, which has no &studio_unlock key', () => {
      assert.ok(shared(studio({keymap})).includes('CONFIG_ZMK_STUDIO_LOCKING=n'))
      assert.match(readme(studio({keymap})), /has none, so `CONFIG_ZMK_STUDIO_LOCKING=n` turns the lock off/)
    })
  }

  for (const build of [{keymap:'own', ownKeymap:'/ { keymap { compatible = "zmk,keymap"; }; };'}, {keymap:'repo', remote:fx.remote()}]) {
    it('keeps the lock for a ' + build.keymap + ' keymap and asks for a &studio_unlock key in the README', () => {
      assert.equal(shared(studio(build)).some(l => l.includes('LOCKING')), false)
      assert.match(readme(studio(build)), /your keymap needs a `&studio_unlock` key to unlock it, or add `CONFIG_ZMK_STUDIO_LOCKING=n` to `config\/corne\.conf`/)
    })
  }

  it('is explained in the README: zmk.studio, the browsers, the central half and the meaning of no lock', () => {
    const text = readme(studio({}, {central:1}))

    assert.match(text, /## Change keys with ZMK Studio/)
    assert.match(text, /The right half is built with ZMK Studio/)
    assert.match(text, /Open https:\/\/zmk\.studio in Chrome or Edge and connect over USB/)
    assert.match(text, /anyone who can reach the keyboard over USB, or over Bluetooth once paired, can change its keys/)
  })

  it('warns in the README about the two ports with the same name when live mode is on too', () => {
    assert.match(readme(studio({live:true})), /two serial ports with the same name.*pick the other one/)
    assert.doesNotMatch(readme(studio()), /two serial ports/)
  })

  it('survives saving and opening a design', () => {
    const model = editorModel(fx.widgets(), fx.effects(), fx.hardware())

    assert.equal(model.validate(JSON.parse(files(studio())['design.json'])).build.studio, true)
  })

  it('reaches the pieces for an existing zmk-config with the lock on, as that keymap is the user\'s own', () => {
    const conf = lines(piece(studio(), 'config/corne.conf').text)

    assert.ok(conf.includes('CONFIG_ZMK_STUDIO=y'))
    assert.equal(conf.some(l => l.includes('LOCKING')), false)
    assert.match(piece(studio(), 'config/corne.conf').note, /needs a &studio_unlock key/)
  })

  it('reaches the build.yaml piece with the snippet, and says so in its note', () => {
    const yaml = piece(studio(), 'build.yaml')

    assert.equal(yaml.text, files(studio())['build.yaml'])
    assert.match(yaml.note, /after the display shields, and the ZMK Studio snippet to the central half\. /)
  })

  it('reaches the pieces for an existing zmk-config with live mode on: the shared .conf with ZMK Studio, then the design note', () => {
    const doc = studio({live:true})
    const pieces = additions(doc).pieces

    assert.deepEqual(pieces.map(p => p.path), ['config/west.yml', 'config/west.yml', 'build.yaml', 'config/corne.conf', 'The design'])
    assert.deepEqual(lines(pieces[3].text), ['CONFIG_ZMK_STUDIO=y'])
    assert.match(pieces[3].note, /^Both halves\. Add these lines; create the file if you do not have it\. .*&studio_unlock/)
  })

  it('leaves the notes of the pieces for an existing zmk-config alone when off', () => {
    assert.doesNotMatch(piece(fx.design(), 'config/corne.conf').note + piece(fx.design(), 'build.yaml').note, /Studio/)
  })
})

describe('local build', () => {
  const readme = doc => files(doc)['README.md']

  it('puts build-local.sh in the folder and keeps its downloads and output out of git', () => {
    const out = files(fx.design())

    assert.equal(out['build-local.sh'], buildLocal)
    assert.equal(out['.gitignore'], '/build-cache/\n/firmware/\n')
  })

  it('runs ZMK\'s build container pinned as the Pages workflow and the Docker build script pin it', () => {
    const root = new URL('../../', import.meta.url)
    const pinned = path => readFileSync(new URL(path, root), 'utf8').match(/zmkfirmware\/zmk-build-arm:[\w.]+@sha256:[0-9a-f]{64}/g)

    assert.ok(buildLocal.includes('\nimage=' + buildImage + '\n'))
    assert.deepEqual([...new Set([...pinned('.github/workflows/pages.yml'), ...pinned('scripts/build-firmware-docker.sh')])], [buildImage])
  })

  it('reads the builds from build.yaml at run time instead of listing boards or shields', () => {
    assert.ok(buildLocal.includes('done < "$root/build.yaml"'))
    assert.doesNotMatch(buildLocal, /nice_nano|corne|nice_view/)
  })

  it('builds with this folder\'s config and the snippet of an entry, without extra modules', () => {
    assert.ok(buildLocal.includes('[ -z "$snippet" ] || set -- "$@" -S "$snippet"'))
    assert.ok(buildLocal.includes('-DZMK_CONFIG="$workspace/config"'))
    assert.doesNotMatch(buildLocal, /ZMK_EXTRA_MODULES/)
  })

  it('keeps the workspace and compiler cache in build-cache next to the script, not in the home folder', () => {
    assert.ok(buildLocal.includes('cache=$root/build-cache'))
    assert.ok(buildLocal.includes('export CCACHE_DIR="$cache/ccache"'))
    assert.ok(buildLocal.includes('-e HOME=/tmp -v "$here:/keebface"'))
  })

  it('has one build for both ways: with the tools on the computer in this folder, in the container at /keebface', () => {
    assert.equal(buildLocal.match(/west build -p always/g).length, 1)
    assert.ok(buildLocal.includes('  --inside) build /keebface ;;'))
    assert.equal(buildLocal.match(/build "\$here"/g).length, 2)
  })

  it('picks the tools on the computer first, then Docker or Podman, unless told with --native or --docker', () => {
    assert.ok(buildLocal.includes('for tool in west cmake ninja; do'))
    assert.match(buildLocal, /'\'\) if native; then .*build "\$here"\n +elif e=\$\(engine\); then container "\$e"\n +else nothing/)
    assert.ok(buildLocal.includes('  --native) native || nothing;'))
    assert.ok(buildLocal.includes('  --docker) e=$(engine) || nothing; container "$e" ;;'))
  })

  it('refuses build.yaml values with .., and file names from anything but letters, digits, _ and -', () => {
    assert.ok(buildLocal.includes("valid() { case $1 in '' | *..* | "))
    assert.ok(buildLocal.includes('    case $name in *[!A-Za-z0-9_-]*) echo'))
  })

  it('says what is missing and the two ways to get it', () => {
    assert.ok(buildLocal.includes('setup=' + nativeSetup + '\n'))
    assert.match(buildLocal, /install Docker Desktop \(https:\/\/www\.docker\.com\) or Podman/)
    assert.ok(buildLocal.includes('Not found on this computer:$missing'))
  })

  it('is explained in the README: both ways, command, first run, output and flashing', () => {
    const text = readme(fx.design())

    assert.match(text, /## Build on your computer/)
    assert.match(text, /run `sh build-local\.sh`\. On Windows, run it in WSL\./)
    assert.match(text, /\*\*You already have a ZMK build environment\*\*.*there is nothing to install/)
    assert.ok(text.includes('**You do not:** install Docker Desktop or Podman, which is the least work.'))
    assert.ok(text.includes(nativeSetup))
    assert.match(text, /`sh build-local\.sh --native` or `sh build-local\.sh --docker` picks one/)
    assert.match(text, /`corne_left\.uf2` and `corne_right\.uf2`/)
    assert.match(text, /double-tap reset/)
  })

  it('names the firmware files after the shield of a keyboard that shares one', () => {
    assert.match(readme(fx.design({build:fx.build({keyboard:'corne5'})})), /`corne_left\.uf2`/)
  })
})

describe('Miryoku fork', () => {
  const fork = (doc, hardware = fx.hardware()) => exporter(fx.widgets(), hardware).miryokuFork(doc)
  const paths = doc => fork(doc).pieces.map(p => p.path)
  const workflow = doc => fork(doc).pieces[0].text
  const half = (doc, n) => lines(files(doc)['config/corne_' + ['left', 'right'][n] + '.conf'])
  const blocks = doc => fork(doc).pieces.filter(p => p.note.includes('settings, already in the file above')).map(p => p.text)
  const pinned = () => ({...fx.hardware(), module:{...fx.hardware().module, revision:'f'.repeat(40)}})
  const liveDoc = (overrides = {}) => fx.design({build:fx.build({live:true}), ...overrides})
  /** The kconfig block of each job in the workflow, or '' for a job without one. */
  const jobBlocks = doc => workflow(doc).split(/\n  (?:left|right):\n/).slice(1)
    .map(job => (job.match(/      kconfig: >-\n[\s\S]*$/) || [''])[0].trimEnd())
  const shared = ['CONFIG_ZMK_POINTING=y', 'CONFIG_ZMK_KEEBFACE_LIVE=n']

  /** The kconfig value as main.yml's `echo "..."` writes it: YAML folds the lines with spaces, JSON decodes, sh unescapes \". */
  function echoed(block) {
    const [head, ...rest] = block.trimEnd().split('\n')
    assert.equal(head, '      kconfig: >-')
    const value = JSON.parse(rest.map(line => line.trim()).join(' '))
    assert.ok(Array.isArray(value) && value.length === 1 && typeof value[0] === 'string')
    return value[0].replace(/\\"/g, '"').split('\n').map(line => line.trim())
  }

  it('lists the workflow, the main.yml fix and the settings of each half without live mode, each with a note', () => {
    const {pieces} = fork(fx.design())

    assert.deepEqual(pieces.map(p => p.path), ['.github/workflows/build-keebface.yml', '.github/workflows/main.yml',
      '.github/workflows/build-keebface.yml', '.github/workflows/build-keebface.yml'])
    assert.ok(pieces.every(p => p.note && p.text))
  })

  it('lists the workflow, the main.yml fix, the shared .conf and the design note with live mode on', () => {
    assert.deepEqual(paths(liveDoc()), ['.github/workflows/build-keebface.yml', '.github/workflows/main.yml',
      'config/corne.conf', 'The design'])
  })

  it('says in the workflow header that the keebface word turns Keebface on and that the design is in the kconfig blocks, without live mode', () => {
    assert.ok(workflow(fx.design()).startsWith('# Keebface firmware for the Corne, from Keebface Studio.\n' +
      '# Builds each half with Miryoku\'s own main.yml, ZMK main and the Keebface module. The word keebface\n' +
      '# at the end of each shield list turns on everything Keebface needs.\n' +
      '# The design of each half is in its kconfig input: one JSON string, so every setting after the first starts\n' +
      '# with \\n. To change the design, replace the kconfig blocks with new ones from Keebface Studio.\nname: '))
  })

  it('says in the workflow header that the design is sent from Keebface Studio with live mode on', () => {
    assert.match(workflow(liveDoc()), /turns on everything Keebface needs\.\n# The design is not part of the build: send it from Keebface Studio with Connect keyboard and Save to keyboard\.\nname: /)
  })

  it('tells how to do the same in a workflow of one\'s own', () => {
    assert.match(fork(fx.design()).pieces[0].note,
      /In a workflow of your own, the same two things do it: the module in modules, and the word keebface at the end of each shield list\.$/)
  })

  it('writes a workflow that runs on demand with a read-only token and calls Miryoku\'s main.yml per half', () => {
    const text = workflow(fx.design())

    assert.match(text, /\non: workflow_dispatch\n/)
    assert.match(text, /\npermissions:\n  contents: read\n/)
    assert.equal(text.match(/uses: \.\/\.github\/workflows\/main\.yml/g).length, 2)
    assert.doesNotMatch(text, /secrets/)
  })

  it('gives each half its board, shields, the module and ZMK main', () => {
    const text = workflow(fx.design())

    for (const side of ['left', 'right']) {
      assert.ok(text.includes(`  ${side}:\n    uses: ./.github/workflows/main.yml\n    with:\n      board: '["nice_nano//zmk"]'\n` +
        `      shield: '["corne_${side} nice_view_adapter nice_view keebface"]'\n      modules: '["example/zmk-keebface/main"]'\n` +
        `      branches: '["zmkfirmware/zmk/main"]'\n`))
    }
  })

  it('takes the module at its branch or tag as hardware.json names it', () => {
    const hardware = {...fx.hardware(), module:{...fx.hardware().module, revision:'v1.2'}}

    assert.match(fork(fx.design(), hardware).pieces[0].text, /modules: '\["example\/zmk-keebface\/v1\.2"\]'/)
  })

  it('takes the module at main for a pinned commit, which git clone -b cannot take, and says so', () => {
    const [piece] = fork(fx.design(), pinned()).pieces

    assert.match(piece.text, /modules: '\["example\/zmk-keebface\/main"\]'/)
    assert.match(piece.note, new RegExp('cannot take the commit ' + 'f'.repeat(40)))
  })

  it('does not mention a commit for a module at a branch', () => {
    assert.doesNotMatch(fork(fx.design()).pieces[0].note, /commit/)
  })

  it('has the settings blocks of both halves in the workflow', () => {
    const doc = fx.design({left:[fx.animation(), fx.battery()]})

    for (const block of blocks(doc)) assert.ok(workflow(doc).includes(block))
  })

  for (const central of [0, 1]) {
    it('writes kconfig that parses as JSON and echoes to the shared settings and then the .conf lines of each half, ' +
        'without live mode, central ' + ['left', 'right'][central], () => {
      const doc = fx.design({left:[fx.animation(), fx.battery()], right:[fx.image(), fx.layer()], central})

      blocks(doc).forEach((block, n) => {
        assert.deepEqual(echoed(block), [...shared, ...half(doc, n).filter(line => !line.startsWith('#'))])
      })
    })
  }

  it('puts the same kconfig blocks in the jobs of the workflow as in the pieces, without live mode', () => {
    const doc = fx.design({central:1})

    assert.deepEqual(jobBlocks(doc), blocks(doc).map(block => block.trimEnd()))
  })

  it('gives the jobs no kconfig with live mode on when the left half is central, as the design goes over USB', () => {
    const doc = liveDoc({left:[fx.animation()], right:[fx.battery()]})

    assert.deepEqual(jobBlocks(doc), ['', ''])
    assert.doesNotMatch(workflow(doc), /kconfig/)
  })

  it('gives the jobs only the central roles as kconfig with live mode on when the right half is central', () => {
    const doc = liveDoc({central:1, left:[fx.animation()], right:[fx.battery()]})
    const [leftBlock, rightBlock] = jobBlocks(doc)

    assert.deepEqual(echoed(leftBlock), ['CONFIG_ZMK_SPLIT_ROLE_CENTRAL=n'])
    assert.deepEqual(echoed(rightBlock), ['CONFIG_ZMK_SPLIT_ROLE_CENTRAL=y', 'CONFIG_ZMK_KEYBOARD_NAME="Corne"'])
  })

  it('lists no kconfig pieces with live mode on, whichever half is central', () => {
    for (const central of [0, 1]) assert.deepEqual(blocks(liveDoc({central})), [])
  })

  it('escapes the quotes of a string setting for JSON and for sh, as Daniel\'s fork does', () => {
    const doc = fx.design({central:1})

    assert.ok(blocks(doc)[1].includes('\\nCONFIG_ZMK_KEYBOARD_NAME=\\\\\\"Corne\\\\\\"'))
    assert.ok(echoed(blocks(doc)[1]).includes('CONFIG_ZMK_KEYBOARD_NAME="Corne"'))
  })

  it('refuses a setting that sh or YAML would not take literally', () => {
    const hardware = fx.hardware()
    hardware.keyboards[0].name = 'Corne `x` $HOME'

    assert.throws(() => fork(fx.design({central:1}), hardware), /Cannot write .* into the Miryoku workflow/)
  })

  it('refuses a board with a quote', () => {
    const hardware = fx.hardware()
    hardware.controllers[0].board = "nice_nano'//zmk"

    assert.throws(() => fork(fx.design(), hardware), /Cannot write/)
  })

  it('writes the one-line fix for artifact names in Miryoku\'s main.yml and says where it goes', () => {
    const piece = fork(fx.design()).pieces[1]

    assert.equal(piece.text, "run_name=`echo $run_name | tr ' /' '--'`\n")
    assert.ok(piece.note.includes("run_name=`echo $run_name | tr ' ' '-'`"))
  })

  it('writes only pointing for Miryoku\'s mouse layer in the shared .conf with live mode on, and says to append it', () => {
    const piece = fork(liveDoc()).pieces[2]

    assert.equal(piece.text, 'CONFIG_ZMK_POINTING=y\n')
    assert.match(piece.note, /^Both halves, for Miryoku's mouse layer\. Add the line at the end of the file, or create it; leave it out if the file has it already\.$/)
  })

  it('says with live mode on that the design is stored from Keebface Studio, in a note without text', () => {
    assert.deepEqual(fork(liveDoc()).pieces[3], {path:'The design', text:'', note:'Not part of this build. ' +
      'After flashing, press Connect keyboard and then Save to keyboard: the keyboard stores the design of both halves.'})
  })

  it('has no shared .conf piece and no design note without live mode, as the kconfig blocks carry both', () => {
    assert.equal(paths(fx.design()).some(p => p === 'config/corne.conf' || p === 'The design'), false)
  })

  it('has no overlay, with or without live mode', () => {
    for (const doc of [fx.design(), liveDoc(), liveDoc({central:1})]) {
      assert.equal(paths(doc).some(p => p.endsWith('.overlay')), false)
    }
  })

  for (const live of [false, true]) {
    it('leaves ZMK Studio out and says why in a note without text, as Miryoku\'s workflow has no snippet input, ' +
        (live ? 'with' : 'without') + ' live mode', () => {
      const doc = fx.design({build:fx.build({studio:true, live})})
      const {pieces} = fork(doc)

      assert.deepEqual(pieces.at(-1), {path:'ZMK Studio', text:'', note:pieces.at(-1).note})
      assert.match(pieces.at(-1).note, /^Not available through this route: Miryoku's workflow has no input for the ZMK Studio snippet/)
      assert.equal(pieces.some(p => /ZMK_STUDIO|snippet:/.test(p.text)), false)
    })
  }

  it('names the files after the shield of a keyboard that shares one', () => {
    const doc = fx.design({build:fx.build({keyboard:'corne5', live:true})})

    assert.deepEqual(paths(doc).filter(p => p.startsWith('config/')), ['config/corne.conf'])
    assert.match(workflow(doc), /shield: '\["corne_left nice_view_adapter nice_view keebface"\]'/)
  })

  it('has no keymap warnings, but keeps the others', () => {
    const doc = fx.design({build:fx.build({keymap:'own', keyboard:'lily58'})})

    assert.deepEqual(fork(doc).warnings, ['Lily58 has not been build-tested with this designer yet.'])
  })

  it('leaves the design unchanged', () => {
    const doc = fx.design({build:fx.build({keymap:'own', studio:true})})

    fork(doc)

    assert.deepEqual([doc.build.keymap, doc.build.studio], ['own', true])
  })
})
