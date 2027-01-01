import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {clamp, displayName, editorModel, IMAGE, keymapLimit, keymapProblem, plainName, shareable, validKeymapPath, validRepo, validRevision} from '../model.js'
import {bitsLength, emptyBits, resize, validBits} from '../image.js'
import * as fx from './fixtures.js'

const model = () => editorModel(fx.widgets(), fx.effects(), fx.hardware())
const invalid = doc => assert.throws(() => model().validate(doc), /Invalid or incompatible/)

describe('shareable', () => {
  const withKeymap = keymap => fx.design({build:fx.build({keymap, ownKeymap:'/ { secret }'})})

  it('keeps a pasted keymap that is the keymap in use', () => {
    const doc = withKeymap('own')

    assert.equal(shareable(doc), doc)
  })

  it('leaves a pasted keymap out while another keymap is chosen', () => {
    const doc = withKeymap('default')

    const shared = shareable(doc)

    assert.equal(shared.build.ownKeymap, '')
    assert.deepEqual({...shared, build:{...shared.build, ownKeymap:doc.build.ownKeymap}}, doc)
    assert.equal(doc.build.ownKeymap, '/ { secret }')
  })
})

describe('clamp', () => {
  it('rounds a value inside the range', () => {
    assert.equal(clamp(4.6, 0, 10), 5)
  })

  it('limits a value below the minimum', () => {
    assert.equal(clamp(-3, 0, 10), 0)
  })

  it('limits a value above the maximum', () => {
    assert.equal(clamp(12, 0, 10), 10)
  })
})

describe('plainName', () => {
  it('removes control characters and line separators', () => {
    assert.equal(plainName('\tCorne\n\r setup\x00\x7f\u2028\u2029!'), 'Corne setup!')
  })

  it('keeps printable text, including U+0020 and U+00A0', () => {
    assert.equal(plainName('Corne setup\u00a0· v2'), 'Corne setup\u00a0· v2')
  })
})

describe('displayName', () => {
  it('names a 68x160 display nice!view', () => {
    assert.equal(displayName({w:68, h:160}), 'nice!view')
  })

  it('names a 32x128 display OLED', () => {
    assert.equal(displayName({w:32, h:128}), 'OLED')
  })

  it('names any other size Custom', () => {
    assert.equal(displayName({w:160, h:68}), 'Custom')
  })
})

describe('initial', () => {
  it('returns a version 2 design that validates unchanged', () => {
    const doc = model().initial()

    assert.deepEqual(model().validate(doc), doc)
  })

  it('defaults the build to a Corne with nice!nano v2, stock keymap, default Miryoku options, no pasted keymap, live mode on and no ZMK Studio', () => {
    const {build} = model().initial()

    assert.deepEqual(build, {keyboard:'corne', controller:'nice_nano_v2', keymap:'default', miryoku:fx.noMiryoku(),
      fork:fx.noFork(), remote:fx.noRemote(), ownKeymap:'', live:true, studio:false})
  })

  it('starts a new design with live mode on, as the keebface shield turns it on', () => {
    assert.equal(model().initial().build.live, true)
  })

  it('gives styled widgets their default style', () => {
    const items = model().initial().sides[0].items

    assert.deepEqual(items.filter(i => i.style).map(i => [i.key, i.style]), [['layer', 'number'], ['battery', 'percent']])
  })
})

