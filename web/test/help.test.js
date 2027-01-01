import {describe, it} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {facts, helpSections, markup, renderHelp, renderRoutes, routes} from '../help.js'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const headerButtons = [...html.match(/<header>[\s\S]*<\/header>/)[0].matchAll(/<button id="([\w-]+)"/g)].map(m => m[1])
const items = sections => sections.flatMap(s => s.items.map(i => ({...i, section:s.id})))
const helpIds = sections => items(sections).map(i => i.section + '-' + i.id).concat(sections.map(s => s.id))

describe('help sections', () => {
  it('explains every button in the header except Help itself', () => {
    const explained = items(helpSections()).map(i => i.button).filter(Boolean)
    assert.ok(headerButtons.includes('connect') && headerButtons.includes('help'))
    assert.deepEqual(headerButtons.filter(id => id !== 'help').sort(), explained.sort())
  })

  it('has a non-empty term and text for every glossary entry', () => {
    const glossary = helpSections().find(s => s.id === 'glossary').items
    assert.ok(glossary.length >= 9)
    for (const {term, text} of glossary) {
      assert.ok(term.trim(), 'term')
      assert.ok(text.trim().length > 20, term)
    }
  })

  it('gives every item an id that is unique within its section', () => {
    for (const s of helpSections()) assert.equal(new Set(s.items.map(i => i.id)).size, s.items.length, s.id)
  })

  it('links only to help items that exist', () => {
    const ids = new Set(helpIds(helpSections()))
    const rendered = renderHelp() + renderRoutes()
    const targets = [...rendered.matchAll(/data-help="([\w-]+)"/g)].map(m => m[1])
    assert.ok(targets.length > 0)
    for (const target of targets) assert.ok(ids.has(target), target)
  })

  it('names ZMK Studio as a tool of its own, never as part of Keebface', () => {
    const entry = helpSections().find(s => s.id === 'glossary').items.find(i => i.id === 'zmk-studio')
    assert.match(entry.text, /not part of Keebface/)
  })
})

describe('renderHelp', () => {
  it('renders every section and item with an id to scroll to', () => {
    const out = renderHelp()
    for (const id of helpIds(helpSections())) assert.ok(out.includes(`id="help-${id}"`), id)
  })

  it('contains no script and no inline style or handler', () => {
    const out = renderHelp() + renderRoutes()
    assert.doesNotMatch(out, /<script/i)
    assert.doesNotMatch(out, /\sstyle=|\son\w+=/i)
  })

  it('escapes text once: no double escaping of the real texts', () => {
    const out = renderHelp()
    assert.doesNotMatch(out, /&amp;(amp|lt|gt|quot|#39);/)
    assert.match(out, /The ZMK project&#39;s own tool/)
  })

  it('escapes markup in terms, titles and texts', () => {
    const out = renderHelp([{id:'x', title:'<img src=x>', items:[{id:'y', term:'<b>', text:'<script>alert(1)</script>'}]}])
    assert.doesNotMatch(out, /<script|<img|<b><b>/)
    assert.match(out, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
    assert.match(out, /<b>&lt;b&gt;<\/b>/)
  })
})

describe('markup', () => {
  it('turns **text** into bold', () => {
    assert.equal(markup('a **b** c'), 'a <b>b</b> c')
  })

  it('links https addresses to a new tab without an opener', () => {
    assert.equal(markup('[ZMK Studio](https://zmk.studio)'),
      '<a href="https://zmk.studio" target="_blank" rel="noopener noreferrer">ZMK Studio</a>')
  })

  it('turns #section-item links into help buttons', () => {
    assert.equal(markup('[x](#glossary-uf2)'), '<button type="button" class="ask" data-help="glossary-uf2">x</button>')
  })

  it('leaves other link targets as text', () => {
    for (const text of ['[x](javascript:alert(1))', '[x](http://a.test)', '[x](https://a.test/"onclick="y)'])
      assert.doesNotMatch(markup(text), /<a |<button/, text)
  })
})

describe('routes', () => {
  it('lists the four ways in the chooser order, each with the same facts', () => {
    const list = routes()
    assert.deepEqual(list.map(r => r.id), ['ready', 'github', 'fork', 'local'])
    for (const r of list) {
      for (const k of ['name', 'what', 'who', 'needs', 'time', 'keymap']) assert.ok(r[k]?.trim(), r.id + ' ' + k)
      assert.ok(r.actions.length >= 1, r.id)
    }
  })

  it('marks only ready-made firmware as the easiest, replacing the keymap, with the primary button', () => {
    const [ready, ...rest] = routes()
    assert.equal(ready.badge, 'Easiest')
    assert.equal(ready.replaces, true)
    assert.match(ready.keymap, /^Replaced/)
    assert.deepEqual(ready.actions.map(a => a.primary), [true])
    for (const r of rest) {
      assert.ok(!r.badge && !r.replaces, r.id)
      assert.match(r.keymap, /^Kept/, r.id)
      assert.ok(r.actions.every(a => !a.primary), r.id)
    }
  })

  it('offers the export modes the chooser opens', () => {
    assert.deepEqual(routes().flatMap(r => r.actions.map(a => a.id)), ['ready', 'repo', 'add', 'fork', 'local'])
  })

  it('claims ZMK Studio only while the fact says so', () => {
    assert.match(routes({...facts, zmkStudio:true})[0].keymap, /ZMK Studio/)
    assert.doesNotMatch(routes({...facts, zmkStudio:false})[0].keymap, /ZMK Studio/)
  })

  it('takes the first local build time and the script name from the facts', () => {
    const local = routes({...facts, localFirstBuild:'about 7 minutes', localScript:'go.sh'})[3]
    assert.match(local.time, /about 7 minutes/)
    assert.match(local.what, /go\.sh/)
  })
})

describe('renderRoutes', () => {
  it('draws one card per route with its buttons, in order', () => {
    const out = renderRoutes()
    assert.equal(out.match(/<section class="route/g).length, 4)
    assert.deepEqual([...out.matchAll(/data-route="(\w+)"/g)].map(m => m[1]), ['ready', 'repo', 'add', 'fork', 'local'])
    assert.equal(out.match(/class="primary"/g).length, 1)
  })

  it('shows the facts before the buttons in every card', () => {
    for (const card of renderRoutes().split('<section').slice(1))
      assert.ok(card.indexOf('Your keymap') < card.indexOf('data-route'))
  })

  it('marks the keymap trade-off of each card', () => {
    const out = renderRoutes()
    assert.equal(out.match(/fact replaces/g).length, 1)
    assert.equal(out.match(/fact keeps/g).length, 3)
  })

  it('draws the icon it is given in each button', () => {
    const out = renderRoutes(routes(), name => `<i data-i="${name}"></i>`)
    assert.equal(out.match(/<i data-i="\w+"><\/i>/g).length, 5)
  })
})

describe('markup code', () => {
  it('turns `text` into code', () => {
    assert.equal(markup('run `a.sh`'), 'run <code>a.sh</code>')
  })
})
