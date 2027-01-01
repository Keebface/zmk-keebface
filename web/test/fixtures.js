// Small inline fixtures with the shape of wasm/widgets.json, wasm/effects.json and hardware.json.
// Fresh copies per call keep tests independent.

export const widgets = () => ({
  link: {id:0, name:'Connection', w:20, h:10, central:false},
  battery: {id:1, name:'Battery', w:30, h:10, central:false,
    styles:[{id:'percent', name:'Percentage', w:30, h:10}, {id:'icon', name:'Icon', w:16, h:10}]},
  graph: {id:2, name:'WPM graph', w:28, h:24, central:true},
  wpm: {id:3, name:'WPM', w:28, h:24, central:true},
  layer: {id:4, name:'Layer', w:28, h:16, central:true, styles:[{id:'number', name:'Number', w:28, h:16},
    {id:'dots', name:'Dots', w:8, h:40}, {id:'name', name:'Name', w:40, h:12}]},
  mods: {id:5, name:'Modifiers', w:28, h:16, central:true},
})

export const effects = () => ({helix:'Helix', saturn:'Saturn', moon:'Moon'})

export const hardware = () => ({
  zmk: '0123456789abcdef0123456789abcdef01234567',
  module: {name:'zmk-peripheral-animations', owner:'example', revision:'main'},
  miryoku: {revision:'abc123'},
  keyboards: [
    {id:'corne', name:'Corne', mapping:'42/corne', verified:true},
    {id:'corne5', name:'Corne 5', shield:'corne', mapping:'42/corne', verified:true},
    {id:'lily58', name:'Lily58', mapping:'58/lily58'},
  ],
  controllers: [
    {id:'nice_nano_v2', board:'nice_nano//zmk', name:'nice!nano v2', verified:true},
    {id:'nice_nano', board:'nice_nano@1.0.0//zmk', name:'nice!nano v1'},
  ],
  displays: {
    'nice!view': {shields:['nice_view_adapter','nice_view'], conf:['CONFIG_NICE_VIEW_WIDGET_STATUS=n']},
    OLED: {shields:[], conf:[]},
  },
})

export const noMiryoku = () => ({alphas:'', extra:'', tap:'', nav:'', clipboard:'', layers:''})
export const noFork = () => ({repo:'', revision:''})
export const noRemote = () => ({repo:'', revision:'', path:''})
export const remote = (overrides = {}) =>
  ({repo:'someone/zmk-config', revision:'main', path:'config/corne.keymap', ...overrides})

export const build = (overrides = {}) => ({keyboard:'corne', controller:'nice_nano_v2', keymap:'default',
  miryoku:noMiryoku(), fork:noFork(), remote:noRemote(), ownKeymap:'', live:false, studio:false, ...overrides})

export const animation = (overrides = {}) =>
  ({key:'helix', x:0, y:0, w:20, h:20, ms:125, flip:false, invert:false, ...overrides})

/** An 8x8 hollow square. */
export const squareBits = 'ff818181818181ff'

export const image = (overrides = {}) =>
  ({key:'image', x:0, y:0, w:8, h:8, ms:125, flip:false, invert:false, bits:squareBits, ...overrides})

export const battery = (overrides = {}) => ({key:'battery', x:0, y:0, w:30, h:10, style:'percent', ...overrides})
export const layer = (overrides = {}) => ({key:'layer', x:0, y:0, w:28, h:16, style:'number', ...overrides})
export const link = (overrides = {}) => ({key:'link', x:0, y:0, w:20, h:10, ...overrides})

/** A valid version 2 document with two nice!view sides and no items unless given. */
export const design = ({left = [], right = [], ...overrides} = {}) => ({
  version: 2,
  name: 'Test',
  central: 0,
  sides: [{w:68, h:160, invert:false, items:left}, {w:68, h:160, invert:false, items:right}],
  build: build(),
  ...overrides,
})