describe('validate', () => {
  it('returns a fresh copy of a valid design', () => {
    const doc = fx.design({left:[fx.animation()]})

    const result = model().validate(doc)

    assert.deepEqual(result, doc)
    assert.notEqual(result.build, doc.build)
    assert.notEqual(result.build.miryoku, doc.build.miryoku)
    assert.notEqual(result.build.fork, doc.build.fork)
    assert.notEqual(result.build.remote, doc.build.remote)
  })

  it('accepts every allowed Miryoku value', () => {
    const doc = fx.design({build:fx.build({keymap:'miryoku', miryoku:
      {alphas:'QWERTY', extra:'ColemakDH', tap:'Dvorak', nav:'vi', clipboard:'Mac', layers:'Flip'}})})

    assert.deepEqual(model().validate(doc).build, doc.build)
  })

  it('rejects a missing document', () => invalid(undefined))

  it('rejects version 1 documents', () => invalid(fx.design({version:1})))

  it('rejects a name that is not a string', () => invalid(fx.design({name:42})))

  it('rejects a name longer than 60 characters', () => invalid(fx.design({name:'x'.repeat(61)})))

  it('accepts a name of 60 characters with accents and symbols', () => {
    const name = 'é'.repeat(50) + ' · ⌘ x 12'
    assert.equal(model().validate(fx.design({name})).name, name)
  })

  const controls = {'a newline': 'a\nb', 'a carriage return': 'a\rb', 'a tab': 'a\tb', 'a NUL': 'a\0b',
    'U+001F': 'a\x1fb', 'DEL': 'a\x7fb', 'a line separator': 'a\u2028b', 'a paragraph separator': 'a\u2029b'}
  for (const [what, name] of Object.entries(controls)) {
    it(`rejects a name containing ${what}`, () => invalid(fx.design({name})))
  }

  it('rejects a central half other than 0 or 1', () => invalid(fx.design({central:2})))

  it('rejects sides that are not an array', () => invalid(fx.design({sides:{}})))

  it('rejects a design with one side', () => {
    const doc = fx.design()
    doc.sides.pop()

    invalid(doc)
  })

  it('rejects a display narrower than 16 px', () => {
    const doc = fx.design()
    doc.sides[0].w = 15

    invalid(doc)
  })

  it('rejects a display taller than 400 px', () => {
    const doc = fx.design()
    doc.sides[1].h = 401

    invalid(doc)
  })

  it('rejects items that are not an array', () => {
    const doc = fx.design()
    doc.sides[0].items = 'none'

    invalid(doc)
  })

  it('rejects more items than there are widgets plus one animation', () => {
    const items = Array.from({length:8}, (_, n) => fx.animation({y:n}))

    invalid(fx.design({left:items}))
  })

  it('rejects an unknown item key', () => invalid(fx.design({left:[fx.animation({key:'nope'})]})))

  it('rejects an item key inherited from the prototype', () =>
    invalid(fx.design({left:[fx.animation({key:'toString'})]})))

  it('rejects a widget placed twice on one side', () =>
    invalid(fx.design({left:[{key:'link', x:0, y:0, w:20, h:10}, {key:'link', x:0, y:20, w:20, h:10}]})))

  it('rejects two animations on one side', () =>
    invalid(fx.design({left:[fx.animation(), fx.animation({key:'saturn', y:40})]})))

  it('rejects an item that sticks out of the right edge', () =>
    invalid(fx.design({left:[fx.animation({x:49})]})))

  it('rejects an item that sticks out of the bottom edge', () =>
    invalid(fx.design({left:[fx.animation({y:141})]})))

  it('rejects an item narrower than 8 px', () => invalid(fx.design({left:[fx.animation({w:7})]})))

  it('takes the size of a widget from its definition, not from the file', () => {
    const doc = fx.design({left:[{key:'link', x:0, y:0, w:21, h:99}]})

    assert.deepEqual(model().validate(doc).sides[0].items, [{key:'link', x:0, y:0, w:20, h:10}])
  })

  it('moves a widget that no longer fits back inside the display', () => {
    const doc = fx.design({left:[{key:'link', x:68, y:160, w:4, h:4}]})

    assert.deepEqual(model().validate(doc).sides[0].items, [{key:'link', x:48, y:150, w:20, h:10}])
  })

  it('rejects a widget placed outside the display', () =>
    invalid(fx.design({left:[{key:'link', x:69, y:0, w:20, h:10}]})))

  it('rejects a style on a widget without styles', () => invalid(fx.design({left:[fx.link({style:'percent'})]})))

  it('accepts a widget in a style other than its default', () => {
    const doc = fx.design({left:[fx.battery({style:'icon', w:16})]})

    assert.deepEqual(model().validate(doc).sides[0].items, [fx.battery({style:'icon', w:16})])
  })

  it('gives a styled widget without a style its default style', () => {
    const {style, ...battery} = fx.battery()

    assert.deepEqual(model().validate(fx.design({left:[battery]})).sides[0].items, [fx.battery()])
  })

  it('rejects an unknown style', () => invalid(fx.design({left:[fx.battery({style:'bar'})]})))

  it('takes the size of a styled widget from its style', () => {
    const doc = fx.design({left:[fx.battery({style:'icon'})]})

    assert.deepEqual(model().validate(doc).sides[0].items, [fx.battery({style:'icon', w:16})])
  })

  it('rejects an animation lower than 8 px', () => invalid(fx.design({left:[fx.animation({h:7})]})))

  it('rejects a frame time below 40 ms', () => invalid(fx.design({left:[fx.animation({ms:39})]})))

  it('rejects a frame time above 1000 ms', () => invalid(fx.design({left:[fx.animation({ms:1001})]})))

  it('rejects a flip that is not a boolean', () => invalid(fx.design({left:[fx.animation({flip:1})]})))

  it('rejects an invert that is not a boolean', () => invalid(fx.design({left:[fx.animation({invert:'yes'})]})))

  it('keeps a display that is inverted as a whole, per side', () => {
    const doc = fx.design()
    doc.sides[1].invert = true

    assert.deepEqual(model().validate(doc).sides.map(side => side.invert), [false, true])
  })

  it('opens a design saved before displays could be inverted, with both displays not inverted', () => {
    const doc = fx.design({left:[fx.link()]})
    for (const side of doc.sides) delete side.invert

    assert.deepEqual(model().validate(doc), fx.design({left:[fx.link()]}))
  })

  it('rejects a display invert that is not a boolean', () => {
    const doc = fx.design()
    doc.sides[0].invert = 1

    invalid(doc)
  })

  it('accepts an image in the animation slot and keeps its bits', () => {
    const doc = fx.design({left:[fx.image({x:3, y:4, ms:500, flip:true, invert:true}), fx.link({x:20})]})

    assert.deepEqual(model().validate(doc), doc)
  })

  it('rejects an image next to an animation on one side', () =>
    invalid(fx.design({left:[fx.animation(), fx.image({y:40})]})))

  it('rejects two images on one side', () => invalid(fx.design({left:[fx.image(), fx.image({y:40})]})))

  it('rejects an image without bits', () => invalid(fx.design({left:[fx.image({bits:undefined})]})))

  it('rejects image bits of the wrong length for its size', () =>
    invalid(fx.design({left:[fx.image({w:9, bits:fx.squareBits})]})))

  it('rejects image bits in uppercase hex', () => invalid(fx.design({left:[fx.image({bits:'FF818181818181FF'})]})))

  it('rejects image bits with set padding bits', () =>
    invalid(fx.design({left:[fx.image({w:9, h:9, bits:emptyBits(9, 9).slice(0, -2) + '01'})]})))

  it('rejects an image lower than 8 px', () =>
    invalid(fx.design({left:[fx.image({w:16, h:4, bits:emptyBits(16, 4)})]})))

  it('rejects an image larger than the display', () =>
    invalid(fx.design({left:[fx.image({w:69, h:8, bits:emptyBits(69, 8)})]})))

  it('rejects an image with an invalid frame time', () => invalid(fx.design({left:[fx.image({ms:20})]})))

  it('drops bits from an effect', () => {
    const doc = fx.design({left:[fx.animation({bits:emptyBits(20, 20)})]})

    assert.equal('bits' in model().validate(doc).sides[0].items[0], false)
  })

  it('reads a build without the live option as live mode off', () => {
    const {live, ...build} = fx.build()

    assert.equal(model().validate(fx.design({build})).build.live, false)
  })

  it('keeps live mode on', () => {
    assert.equal(model().validate(fx.design({build:fx.build({live:true})})).build.live, true)
  })

  for (const live of ['yes', 1, null]) {
    it('rejects ' + JSON.stringify(live) + ' as the live option', () => invalid(fx.design({build:fx.build({live})})))
  }

  it('reads a build without the ZMK Studio option as ZMK Studio off', () => {
    const {studio, ...build} = fx.build()

    assert.equal(model().validate(fx.design({build})).build.studio, false)
  })

  it('keeps ZMK Studio on', () => {
    assert.equal(model().validate(fx.design({build:fx.build({studio:true})})).build.studio, true)
  })

  for (const studio of ['yes', 1, null]) {
    it('rejects ' + JSON.stringify(studio) + ' as the ZMK Studio option', () => invalid(fx.design({build:fx.build({studio})})))
  }

  it('rejects a missing build', () => invalid(fx.design({build:undefined})))

  it('rejects a null build', () => invalid(fx.design({build:null})))

  it('rejects an unknown keyboard', () => invalid(fx.design({build:fx.build({keyboard:'planck'})})))

  it('rejects an unknown controller', () => invalid(fx.design({build:fx.build({controller:'pro_micro'})})))

  it('rejects an unknown keymap', () => invalid(fx.design({build:fx.build({keymap:'colemak'})})))

  it('rejects a keymap name inherited from the prototype', () =>
    invalid(fx.design({build:fx.build({keymap:'toString'})})))

  it('rejects a keymap that is not a string', () => invalid(fx.design({build:fx.build({keymap:1})})))

  it('rejects missing Miryoku options', () => invalid(fx.design({build:fx.build({miryoku:undefined})})))

  it('rejects null Miryoku options', () => invalid(fx.design({build:fx.build({miryoku:null})})))

  it('rejects Miryoku options with a key missing', () => {
    const miryoku = fx.noMiryoku()
    delete miryoku.nav

    invalid(fx.design({build:fx.build({miryoku})}))
  })

  it('rejects a Miryoku option that only exists on the prototype', () => {
    const miryoku = Object.create({nav:''})
    Object.assign(miryoku, {alphas:'', extra:'', tap:'', clipboard:'', layers:''})

    invalid(fx.design({build:fx.build({miryoku})}))
  })

  it('rejects a Miryoku value that is not allowed for its option', () =>
    invalid(fx.design({build:fx.build({miryoku:{...fx.noMiryoku(), nav:'QWERTY'}})})))

  it('rejects a Miryoku value that is not a string', () =>
    invalid(fx.design({build:fx.build({miryoku:{...fx.noMiryoku(), layers:true}})})))

  it('accepts a Miryoku fork', () => {
    const doc = fx.design({build:fx.build({keymap:'miryoku', fork:{repo:'someone/miryoku_zmk', revision:'v1'}})})

    assert.deepEqual(model().validate(doc).build.fork, {repo:'someone/miryoku_zmk', revision:'v1'})
  })

  it('rejects a missing fork', () => invalid(fx.design({build:fx.build({fork:undefined})})))

  it('rejects a null fork', () => invalid(fx.design({build:fx.build({fork:null})})))

  it('rejects a revision without a fork repository', () =>
    invalid(fx.design({build:fx.build({fork:{repo:'', revision:'main'}})})))

  it('rejects a fork repository without a revision', () =>
    invalid(fx.design({build:fx.build({fork:{repo:'someone/miryoku_zmk', revision:''}})})))

  it('rejects an invalid fork repository', () =>
    invalid(fx.design({build:fx.build({fork:{repo:'someone', revision:'main'}})})))

  it('rejects an invalid fork revision', () =>
    invalid(fx.design({build:fx.build({fork:{repo:'someone/miryoku_zmk', revision:'a b'}})})))

  it('rejects a fork repository that is not a string', () =>
    invalid(fx.design({build:fx.build({fork:{repo:1, revision:'main'}})})))

  it('accepts a repository keymap', () => {
    const doc = fx.design({build:fx.build({keymap:'repo', remote:fx.remote()})})

    assert.deepEqual(model().validate(doc).build, doc.build)
  })

  it('rejects a missing remote', () => invalid(fx.design({build:fx.build({remote:undefined})})))

  it('rejects a null remote', () => invalid(fx.design({build:fx.build({remote:null})})))

  for (const field of ['repo', 'revision', 'path']) {
    it(`rejects a repository keymap with an empty ${field}`, () =>
      invalid(fx.design({build:fx.build({keymap:'repo', remote:fx.remote({[field]:''})})})))
  }

  it('rejects a repository keymap with an invalid repository', () =>
    invalid(fx.design({build:fx.build({keymap:'repo', remote:fx.remote({repo:'a/b"c'})})})))

  it('rejects a repository keymap with an invalid revision', () =>
    invalid(fx.design({build:fx.build({keymap:'repo', remote:fx.remote({revision:'-x'})})})))

  it('rejects a repository keymap with an invalid path', () =>
    invalid(fx.design({build:fx.build({keymap:'repo', remote:fx.remote({path:'../corne.keymap'})})})))

  it('keeps repository keymap input while another keymap is chosen', () => {
    const remote = fx.remote({revision:''})
    const doc = fx.design({build:fx.build({keymap:'miryoku', remote})})

    assert.deepEqual(model().validate(doc).build.remote, remote)
  })

  it('rejects invalid repository keymap input while another keymap is chosen', () =>
    invalid(fx.design({build:fx.build({remote:fx.remote({path:'/etc/passwd'})})})))

  it('accepts a pasted keymap', () => {
    const doc = fx.design({build:fx.build({keymap:'own', ownKeymap:'/ { keymap { compatible = "zmk,keymap"; }; };\n'})})

    assert.deepEqual(model().validate(doc).build, doc.build)
  })

  it('reads a design saved before pasted keymaps existed as having none', () => {
    const doc = fx.design({build:fx.build({keymap:'own'})})
    delete doc.build.ownKeymap

    assert.equal(model().validate(doc).build.ownKeymap, '')
  })

  it('keeps the pasted keymap while another keymap is chosen', () => {
    const doc = fx.design({build:fx.build({keymap:'miryoku', ownKeymap:'my keymap'})})

    assert.equal(model().validate(doc).build.ownKeymap, 'my keymap')
  })

  it('rejects a pasted keymap that is not a string', () => invalid(fx.design({build:fx.build({ownKeymap:42})})))

  it('rejects a pasted keymap larger than the limit', () =>
    invalid(fx.design({build:fx.build({ownKeymap:'x'.repeat(keymapLimit + 1)})})))

  it('rejects a pasted keymap with control characters', () =>
    invalid(fx.design({build:fx.build({ownKeymap:'a\0b'})})))

  it('opens the largest design within the 256 KiB file limit of the Open button', () => {
    const bits = '0'.repeat(40000)
    const doc = fx.design({left:[fx.image({w:400, h:400, bits})], right:[fx.image({w:400, h:400, bits})],
      build:fx.build({keymap:'own', ownKeymap:'"'.repeat(keymapLimit)})})
    doc.sides = doc.sides.map(s => ({...s, w:400, h:400}))

    const text = JSON.stringify(model().validate(doc), null, 2)

    assert.ok(new TextEncoder().encode(text).length <= 262144)
  })

  it('drops unknown fields at every level', () => {
    const doc = fx.design({left:[{...fx.animation(), colour:'red'}, {key:'link', x:30, y:0, w:20, h:10, z:1}]})
    doc.extra = true
    doc.sides[0].label = 'left'
    doc.build.firmware = 'x'
    doc.build.miryoku.theme = 'dark'
    doc.build.fork.branch = 'x'
    doc.build.remote.token = 'x'

    const result = model().validate(doc)

    assert.equal('extra' in result, false)
    assert.equal('label' in result.sides[0], false)
    assert.equal('colour' in result.sides[0].items[0], false)
    assert.equal('z' in result.sides[0].items[1], false)
    assert.equal('firmware' in result.build, false)
    assert.equal('theme' in result.build.miryoku, false)
    assert.equal('branch' in result.build.fork, false)
    assert.equal('token' in result.build.remote, false)
  })
})

