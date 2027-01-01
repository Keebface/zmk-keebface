import {keymaps, miryokuOptions} from './export.js'
import {resize, validBits} from './image.js'

export const clamp = (n, min, max) => Math.min(max, Math.max(min, Math.round(n)))
export const presets = {'nice!view': [68, 160], OLED: [32, 128]}
export const displayName = ({w,h}) =>
  Object.keys(presets).find(p => presets[p][0] === w && presets[p][1] === h) || 'Custom'

/** The name without control characters (C0, DEL) and line or paragraph separators. */
export const plainName = name => name.replace(/[\x00-\x1f\x7f\u2028\u2029]/g, '')

const integer = (n,min,max) => Number.isInteger(n) && n >= min && n <= max

// Repository, revision and path end up in west.yml and in a C #include, so they are
// limited to characters that need no escaping there: no quotes, spaces, backslashes or newlines.

/** True for a GitHub repository written as owner/name. */
export const validRepo = repo => typeof repo === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/.test(repo) && !/\/\.\.?$/.test(repo)

/** True for a git branch, tag or commit. */
export const validRevision = revision => typeof revision === 'string' &&
  /^[A-Za-z0-9._/-]{1,100}$/.test(revision) && !revision.includes('..') && !/^[-/]/.test(revision)

/** True for the relative path of a .keymap file inside a repository. */
export const validKeymapPath = path => typeof path === 'string' &&
  /^[A-Za-z0-9._/-]{1,200}$/.test(path) && path.endsWith('.keymap') &&
  path.split('/').every(part => part !== '' && part !== '.' && part !== '..')

// A keymap is a few KiB; the largest ones with many layers and macros stay well under this.
// Twice the cap (JSON escapes quotes and backslashes) still fits the 256 KiB limit for opening a design.
export const keymapLimit = 65536

/**
 * Why pasted or uploaded keymap text cannot be stored, or '' when it can. The text is opaque:
 * only its size and the absence of control characters (a sign of a binary file) are checked.
 */
export function keymapProblem(text) {
  if (typeof text !== 'string') return 'A keymap must be text.'
  const bytes = new TextEncoder().encode(text).length
  if (bytes > keymapLimit) return 'Keymaps up to 64 KiB only: this one is ' + Math.ceil(bytes / 1024) + ' KiB.'
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) return 'This is not a text file: a .keymap file is plain text.'
  // They reorder text on screen, so that a keymap could read differently from what it does.
  if (/[\u202a-\u202e\u2066-\u2069]/.test(text)) return 'This keymap has hidden text-direction characters: remove them first.'
  return ''
}

/** The animation slot holds an effect, or a still image under this reserved key. */
/** The design as written to a file: a pasted keymap can hold private macros, so it only
 *  travels while it is the keymap in use. The editor's own storage keeps it either way. */
export const shareable = doc => doc.build.keymap === 'own' ? doc : {...doc, build:{...doc.build, ownKeymap:''}}

export const IMAGE = 'image'