describe('fit', () => {
  it('scales the animation to the new display size', () => {
    const side = {w:68, h:160, items:[fx.animation({x:4, y:10, w:60, h:140})]}

    model().fit(side, 32, 128)

    assert.deepEqual(side.items[0], fx.animation({x:2, y:8, w:28, h:112}))
  })

  it('keeps the animation at least 8 px in both directions', () => {
    const side = {w:68, h:160, items:[fx.animation({w:10, h:10})]}

    model().fit(side, 32, 64)

    assert.equal(side.items[0].w, 8)
    assert.equal(side.items[0].h, 8)
  })

  it('moves widgets proportionally without resizing them', () => {
    const side = {w:68, h:160, items:[{key:'link', x:34, y:80, w:20, h:10}]}

    model().fit(side, 34, 80)

    assert.deepEqual(side.items[0], {key:'link', x:14, y:40, w:20, h:10})
  })

  it('removes and returns widgets that no longer fit', () => {
    const battery = fx.battery()
    const link = fx.link({y:20})
    const side = {w:68, h:160, items:[battery, link]}

    const removed = model().fit(side, 24, 64)

    assert.deepEqual(removed, [battery])
    assert.deepEqual(side.items.map(i => i.key), ['link'])
  })

  it('keeps a widget whose current style fits although its default style would not', () => {
    const side = {w:68, h:160, items:[fx.battery({style:'icon', w:16})]}

    const removed = model().fit(side, 20, 64)

    assert.deepEqual(removed, [])
    assert.equal(side.items.length, 1)
  })

  it('removes a widget whose current style no longer fits although its default style would', () => {
    const layer = fx.layer({style:'dots', w:8, h:40})
    const side = {w:68, h:160, items:[layer]}

    const removed = model().fit(side, 68, 32)

    assert.deepEqual(removed, [layer])
  })

  it('keeps the pixel size of an image that still fits and moves it proportionally', () => {
    const side = {w:68, h:160, items:[fx.image({x:34, y:80})]}

    model().fit(side, 34, 80)

    assert.deepEqual(side.items[0], fx.image({x:17, y:40}))
  })

  it('clamps an image that keeps its size inside the display', () => {
    const side = {w:68, h:160, items:[fx.image({w:16, h:8, x:52, y:0, bits:emptyBits(16, 8)})]}

    model().fit(side, 16, 16)

    assert.deepEqual([side.items[0].x, side.items[0].w], [0, 16])
  })

  it('scales an image that no longer fits down to the display, keeping its aspect ratio', () => {
    const bits = 'f'.repeat(bitsLength(60, 40))
    const side = {w:68, h:160, items:[fx.image({x:4, y:10, w:60, h:40, bits})]}

    model().fit(side, 32, 128)

    assert.deepEqual(side.items[0], fx.image({x:0, y:8, w:32, h:21, bits:resize(bits, 60, 40, 32, 21)}))
  })

  it('keeps the resized bits of an image valid', () => {
    const side = {w:68, h:160, items:[fx.image({w:60, h:40, bits:'f'.repeat(bitsLength(60, 40))})]}

    model().fit(side, 17, 17)

    const [image] = side.items
    assert.ok(validBits(image.bits, image.w, image.h))
  })

  it('keeps a scaled-down image at least 8 px in both directions', () => {
    const side = {w:68, h:160, items:[fx.image({w:68, h:8, bits:emptyBits(68, 8)})]}

    model().fit(side, 16, 16)

    assert.deepEqual([side.items[0].w, side.items[0].h, side.items[0].bits], [16, 8, emptyBits(16, 8)])
  })

  it('records the new display size', () => {
    const side = {w:68, h:160, items:[]}

    model().fit(side, 32, 128)

    assert.deepEqual(side, {w:32, h:128, items:[]})
  })
})

describe('place', () => {
  it('places a new widget in the first free spot when clicked', () => {
    const side = {w:68, h:160, items:[fx.battery()]}

    const item = model().place(side, 'link')

    assert.deepEqual(item, {key:'link', x:30, y:0, w:20, h:10})
    assert.equal(side.items.at(-1), item)
  })

  it('stacks a clicked widget below others when a row is full', () => {
    const side = {w:32, h:64, items:[fx.battery()]}

    const item = model().place(side, 'link')

    assert.deepEqual([item.x, item.y], [0, 10])
  })

  it('ignores animations when looking for a free spot', () => {
    const side = {w:68, h:160, items:[fx.animation({w:68, h:160})]}

    const item = model().place(side, 'link')

    assert.deepEqual([item.x, item.y], [0, 0])
  })

  it('leaves a clicked widget at the origin when no free spot exists', () => {
    const side = {w:30, h:16, items:[fx.battery({y:3})]}

    const item = model().place(side, 'link')

    assert.deepEqual([item.x, item.y], [0, 0])
  })

  it('centres a dropped widget on the drop point', () => {
    const side = {w:68, h:160, items:[]}

    const item = model().place(side, 'link', {x:30, y:50})

    assert.deepEqual([item.x, item.y], [20, 45])
  })

  it('clamps a dropped widget inside the display', () => {
    const side = {w:68, h:160, items:[]}

    const item = model().place(side, 'link', {x:200, y:-20})

    assert.deepEqual([item.x, item.y], [48, 0])
  })

  it('moves an existing widget to the drop point instead of adding it again', () => {
    const link = {key:'link', x:0, y:0, w:20, h:10}
    const side = {w:68, h:160, items:[link]}

    const item = model().place(side, 'link', {x:34, y:80})

    assert.equal(item, link)
    assert.equal(side.items.length, 1)
    assert.deepEqual([item.x, item.y], [24, 75])
  })

  it('returns an existing widget unchanged when clicked again', () => {
    const link = {key:'link', x:5, y:6, w:20, h:10}
    const side = {w:68, h:160, items:[link]}

    const item = model().place(side, 'link')

    assert.deepEqual(item, {key:'link', x:5, y:6, w:20, h:10})
  })

  it('adds a first effect as an animation filling the display', () => {
    const side = {w:68, h:160, items:[]}

    const item = model().place(side, 'saturn')

    assert.deepEqual(item, fx.animation({key:'saturn', w:68, h:160}))
  })

  it('replaces the key of the existing animation but keeps its bounds and settings', () => {
    const current = fx.animation({x:4, y:5, w:40, h:50, ms:200, flip:true})
    const side = {w:68, h:160, items:[current]}

    const item = model().place(side, 'saturn')

    assert.equal(item, current)
    assert.deepEqual(item, fx.animation({key:'saturn', x:4, y:5, w:40, h:50, ms:200, flip:true}))
    assert.equal(side.items.length, 1)
  })

  it('gives a new styled widget its default style', () => {
    const side = {w:68, h:160, items:[]}

    const item = model().place(side, 'layer')

    assert.deepEqual(item, fx.layer())
  })

  it('replaces an image with an effect, keeping its bounds and dropping its bits', () => {
    const current = fx.image({x:4, y:5, ms:300})
    const side = {w:68, h:160, items:[current]}

    const item = model().place(side, 'saturn')

    assert.equal(item, current)
    assert.deepEqual(item, fx.animation({key:'saturn', x:4, y:5, w:8, h:8, ms:300}))
  })

  it('returns null and adds nothing when the widget is larger than the display', () => {
    const side = {w:16, h:160, items:[]}

    const item = model().place(side, 'battery')

    assert.equal(item, null)
    assert.deepEqual(side.items, [])
  })
})