export function editorModel(widgets, effects, hardware) {
  function element(key, x, y, w, h) {
    const widget = widgets[key]
    if (!widget) return {key, x, y, w, h, ms:125, flip:false, invert:false}
    const style = widget.styles?.[0]
    return style ? {key, x, y, w:style.w, h:style.h, style:style.id} : {key, x, y, w:widget.w, h:widget.h}
  }

  function initial() {
    const side = items => ({w:68, h:160, invert:false, items:[...items, element('battery',33,4), element('link',5,2)]})
    const miryoku = Object.fromEntries(Object.keys(miryokuOptions).map(k => [k, '']))
    return {version:2, name:'Corne setup', central:0, sides:[
      side([element('helix',6,25,56,70), element('graph',4,106), element('wpm',36,105),
            element('layer',3,139), element('mods',35,140)]),
      side([element('saturn',2,27,64,126)])
    ], build:{keyboard:'corne', controller:'nice_nano_v2', keymap:'default', miryoku,
      fork:{repo:'', revision:''}, remote:{repo:'', revision:'', path:''}, ownKeymap:'', live:false, studio:false}}
  }

  function validBuild(build, check) {
    const known = (list, id) => hardware[list].some(entry => entry.id === id)
    const object = value => value !== null && typeof value === 'object'
    check(object(build) && known('keyboards', build.keyboard) &&
      known('controllers', build.controller) && typeof build.keymap === 'string' &&
      Object.hasOwn(keymaps, build.keymap) && object(build.miryoku) && object(build.fork) && object(build.remote))
    const miryoku = Object.fromEntries(Object.entries(miryokuOptions).map(([k, {values}]) => {
      const value = Object.hasOwn(build.miryoku, k) ? build.miryoku[k] : undefined
      check(value === '' || values.includes(value))
      return [k, value]
    }))
    // An empty fork means upstream Miryoku at the revision pinned in hardware.json.
    const fork = {repo:build.fork.repo, revision:build.fork.revision}
    check(fork.repo === '' ? fork.revision === '' : validRepo(fork.repo) && validRevision(fork.revision))
    // The repository keymap fields may stay empty, or keep their input, while another keymap is chosen.
    const remote = {repo:build.remote.repo, revision:build.remote.revision, path:build.remote.path}
    const field = (value, valid) => valid(value) || (build.keymap !== 'repo' && value === '')
    check(field(remote.repo, validRepo) && field(remote.revision, validRevision) && field(remote.path, validKeymapPath))
    // Live mode is absent from designs saved before it existed: absent means off.
    check(build.live === undefined || typeof build.live === 'boolean')
    // ZMK Studio is absent from designs saved before it existed: absent means off.
    check(build.studio === undefined || typeof build.studio === 'boolean')
    // The pasted keymap is absent from designs saved before it existed, and stays while another keymap is chosen.
    check(build.ownKeymap === undefined || keymapProblem(build.ownKeymap) === '')
    return {keyboard:build.keyboard, controller:build.controller, keymap:build.keymap, miryoku, fork, remote,
      ownKeymap:build.ownKeymap ?? '', live:build.live === true, studio:build.studio === true}
  }

  function validate(doc) {
    const check = valid => { if (!valid) throw Error('Invalid or incompatible Keebface Studio design') }
    check(doc?.version === 2 && typeof doc.name === 'string' && doc.name.length <= 60 &&
      plainName(doc.name) === doc.name &&
      integer(doc.central,0,1) && Array.isArray(doc.sides) && doc.sides.length === 2)
    // `invert` (the whole display) is absent from designs saved before it existed.
    const sides = doc.sides.map(({w,h,items,invert=false}) => {
      check(integer(w,16,400) && integer(h,16,400) && typeof invert === 'boolean' && Array.isArray(items) &&
        items.length <= Object.keys(widgets).length + 1)
      const seen = new Set()
      return {w,h,invert,items:items.map(item => {
        const {key,x,y,w:width,h:height,ms,flip,invert,style,bits} = item
        check(typeof key === 'string' &&
          (Object.hasOwn(widgets,key) || Object.hasOwn(effects,key) || key === IMAGE))
        const widget = widgets[key]
        const slot = widget ? key : 'animation'
        check(!seen.has(slot))
        seen.add(slot)
        if (widget) {
          // A widget's size follows from its style, not from the file: a design saved before a
          // widget changed size or gained styles still opens, moved back inside the display.
          const size = widget.styles ? widget.styles.find(s => s.id === (style ?? widget.styles[0].id)) : style === undefined && widget
          check(size && size.w <= w && size.h <= h && integer(x,0,w) && integer(y,0,h))
          const place = {key, x:Math.min(x,w-size.w), y:Math.min(y,h-size.h), w:size.w, h:size.h}
          return widget.styles ? {...place, style:size.id} : place
        }
        check(integer(width,8,w) && integer(height,1,h) && integer(x,0,w-width) && integer(y,0,h-height))
        check(height >= 8 && integer(ms,40,1000) && typeof flip === 'boolean' && typeof invert === 'boolean')
        const animation = {key,x,y,w:width,h:height,ms,flip,invert}
        if (key !== IMAGE) return animation
        check(validBits(bits,width,height))
        return {...animation, bits}
      })}
    })
    const build = validBuild(doc.build, check)
    return {version:2,name:doc.name,central:doc.central,sides,build}
  }

  /** Scales an image down to fit a w x h display, keeping its aspect ratio as well as pixels allow. */
  function shrink(image, w, h) {
    if (image.w <= w && image.h <= h) return
    const scale = Math.min(w / image.w, h / image.h)
    const size = {w:clamp(image.w*scale,8,w), h:clamp(image.h*scale,8,h)}
    image.bits = resize(image.bits, image.w, image.h, size.w, size.h)
    Object.assign(image, size)
  }

  /**
   * Resizes a side's display to w x h. Effects scale with the display; images keep their pixel
   * size and are only scaled down when they no longer fit; widgets keep their (style) size and are
   * removed when they no longer fit. Every remaining item moves proportionally and stays inside.
   * Returns the removed widgets.
   */
  function fit(side,w,h) {
    const removed = side.items.filter(i => widgets[i.key] && (i.w > w || i.h > h))
    side.items = side.items.filter(i => !removed.includes(i))
    for (const i of side.items) {
      if (i.key === IMAGE) shrink(i, w, h)
      else if (!widgets[i.key]) {
        i.w = clamp(i.w*w/side.w,8,w)
        i.h = clamp(i.h*h/side.h,8,h)
      }
      i.x = clamp(i.x*w/side.w,0,w-i.w)
      i.y = clamp(i.y*h/side.h,0,h-i.h)
    }
    Object.assign(side,{w,h})
    return removed
  }

  /**
   * Puts an image in the side's animation slot, replacing an effect or image already there and
   * keeping its frame time, flip and invert. The image is centred on the drop point, or else on
   * the item it replaces (the display when the slot was empty). Returns null and changes nothing
   * when the image is invalid or larger than the display.
   */
  function placeImage(side, current, point, {w, h, bits} = {}) {
    if (!integer(w,8,side.w) || !integer(h,8,side.h) || !validBits(bits,w,h)) return null
    const box = current || {x:0, y:0, w:side.w, h:side.h}
    const centre = point || {x:box.x + box.w/2, y:box.y + box.h/2}
    const item = current || {ms:125, flip:false, invert:false}
    Object.assign(item, {key:IMAGE, w, h, bits,
      x:clamp(centre.x - w/2, 0, side.w - w), y:clamp(centre.y - h/2, 0, side.h - h)})
    if (!current) side.items.push(item)
    return item
  }

  /**
   * Adds a widget, effect or image to a side, or moves the one already there to `point`.
   * For key IMAGE, `image` is {w, h, bits} (see image.js). Returns the item, or null when it does not fit.
   */
  function place(side,key,point,image) {
    const isWidget = !!widgets[key]
    let item = side.items.find(i => isWidget ? i.key === key : !widgets[i.key])
    if (key === IMAGE) return placeImage(side, item, point, image)
    if (!item) {
      item = element(key,0,0,side.w,side.h)
      if (item.w > side.w || item.h > side.h) return null
      side.items.push(item)
      if (isWidget && !point) {
        const others = side.items.filter(i => i !== item && widgets[i.key])
        // Find an open spot for a click. A deliberate drop may overlap.
        search: for (let y=0;y<=side.h-item.h;y++) {
          for (let x=0;x<=side.w-item.w;x++) {
            if (others.every(i => i.x >= x+item.w || i.y >= y+item.h || i.x+i.w <= x || i.y+i.h <= y)) {
              item.x=x
              item.y=y
              break search
            }
          }
        }
      }
    }
    item.key=key
    delete item.bits
    if (point) {
      item.x=clamp(point.x-item.w/2,0,side.w-item.w)
      item.y=clamp(point.y-item.h/2,0,side.h-item.h)
    }
    return item
  }

  /**
   * Switches the widget `key` on a side to another of its styles, taking that style's size and
   * keeping the widget inside the display. Returns false and changes nothing when the widget is
   * not on the side, the style is unknown, or the style is larger than the display.
   */
  function setStyle(side, key, styleId) {
    const item = side.items.find(i => i.key === key)
    const style = widgets[key]?.styles?.find(s => s.id === styleId)
    if (!item || !style || style.w > side.w || style.h > side.h) return false
    Object.assign(item, {style:style.id, w:style.w, h:style.h})
    item.x = clamp(item.x,0,side.w-item.w)
    item.y = clamp(item.y,0,side.h-item.h)
    return true
  }

  return {initial,validate,fit,place,setStyle}
}