describe('place with an image', () => {
  const square = {w:8, h:8, bits:fx.squareBits}

  it('adds an image to an empty slot, centred on the display', () => {
    const side = {w:68, h:160, items:[fx.link()]}

    const item = model().place(side, IMAGE, undefined, square)

    assert.deepEqual(item, fx.image({x:30, y:76}))
    assert.equal(side.items.at(-1), item)
  })

  it('centres an image on the drop point, inside the display', () => {
    const side = {w:68, h:160, items:[]}

    const item = model().place(side, IMAGE, {x:66, y:10}, square)

    assert.deepEqual([item.x, item.y], [60, 6])
  })

  it('replaces the animation with an image centred on its bounds, keeping its settings', () => {
    const current = fx.animation({x:10, y:20, w:40, h:60, ms:200, flip:true, invert:true})
    const side = {w:68, h:160, items:[current]}

    const item = model().place(side, IMAGE, undefined, square)

    assert.equal(item, current)
    assert.deepEqual(item, fx.image({x:26, y:46, ms:200, flip:true, invert:true}))
    assert.equal(side.items.length, 1)
  })

  it('replaces an image with another image and its size', () => {
    const side = {w:68, h:160, items:[fx.image()]}
    const bits = emptyBits(16, 8)

    const item = model().place(side, IMAGE, {x:8, y:4}, {w:16, h:8, bits})

    assert.deepEqual(item, fx.image({w:16, h:8, bits}))
    assert.equal(side.items.length, 1)
  })

  const rejected = {
    'without image data': undefined,
    'with invalid bits': {w:8, h:8, bits:'xyz'},
    'narrower than 8 px': {w:4, h:8, bits:emptyBits(4, 8)},
    'wider than the display': {w:69, h:8, bits:emptyBits(69, 8)},
    'taller than the display': {w:8, h:161, bits:emptyBits(8, 161)},
  }
  for (const [name, image] of Object.entries(rejected)) {
    it(`returns null and changes nothing for an image ${name}`, () => {
      const side = {w:68, h:160, items:[fx.animation()]}

      const item = model().place(side, IMAGE, undefined, image)

      assert.equal(item, null)
      assert.deepEqual(side.items, [fx.animation()])
    })
  }
})

describe('setStyle', () => {
  it('switches a widget to another style and takes its size', () => {
    const side = {w:68, h:160, items:[fx.battery({x:2, y:3})]}

    const changed = model().setStyle(side, 'battery', 'icon')

    assert.equal(changed, true)
    assert.deepEqual(side.items[0], fx.battery({x:2, y:3, style:'icon', w:16}))
  })

  it('moves a restyled widget back inside the display', () => {
    const side = {w:68, h:160, items:[fx.layer({x:40, y:144})]}

    model().setStyle(side, 'layer', 'dots')

    assert.deepEqual([side.items[0].x, side.items[0].y], [40, 120])
  })

  it('switches back to the default style', () => {
    const side = {w:68, h:160, items:[fx.battery({style:'icon', w:16})]}

    model().setStyle(side, 'battery', 'percent')

    assert.deepEqual(side.items[0], fx.battery())
  })

  const refused = {
    'the widget is not on the side': ['layer', 'dots', [fx.battery()]],
    'the style is unknown': ['battery', 'bar', [fx.battery()]],
    'the widget has no styles': ['link', 'icon', [fx.link()]],
    'the key is not a widget': ['helix', 'icon', [fx.animation()]],
    'the style is wider than the display': ['layer', 'name', [fx.layer()]],
    'the style is taller than the display': ['layer', 'dots', [fx.layer()]],
  }
  for (const [name, [key, style, items]] of Object.entries(refused)) {
    it(`returns false and changes nothing when ${name}`, () => {
      const side = {w:32, h:32, items:structuredClone(items)}

      const changed = model().setStyle(side, key, style)

      assert.equal(changed, false)
      assert.deepEqual(side.items, items)
    })
  }
})

describe('validRepo', () => {
  const accepted = ['a/b', 'manna-harbour/miryoku_zmk', 'A1-b/.github', 'x/...', 'a'.repeat(39) + '/b', 'a/' + 'b'.repeat(100)]
  for (const repo of accepted) it(`accepts ${repo}`, () => assert.equal(validRepo(repo), true))

  const rejected = {
    'a non-string': 42, 'an empty string': '', 'an owner without name': 'someone', 'an empty owner': '/b',
    'an empty name': 'a/', 'a nested path': 'a/b/c', 'an owner starting with a dash': '-a/b',
    'an owner of 40 characters': 'a'.repeat(40) + '/b', 'a name of 101 characters': 'a/' + 'b'.repeat(101),
    'an underscore in the owner': 'a_b/c', 'the name .': 'a/.', 'the name ..': 'a/..', 'a newline': 'a/b\nc',
    'a trailing newline': 'a/b\n', 'a double quote': 'a/b"', 'a single quote': "a/b'", 'a space': 'a/b c',
    'a backslash': 'a\\b/c', 'a URL': 'https://github.com/a/b',
  }
  for (const [name, repo] of Object.entries(rejected)) it(`rejects ${name}`, () => assert.equal(validRepo(repo), false))
})

describe('validRevision', () => {
  const accepted = ['main', 'v0.3', 'feature/display-v2', '559aa4beae75cb3206ab411b7da2adb9665c6896', 'r'.repeat(100), 'a.b_c']
  for (const revision of accepted) it(`accepts ${revision}`, () => assert.equal(validRevision(revision), true))

  const rejected = {
    'a non-string': null, 'an empty string': '', '101 characters': 'r'.repeat(101), 'two dots': 'a..b',
    'a leading dash': '-main', 'a leading slash': '/main', 'a space': 'my branch', 'a newline': 'main\nx',
    'a trailing newline': 'main\n', 'a double quote': 'main"', 'a backslash': 'a\\b', 'a colon': 'a:b', 'a tilde': 'main~1',
  }
  for (const [name, revision] of Object.entries(rejected)) {
    it(`rejects ${name}`, () => assert.equal(validRevision(revision), false))
  }
})

describe('validKeymapPath', () => {
  const accepted = ['corne.keymap', 'config/corne.keymap', 'a/b-c/d_e.f.keymap', 'p'.repeat(193) + '.keymap']
  for (const path of accepted) it(`accepts ${path}`, () => assert.equal(validKeymapPath(path), true))

  const rejected = {
    'a non-string': undefined, 'an empty string': '', 'another extension': 'config/corne.dtsi',
    '201 characters': 'p'.repeat(194) + '.keymap', 'a leading slash': '/config/corne.keymap',
    'an empty segment': 'config//corne.keymap', 'a . segment': './corne.keymap', 'a .. segment': 'config/../corne.keymap',
    'a leading ..': '../corne.keymap', 'a trailing slash': 'corne.keymap/', 'a backslash': 'config\\corne.keymap',
    'a space': 'my config/corne.keymap', 'a double quote': 'a".keymap', 'a newline': 'a\n.keymap',
    'a trailing newline': 'corne.keymap\n',
  }
  for (const [name, path] of Object.entries(rejected)) {
    it(`rejects ${name}`, () => assert.equal(validKeymapPath(path), false))
  }
})

describe('keymapProblem', () => {
  const accepted = {'an empty text': '', 'a keymap with tabs and CRLF line ends': '/ {\r\n\tkeymap {};\r\n};\r\n',
    'text at the limit': 'x'.repeat(keymapLimit), 'accented text at the limit': 'é'.repeat(keymapLimit / 2)}
  for (const [what, text] of Object.entries(accepted)) {
    it(`accepts ${what}`, () => assert.equal(keymapProblem(text), ''))
  }

  it('rejects a non-string', () => assert.equal(keymapProblem(undefined), 'A keymap must be text.'))

  it('measures the size in UTF-8 bytes and reports it in KiB', () => {
    assert.equal(keymapProblem('é'.repeat(keymapLimit / 2 + 1)), 'Keymaps up to 64 KiB only: this one is 65 KiB.')
  })

  const binary = {'a NUL': 'a\0b', 'a backspace': 'a\bb', 'a vertical tab': 'a\vb', 'a form feed': 'a\fb',
    'an escape': 'a\x1bb', 'U+001F': 'a\x1fb'}
  for (const [what, text] of Object.entries(binary)) {
    it(`rejects text with ${what} as binary`, () =>
      assert.equal(keymapProblem(text), 'This is not a text file: a .keymap file is plain text.'))
  }

  for (const hidden of ['\u202e', '\u202a', '\u2066', '\u2069']) {
    it(`rejects text with the direction character U+${hidden.codePointAt(0).toString(16).toUpperCase()}`, () =>
      assert.match(keymapProblem('&kp A' + hidden + 'B'), /hidden text-direction characters/))
  }
})
