import {clamp,displayName,presets,editorModel,IMAGE,plainName,validRepo,validRevision,validKeymapPath,keymapLimit,keymapProblem,shareable} from './model.js'
import {paint,prepare} from './render.js'
import {icon} from './icons.js'
import {exporter,keymaps,miryokuOptions} from './export.js'
import {zip} from './zip.js'
import {snap} from './snap.js'
import {typingMeter,counts,modifierBits} from './typing.js'
import {resize} from './image.js'
import {halfModel,halfSvg,keyForCode} from './keyboard.js'
import {drawBits,uploadDialog,drawDialog} from './paint.js'
import {capacity,connectError,connectedHalves,decodeDesign,encodeDesign,link,mismatch,pusher,serialTransport,usbFilter} from './live.js'
import {bootloaderInfo,fetchFirmware,fileName,loadManifest,match,prebuiltKeymaps} from './flash.js'
import {facts,helpSections,renderHelp,renderRoutes,routes} from './help.js'

const $ = id => document.getElementById(id)
const all = selector => [...document.querySelectorAll(selector)]
const storageKey='zmk-display-designer-v2'
const viewKey='zmk-display-designer-keyboard-view'
const names=['Left','Right']
// Both displays are monochrome: white pixels on black, as on the keyboard.
const inks=['#f5f5f5','#f5f5f5']
const miryokuLayers=['Base','Extra','Tap','Button','Nav','Mouse','Media','Num','Sym','Fun']
const json = async path => (await fetch(path)).json()
const [widgets,effects,hardware,groups,stills,layouts]=await Promise.all(['./wasm/widgets.json','./wasm/effects.json',
  './hardware.json','./groups.json','./stills.json','./layouts.json'].map(json)).catch(fail)
const effectIds=(await json('./wasm/live.json').catch(fail)).effects
await prepare(effects).catch(fail)
function fail(error) {
  $('toast').textContent='Renderer unavailable. Run scripts/build-web.py and serve the web folder over HTTP.'
  $('toast').showPopover()
  throw error
}
const {initial,validate,fit,place,setStyle}=editorModel(widgets,effects,hardware)
const {files,warnings,shield,additions}=exporter(widgets,hardware)
const title = key => key===IMAGE ? 'Image' : widgets[key]?.name || effects[key]
const order = item => widgets[item.key]?.id ?? -1
const find = (list,id) => hardware[list].find(e=>e.id===id)
const history=[], future=[]
let doc=initial(), active=1, key='saturn', tab='effects', zoom=0, grid=false, drag=null, snapping=true
let keyboardView=true, halves=[null,null], shownSize=''
let playing=!matchMedia('(prefers-reduced-motion: reduce)').matches, time=0
let simulation={wpm:72,layer:2,battery:86,profile:2,mods:3,link:1,auto:true,typing:true}
const meter=typingMeter({now:()=>performance.now()})
let held=0
let timeout
function toast(message) {
  clearTimeout(timeout)
  $('toast').textContent=message
  // A popover re-shown after a dialog opens stacks above the dialog's backdrop.
  $('toast').hidePopover()
  $('toast').showPopover()
  timeout=setTimeout(()=>$('toast').hidePopover(),3600)
}
let firstVisit=false
try {
  // The keyboard around the displays is shown unless it was switched off.
  keyboardView=localStorage.getItem(viewKey)!=='0'
  const local=localStorage.getItem(storageKey)
  firstVisit=!local
  if (local) doc=validate(JSON.parse(local))
} catch { toast('Local design unavailable. Open a saved design to restore it.') }

function side() { return doc.sides[active] }
function current() { return side().items.find(i=>i.key===key) }
function remote(i,n=active) { return n!==doc.central && widgets[i.key]?.central }
function persist() {
  try {
    localStorage.setItem(storageKey,JSON.stringify(doc))
    $('saved').textContent='Autosaved'
  } catch { $('saved').textContent='Save to file' }
}
function commit(before) {
  if (JSON.stringify(doc)!==JSON.stringify(before)) {
    history.push(before)
    if (history.length>80) history.shift()
    future.length=0
    persist()
  }
  refresh()
}
function change(action) {
  const before=structuredClone(doc)
  action()
  commit(before)
}
function restore(from,to) {
  if (from.length) {
    to.push(doc)
    doc=from.pop()
    persist()
    refresh()
  }
}
// Live typing replaces the simulated speed and modifiers until the meter goes idle.
const live = () => simulation.typing && !meter.idle(performance.now())
function speed(t) {
  if (live()) return meter.wpm(performance.now())
  return simulation.auto ? Math.round(simulation.wpm*(.83+.24*Math.sin(t/830)+.16*Math.sin(t/297))) : simulation.wpm
}
function signal(id,t) {
  if (id==='profile') return simulation.profile-1
  if (id==='mods' && live()) return held
  // 'wpm' is also a simulation field (the base speed), so it must not shadow the moving value.
  return id==='wpm' ? speed(t) : simulation[id] ?? speed(t)
}
const miryoku = () => doc.build.keymap==='miryoku'
const layerName = n => miryoku() && miryokuLayers[n] || 'Layer '+n
// The layer widget's dots style needs the layer count; it is not part of the design.
const painted = item => item.key==='layer' ? {...item,layers:miryoku()?10:4} : item
function device(n) {
  return `<div id="device${n}" class="device ${n?'right':''}">
    <button class="device-title" id="select${n}">${names[n]} <small id="role${n}"></small></button>
    <div class="frame"><div class="screen" id="screen${n}" aria-label="${names[n]} display">
      <canvas id="canvas${n}"></canvas><div class="grid" hidden></div></div></div>
    <button class="preset" id="preset${n}" title="Configure ${names[n]} display"></button>
  </div>`
}
$('pair').innerHTML=device(0)+device(1)
for (const el of all('[data-icon]')) {
  el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon))
  if (el.title) el.setAttribute('aria-label',el.title)
}

function scale() {
  const stage=$('stage')
  const compact=innerWidth<=530
  const gap=parseFloat(getComputedStyle($('pair')).gap)
  const [a,b]=doc.sides
  const models=keyboardView ? doc.sides.map((s,n)=>halfModel(layouts,doc.build.keyboard,n,{w:s.w,h:s.h,name:displayName(s)})) : [null,null]
  halves=models.every(Boolean) ? models : [null,null]
  let fitScale
  if (halves[0]) {
    // Keyboard view: the halves are drawn at real size, measured here in display pixels.
    const size=halves.map(m=>[m.width/m.pitch,m.height/m.pitch])
    fitScale=Math.min((stage.clientWidth-gap-64)/(size[0][0]+size[1][0]),(stage.clientHeight-150)/Math.max(size[0][1],size[1][1]))
  } else {
    const width=stage.clientWidth-gap-(compact ? 64 : 100)
    const height=stage.clientHeight-(compact ? 132 : 166)
    fitScale=Math.min(height/Math.max(a.h,b.h),width/(a.w+b.w),(width-(compact?132:166))/Math.max(a.w,b.w))
  }
  const factor=zoom || Math.max(.15,Math.floor(fitScale*100)/100)
  $('zoom').textContent=zoom?Math.round(factor*100)+'%':'Fit'
  $('zoom').dataset.scale=factor
  $('kbview').setAttribute('aria-pressed',keyboardView)
  $('kbnote').hidden=!keyboardView || !!halves[0] && !halves[0].approximate
  $('kbnote').textContent=halves[0] ? 'Controller and display positions are approximate for this keyboard.'
    : 'No keyboard outline for the '+find('keyboards',doc.build.keyboard).name+' yet: showing the displays only.'
  doc.sides.forEach(({w,h},n)=>{
    const el=$('screen'+n), frame=el.parentElement, m=halves[n]
    el.style.width=Math.round(w*factor)+'px'
    el.style.height=Math.round(h*factor)+'px'
    el.style.setProperty('--px',factor+'px')
    el.dataset.w=w+' px'
    el.dataset.h=h+' px'
    el.querySelector('.grid').hidden=!grid
    $('device'+n).classList.toggle('kb',!!m)
    $('device'+n).classList.toggle('no-dims',!!m)
    const token=m ? [doc.build.keyboard,w,h].join() : ''
    if (frame.dataset.kb!==token) {
      frame.querySelector('.kb-half')?.remove()
      if (m) frame.insertAdjacentHTML('afterbegin',halfSvg(m,n))
      frame.dataset.kb=token
    }
    // Millimetres to CSS pixels: a display pixel is `factor` CSS px and `pitch` mm.
    const mm=m ? factor/m.pitch : 0
    Object.assign(frame.style,m ? {width:m.width*mm+'px',height:m.height*mm+'px'} : {width:'',height:''})
    Object.assign(el.style,m ? {left:m.slot.x*mm+'px',top:m.slot.y*mm+'px'} : {left:'',top:''})
  })
}

const sources=[new Map(),new Map()]
function draw() {
  const layerLabel=layerName(simulation.layer)
  doc.sides.forEach(({w,h,items,invert},n)=>{
    const target=$('canvas'+n)
    if (target.width!==w || target.height!==h) {target.width=w;target.height=h}
    const ctx=target.getContext('2d')
    ctx.clearRect(0,0,w,h)
    for (const i of [...items].sort((a,b)=>order(a)-order(b))) {
      const id=widgets[i.key] ? i.key : i.key===IMAGE ? IMAGE : 'effect'
      if (!sources[n].has(id)) sources[n].set(id,document.createElement('canvas'))
      const canvas=sources[n].get(id)
      if (i.key===IMAGE) drawBits(canvas,i,inks[n])
      else paint(canvas,painted(i),time,inks[n],widgets[i.key],signal(i.key,time),layerLabel)
      ctx.fillStyle=i.invert ? inks[n] : '#000'
      if (!i.invert) ctx.fillRect(i.x,i.y,i.w,i.h)
      ctx.drawImage(canvas,i.x,i.y)
    }
    if (invert) {
      // Swaps black and white; the transparent background becomes white.
      ctx.globalCompositeOperation='difference'
      ctx.fillStyle='#fff'
      ctx.fillRect(0,0,w,h)
      ctx.globalCompositeOperation='source-over'
    }
  })
  $('signals').textContent=speed(time)+' WPM  ·  L'+simulation.layer+'  ·  '+simulation.battery+'%'
  $('source').textContent=live() ? 'live' : 'simulated'
  $('source').classList.toggle('ok',live())
}

function bounds(box,i,s) {
  Object.assign(box.style,{left:i.x/s.w*100+'%',top:i.y/s.h*100+'%',width:i.w/s.w*100+'%',height:i.h/s.h*100+'%'})
}
function guides(screen,list,s) {
  screen.querySelectorAll('.guide').forEach(g=>g.remove())
  for (const {axis,at,from,to} of list) {
    const line=document.createElement('div')
    const [pos,len,cross,crossLen]=axis==='x' ? ['left','w','top','h'] : ['top','h','left','w']
    line.className='guide '+(axis==='x'?'v':'h')
    Object.assign(line.style,{[pos]:at/s[len]*100+'%',[cross]:from/s[crossLen]*100+'%',
      [axis==='x'?'height':'width']:(to-from)/s[crossLen]*100+'%'})
    screen.append(line)
  }
}
function boxes() {
  all('.box').forEach(el=>el.remove())
  doc.sides.forEach((s,n)=>{
    const device=$('device'+n)
    device.classList.toggle('active',n===active)
    $('role'+n).textContent=n===doc.central?'Central':'Peripheral'
    $('preset'+n).innerHTML=displayName(s)+' · '+s.w+'×'+s.h+icon('down',14)
    for (const item of [...s.items].sort((a,b)=>order(a)-order(b))) {
      const box=document.createElement('div')
      box.className='box'
      box.dataset.key=item.key
      box.title=title(item.key)
      bounds(box,item,s)
      if (n===active && item===current()) {
        box.classList.add('selected')
        if (!widgets[item.key] && item.key!==IMAGE) {
          for (const dir of ['nw','ne','sw','se']) {
            const handle=document.createElement('span')
            handle.className='handle'
            handle.dataset.dir=dir
            handle.style.cssText='cursor:'+dir+'-resize;top:'+(dir[0]==='n'?0:100)+'%;left:'+(dir[1]==='w'?0:100)+'%'
            box.append(handle)
          }
        }
      }
      $('screen'+n).append(box)
    }
  })
}
function select(n,id) {
  active=n
  key=id ?? side().items.find(i=>!widgets[i.key])?.key ?? side().items[0]?.key
  refresh()
}
function add(n,id,point) {
  change(()=>{
    const item=place(doc.sides[n],id,point)
    if (!item) return toast('This widget needs a larger display.')
    active=n
    key=id
  })
}
function addImage(n,image,point) {
  change(()=>{
    if (!place(doc.sides[n],IMAGE,point,image)) return toast('This image does not fit the display.')
    active=n
    key=IMAGE
  })
}
/** A gallery image for a display: its stored size when there is one, else the nearest size scaled to fit. */
function still(entry,{w,h}) {
  if (entry.sizes[w+'x'+h]) return {w,h,bits:entry.sizes[w+'x'+h]}
  const [[sw,sh],bits]=Object.entries(entry.sizes).map(([k,b])=>[k.split('x').map(Number),b])
    .sort(([[aw,ah]],[[bw,bh]])=>Math.abs(aw-w)+Math.abs(ah-h)-Math.abs(bw-w)-Math.abs(bh-h))[0]
  const f=Math.min(w/sw,h/sh), size={w:clamp(sw*f,8,w),h:clamp(sh*f,8,h)}
  return {...size,bits:resize(bits,sw,sh,size.w,size.h)}
}
const stillOf = id => id.startsWith('still:') && stills.find(s=>'still:'+s.id===id)
const actions = {upload:['Upload image','upload',()=>upload(active)],draw:['Draw your own','pen',()=>drawing(active)]}
const cardLabel = id => stillOf(id)?.name || actions[id]?.[0] || title(id)
function upload(n) {
  uploadDialog(dialog,{max:doc.sides[n],ink:inks[n],toast},image=>addImage(n,image))
}
function drawing(n,item) {
  const s=doc.sides[n]
  drawDialog(dialog,{...(item || {w:s.w,h:s.h,bits:null}),max:s,ink:inks[n],heading:item?'Edit image':'Draw your own'},
    image=>addImage(n,image))
}
function card(id,index) {
  const button=document.createElement('button')
  button.className='card'
  button.dataset.key=id
  if (actions[id]) {
    const [text,name,run]=actions[id]
    button.classList.add('action')
    button.innerHTML=icon(name,28)
    button.append(text)
    button.onclick=run
    return button
  }
  button.draggable=true
  button.ondragstart=e=>e.dataTransfer.setData('application/x-zmk-display-designer',id)
  const preview=document.createElement('canvas')
  const ink=index%2 ? '#91dafa' : '#d6afff'
  const entry=stillOf(id)
  if (entry) {
    const image=still(entry,side())
    drawBits(preview,image,ink)
    const factor=Math.min(80/image.h,96/image.w)
    preview.style.width=image.w*factor+'px'
    preview.style.height=image.h*factor+'px'
    button.onclick=()=>addImage(active,still(entry,side()))
  } else {
    const info=widgets[id]
    const item={key:id,w:info?.w||48,h:info?.h||48,ms:125,invert:false,flip:false}
    const factor=info ? Math.min(2.5,72/item.w) : 1.25
    preview.style.width=item.w*factor+'px'
    preview.style.height=item.h*factor+'px'
    const thumb=t=>paint(preview,painted(item),t,ink,info,signal(id,t),layerName(simulation.layer))
    if (id==='graph') for(let i=1;i<=16;i++) thumb(i*500)
    thumb(0)
    button.onpointerenter=()=>hover=thumb
    button.onpointerleave=()=>hover=null
    button.onclick=()=>add(active,id)
  }
  button.append(preview,document.createTextNode(cardLabel(id)))
  return button
}
function library() {
  const list=$('catalog'), query=$('search').value.toLowerCase().trim()
  list.replaceChildren()
  $('search').placeholder='Search '+{effects:'animations',widgets:'widgets',images:'images'}[tab]
  for (const t of ['effects','widgets','images']) $(t).setAttribute('aria-pressed',tab===t)
  shownSize=side().w+'x'+side().h
  const grouped=new Set(groups.flatMap(g=>g.effects))
  const sections={
    effects:[...groups.map(g=>[g.name,g.effects.filter(k=>effects[k])]),['Other',Object.keys(effects).filter(k=>!grouped.has(k))]],
    widgets:[['',Object.keys(widgets)]],
    images:[['Gallery',stills.map(s=>'still:'+s.id)],['Your own',Object.keys(actions)]],
  }[tab]
  let index=0
  for (const [name,ids] of sections) {
    const shown=ids.filter(id=>cardLabel(id).toLowerCase().includes(query))
    if (!shown.length) continue
    if (name) {
      const head=document.createElement('div'), count=document.createElement('small')
      head.className='group-title'
      count.textContent=shown.length
      head.append(name+' ',count)
      list.append(head)
    }
    for (const id of shown) list.append(card(id,index++))
  }
  if (!list.children.length) list.textContent='No matches'
  mark()
}
function mark() {
  for (const card of all('.card')) {
    const id=card.dataset.key
    card.setAttribute('aria-pressed',id===key)
    card.title=actions[id] ? actions[id][0]+' for '+names[active] : widgets[id] ? 'Add or select on '+names[active]
      : stillOf(id) ? 'Set image on '+names[active] : 'Set animation on '+names[active]
  }
}

let fieldMove=null
function inspect() {
  const i=current()
  const fx=i&&!widgets[key], img=key===IMAGE, styles=widgets[key]?.styles
  $('props').innerHTML=i?`
    <div class="heading"><span class="thumb">${icon(img?'image':fx?'effect':key,24)}</span>
      <div><b id="prop-title"></b><div class="mini">${names[active]} · ${img?'Image':fx?'Animation':'Widget'}</div></div>
      <span class="spacer"></span><button class="plain danger" id="remove" title="Remove" aria-label="Remove">${icon('trash')}</button>
    </div>
    ${remote(i)?'<div class="warn">Needs data from the central half. Firmware shows dashes until sync is available.</div>':''}
    <div class="group">
      <div class="line"><h3>Position &amp; size</h3><span class="mini">px</span></div>
      <div class="fields">${['x','y','w','h'].map(p=>`<label>${p.toUpperCase()}<input type="number" aria-label="${p}" id="field-${p}" value="${i[p]}" ${(!fx||img)&&'wh'.includes(p)?'disabled':''}></label>`).join('')}</div>
      <div class="align">${['left','center','right','top','middle','bottom'].map((a,j)=>`<button title="Align ${a}" aria-label="Align ${a}" data-align="${j}">${icon(a)}</button>`).join('')}</div>
    </div>
    ${styles?`<div class="group"><div class="line"><h3>Style</h3></div><select id="style" aria-label="Widget style"></select></div>`:''}
    ${fx?`<div class="group">
      ${img?'':`<div class="line"><h3>Frame rate</h3><output id="rate">${+(1000/i.ms).toFixed(1)} fps</output></div>
      <input id="fps" aria-label="Frames per second" type="range" min="1" max="25" value="${Math.round(1000/i.ms)}">`}
      <label class="line">Invert colors<input id="invert" type="checkbox" ${i.invert?'checked':''}></label>
      <label class="line">Rotate 180°<input id="flip" type="checkbox" ${i.flip?'checked':''}></label>
      ${img?`<button id="edit">${icon('pen')}Edit image</button>`:''}
    </div>`:''}`:'<p>Pick a widget, animation or image from the library.</p>'
  if (i) {
    // Names come from generated JSON: set as text, never parsed as HTML.
    $('prop-title').textContent=title(key)
    $('remove').onclick=remove
    for (const p of 'xywh') {
      const field=$('field-'+p)
      field.onfocus=()=>field.select()
      // A change redraws the inspector, which would drop the keyboard focus: Enter keeps it in
      // the field and Tab moves it on, so X, Y, W and H can be typed in one go.
      field.onkeydown=e=>{ fieldMove=e.key==='Tab'?(e.shiftKey?-1:1):e.key==='Enter'?0:null }
      field.onchange=e=>{
        const controls=()=>[...$('props').querySelectorAll('input:not(:disabled),select,button')]
        const at=controls().indexOf(field), move=fieldMove
        fieldMove=null
        change(()=>{
          const k='xw'.includes(p)?'w':'h'
          const other={x:'w',w:'x',y:'h',h:'y'}[p]
          i[p]=clamp(Number(e.target.value),'wh'.includes(p)?8:0,side()[k]-i[other])
        })
        if (move!==null) setTimeout(()=>controls()[at+move]?.focus())
      }
    }
    for (const btn of all('[data-align]')) btn.onclick=()=>change(()=>{
      const j=Number(btn.dataset.align), k=j<3?'w':'h'
      i[j<3?'x':'y']=Math.round((side()[k]-i[k])*(j%3)/2)
    })
    if (styles) {
      $('style').replaceChildren(...styles.map(s=>new Option(s.name+' · '+s.w+'×'+s.h,s.id)))
      $('style').value=i.style
      $('style').onchange=e=>change(()=>{
        if (!setStyle(side(),key,e.target.value)) toast('This style does not fit the display.')
      })
    }
    if (fx) {
      if (!img) {
        $('fps').oninput=e=>$('rate').textContent=e.target.value+' fps'
        $('fps').onchange=e=>change(()=>i.ms=Math.round(1000/e.target.value))
      } else $('edit').onclick=()=>drawing(active,i)
      for (const k of ['invert','flip']) $(k).onchange=e=>change(()=>i[k]=e.target.checked)
    }
  }
  $('layers').innerHTML=`<div class="line"><h3>${names[active]} layers</h3><span class="mini">${side().items.length}</span></div>`
  for (const item of [...side().items].sort((a,b)=>order(b)-order(a))) {
    const button=document.createElement('button')
    button.className='layer'
    button.setAttribute('aria-pressed',item===i)
    button.innerHTML=icon(widgets[item.key]?item.key:item.key===IMAGE?'image':'effect')
    button.append(title(item.key))
    if (remote(item)) button.insertAdjacentHTML('beforeend','<span class="spacer"></span><span class="warn">Sync</span>')
    button.onclick=()=>select(active,item.key)
    $('layers').append(button)
  }
  const n=1-doc.central
  const needs=doc.sides[n].items.filter(i=>remote(i,n)).map(i=>title(i.key))
  $('sync').textContent=needs.length?names[n]+' needs sync · '+needs.join(', '):''
  $('sync').title=$('sync').textContent
  const s=side()
  $('size').textContent=names[active]+' canvas · '+s.w+'×'+s.h+' px · '+(s.w*s.h/1024).toFixed(1)+' KiB at 1 B/px'
}
function remove() {
  if (current()) change(()=>{
    side().items=side().items.filter(i=>i.key!==key)
    key=side().items[0]?.key
  })
}
function refresh() {
  if (!current()) key=side().items[0]?.key
  $('name').value=doc.name
  $('name').style.width=Math.max(doc.name.length+3,10)+'ch'
  $('undo').disabled=!history.length
  $('redo').disabled=!future.length
  $('boardname').textContent=find('keyboards',doc.build.keyboard).name+' · '+find('controllers',doc.build.controller).name
  if (tab==='images' && shownSize!==side().w+'x'+side().h) library()
  mark()
  inspect()
  boxes()
  scale()
  draw()
}

/** Opens the dialog and returns its form. `apply(formData)` returning false keeps it open. */
function dialog(heading,body,apply,label) {
  const form=$('form')
  form.innerHTML=`<h2>${heading}</h2>${body}<div class="row"><button type="button" id="cancel">${apply&&!label?'Cancel':'Close'}</button>${apply?`<button class="primary">${label||'Apply'}</button>`:''}</div>`
  form.onkeydown=null
  $('cancel').onclick=()=>$('modal').close()
  form.onsubmit=e=>{
    e.preventDefault()
    if (apply && apply(new FormData(form))===false) return
    $('modal').close()
  }
  // The flash wizard draws its next step into the dialog that is already open.
  if (!$('modal').open) $('modal').showModal()
  return form
}
function numeric(label,name,value,min,max) {
  return `<label>${label}<input type="number" name="${name}" value="${value}" min="${min}" max="${max}" required></label>`
}
function display(n) {
  const s=doc.sides[n]
  dialog(names[n]+' display',`
    <label>Display<select id="type"><option>nice!view</option><option>OLED</option><option>Custom</option></select></label>
    <div class="row">${numeric('Width (px)','w',s.w,16,400)}${numeric('Height (px)','h',s.h,16,400)}</div>
    <label class="line">Invert the whole display<input name="invert" type="checkbox" ${s.invert?'checked':''}></label>
    <label>Keyboard role<select name="central"><option value="0">Left central · Right peripheral</option><option value="1">Right central · Left peripheral</option></select></label>
    <p id="reflow"></p>`,data=>{
      change(()=>{
        fit(s,Number(data.get('w')),Number(data.get('h')))
        s.invert=data.has('invert')
        active=n
        doc.central=Number(data.get('central'))
        zoom=0
      })
    })
  const {w,h,central}=$('form').elements
  central.value=doc.central
  $('type').value=displayName(s)
  function reflow() {
    const removed=fit(structuredClone(s),Number(w.value),Number(h.value))
    $('reflow').textContent=removed.length?'Too large and will be removed: '+removed.map(i=>title(i.key)).join(', '):
      'Resizing scales the animation, shrinks an image that no longer fits and moves widgets proportionally. Check for overlaps.'
  }
  $('type').onchange=()=>{
    const preset=presets[$('type').value]
    if (preset) [w.value,h.value]=preset
    else w.focus()
    reflow()
  }
  w.oninput=h.oninput=()=>{$('type').value='Custom';reflow()}
  reflow()
}

for (const n of [0,1]) {
  const screen=$('screen'+n)
  $('select'+n).onclick=()=>select(n)
  $('preset'+n).onclick=()=>display(n)
  screen.ondragover=e=>{
    if (!e.dataTransfer.types.includes('application/x-zmk-display-designer')) return
    e.preventDefault()
    $('device'+n).classList.add('drop')
  }
  screen.ondragleave=()=>$('device'+n).classList.remove('drop')
  screen.ondrop=e=>{
    e.preventDefault()
    $('device'+n).classList.remove('drop')
    const id=e.dataTransfer.getData('application/x-zmk-display-designer')
    const r=screen.getBoundingClientRect()
    const point={x:(e.clientX-r.left)*doc.sides[n].w/r.width,y:(e.clientY-r.top)*doc.sides[n].h/r.height}
    if (stillOf(id)) addImage(n,still(stillOf(id),doc.sides[n]),point)
    else if (Object.hasOwn(widgets,id) || Object.hasOwn(effects,id)) add(n,id,point)
  }
  screen.onpointerdown=e=>{
    if (e.button!==0 || drag) return
    const box=e.target.closest('.box')
    const dir=e.target.dataset.dir
    select(n,box?.dataset.key)
    if (!box) return
    e.preventDefault()
    screen.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,dir,before:structuredClone(doc),start:{...current()},screen}
  }
  screen.onpointermove=e=>{
    if (drag?.id!==e.pointerId || drag.screen!==screen) return
    const {dir,start}=drag, s=side(), i=current()
    const dx=Math.round((e.clientX-drag.x)*s.w/screen.clientWidth)
    const dy=Math.round((e.clientY-drag.y)*s.h/screen.clientHeight)
    if (snapping && !e.altKey) {
      const box={...start}
      if (dir?.[0]==='n') {box.y+=dy;box.h-=dy} else if (dir) box.h+=dy
      if (dir?.[1]==='w') {box.x+=dx;box.w-=dx} else if (dir) box.w+=dx
      if (!dir) {box.x+=dx;box.y+=dy}
      const snapped=snap({x:box.x,y:box.y,w:box.w,h:box.h},s.items.filter(o=>o!==i),s,{mode:dir ?? 'move'})
      for (const p of 'xywh') i[p]=snapped[p]
      guides(screen,snapped.guides,s)
    } else {
      guides(screen,[],s)
      if (dir) {
        if (dir[0]==='n') {
          i.y=clamp(start.y+dy,0,start.y+start.h-8)
          i.h=start.h+start.y-i.y
        } else i.h=clamp(start.h+dy,8,s.h-i.y)
        if (dir[1]==='w') {
          i.x=clamp(start.x+dx,0,start.x+start.w-8)
          i.w=start.w+start.x-i.x
        } else i.w=clamp(start.w+dx,8,s.w-i.x)
      } else {
        i.x=clamp(start.x+dx,0,s.w-i.w)
        i.y=clamp(start.y+dy,0,s.h-i.h)
      }
    }
    bounds(screen.querySelector('.selected'),i,s)
    for (const p of 'xywh') $('field-'+p).value=i[p]
    draw()
  }
  screen.onlostpointercapture=e=>{
    if (drag?.id===e.pointerId) {
      const {before}=drag
      drag=null
      guides(screen,[],side())
      commit(before)
    }
  }
}
$('undo').onclick=()=>restore(history,future)
$('redo').onclick=()=>restore(future,history)
$('grid').onclick=()=>{$('grid').setAttribute('aria-pressed',grid=!grid);scale()}
$('snap').onclick=()=>$('snap').setAttribute('aria-pressed',snapping=!snapping)
$('kbview').onclick=()=>{
  keyboardView=!keyboardView
  try { localStorage.setItem(viewKey,keyboardView?'1':'0') } catch {}
  zoom=0
  scale()
}
$('zoom').onclick=()=>{zoom=0;scale()}
for (const id of ['plus','minus']) $(id).onclick=()=>{
  zoom=clamp(Number($('zoom').dataset.scale)*100*(id==='plus'?1.25:.8),15,1600)/100
  scale()
}
function play() {
  $('play').classList.toggle('paused',!playing)
  $('play').innerHTML=playing?icon('pause')+'Live':icon('play')+'Play'
}
$('play').onclick=()=>{playing=!playing;play()}
$('sim').onclick=()=>{
  const s=simulation
  dialog('Simulated signals',`
    <div class="row">${numeric('WPM','wpm',s.wpm,0,180)}<label>Layer · <output id="layer-name"></output><input type="number" name="layer" value="${s.layer}" min="0" max="99" required></label></div>
    <div class="row">${numeric('Battery %','battery',s.battery,0,100)}${numeric('BT profile','profile',s.profile,1,5)}</div>
    <label class="line">Use my typing<input name="typing" type="checkbox" ${s.typing?'checked':''}></label>
    <label class="line">Vary typing speed<input name="auto" type="checkbox" ${s.auto?'checked':''}></label>
    <label class="line">Bluetooth connected<input name="link" type="checkbox" ${s.link?'checked':''}></label>
    <div class="row">${['Ctrl','Shift','Alt','GUI'].map((m,j)=>`<label>${m}<input type="checkbox" name="mod" value="${1<<j}" ${s.mods&(1<<j)?'checked':''}></label>`).join('')}</div>
    <p>These sample values drive the browser preview only. With “Use my typing”, typing on this page sets the speed and modifiers while you type.</p>`,data=>{
      for (const k of ['wpm','layer','battery','profile']) simulation[k]=Number(data.get(k))
      simulation.typing=data.has('typing')
      simulation.auto=data.has('auto')
      simulation.link=Number(data.has('link'))
      simulation.mods=data.getAll('mod').reduce((a,b)=>a+Number(b),0)
      draw()
    })
  const layer=$('form').elements.layer
  layer.oninput=()=>$('layer-name').textContent=layerName(Number(layer.value))
  layer.oninput()
}
$('shortcuts').onclick=()=>dialog('Keebface Studio',`
  <p>Pick your keyboard with the button at the top left. Select Left or Right, then click a library tile or drag it to the display. Each side has one animation slot for an animation or an image. Choosing another effect keeps its bounds.</p>
  <p>Images: pick one from the gallery, upload a picture (converted to 1 bit in your browser) or draw your own. Edit image in the inspector opens the pixel editor.</p>
  <p>Drag any item. Drag the corners of an animation to resize it. Items snap to the display and to each other; hold Alt while dragging, or switch off the magnet, to place freely. Select covered items in Layers. Widgets draw over the animation in the order shown. Battery, Layer and BT profile have styles in the inspector.</p>
  <p>Arrows move one pixel, Shift moves five. Delete removes. Space pauses. Use ⌘/Ctrl Z to undo and Shift Z with the same modifier to redo. While you are typing, Space and Backspace count as typing instead.</p>
  <p>Typing on the page drives the WPM and Modifiers widgets live; the readout below the displays says live or simulated. The keyboard button shows both halves at real size, with the keys you press lit.</p>
  <p>Use the display buttons for resolution and roles. Sync labels mark simulated central data unavailable on a peripheral. Save design downloads the design as JSON.</p>
  <p>Get firmware shows the ways to put Keebface firmware on the keyboard side by side: ready-made files, or a build of your own on GitHub or on your computer. Help, at the top right, explains the keyboard buttons and the words they use.</p>
  <p>Widget concepts and performance guidance from Marcos Chow Castro’s zmk-nice-oled. Original sprites and shared C renderers.</p>`)
$('search').oninput=library
for (const id of ['effects','widgets','images']) $(id).onclick=()=>{
  tab=id
  $('search').value=''
  library()
  $('catalog').scrollTop=0
}
$('name').onchange=e=>change(()=>doc.name=plainName(e.target.value).trim()||'Untitled')
$('name').onkeydown=e=>{if(e.key==='Enter') e.target.blur()}
function download(data,type,suffix) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type}))
  a.download=(doc.name.replace(/[^\w -]/g,'').trim()||'design')+suffix
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
$('save').onclick=()=>download(JSON.stringify(shareable(doc),null,2),'application/json','.json')
$('modal').onclose=()=>$('modal').classList.remove('wide','flash','routes')

// Keyboard and controller selects, shared by the Keyboard and Export dialogs.
const hardwareFields='<label>Keyboard<select id="keyboard"></select></label><label>Controller<select id="controller"></select></label><p id="tested"></p>'
function choose(select,entries,value,set,after) {
  select.replaceChildren(...entries.map(([v,text])=>new Option(text,v)))
  select.value=value
  select.onchange=()=>{change(()=>set(select.value));after()}
}
function hardwareSelects(after=()=>{}) {
  const tested=()=>{
    const untested=[['keyboards',doc.build.keyboard],['controllers',doc.build.controller]].some(([l,id])=>!find(l,id)?.verified)
    $('tested').innerHTML=`<span class="badge ${untested?'warn':'ok'}">${untested?'Untested combination':'Build-tested'}</span>`
  }
  for (const list of ['keyboards','controllers']) {
    const k=list.slice(0,-1)
    choose($(k),hardware[list].map(e=>[e.id,e.name+(e.verified?'':' · untested')]),doc.build[k],v=>doc.build[k]=v,()=>{tested();after()})
  }
  tested()
}
function board() {
  // On the first visit the keyboard most likely runs other firmware: offer the flash wizard straight away.
  dialog('Keyboard',`<p>Pick the keyboard and controller you build for. The keyboard view and the firmware use them.</p>
    ${hardwareFields}<p class="note">You can change this later here or in Get firmware.</p>
    ${firstVisit?'<p class="note">Keyboard not running Keebface firmware yet? Get firmware walks you through putting it on.</p>':''}`,
    firstVisit ? ()=>{chooseRoute();return false} : null,'Get firmware')
  hardwareSelects()
}
$('board').onclick=board

/** Copies the text of `pre`. Without the Clipboard API (it needs HTTPS) the text is selected for copying by hand. */
function copy(pre,button) {
  const manual=message=>{getSelection().selectAllChildren(pre);toast(message)}
  if (!navigator.clipboard?.writeText) return manual('Copying is not available on this page: the text is selected, press Ctrl+C or ⌘C.')
  navigator.clipboard.writeText(pre.textContent).then(()=>{
    button.lastChild.textContent='Copied'
    setTimeout(()=>button.lastChild.textContent='Copy',1600)
    toast('Copied')
  },()=>manual('Copy failed: the text is selected, press Ctrl+C or ⌘C.'))
}
// New repository, Add to my zmk-config or Add to my Miryoku fork; kept while the page is open.
let exportMode='repo'
const exportModes=['repo','add','fork']
/** The export dialog in `mode`: 'repo' (New repository), 'add' (Add to my zmk-config) or 'fork' (Add to my Miryoku fork). */
function exportDialog(mode=exportMode) {
  if (exportModes.includes(mode)) exportMode=mode
  const {miryokuFork}=exporter(widgets,hardware)
  let shown='config/@_left.conf', keymap=doc.build.keymap
  const field=(id,text,placeholder)=>`<label>${text}<input id="${id}" placeholder="${placeholder}" autocomplete="off" spellcheck="false"><span class="warn" id="${id}-why" hidden></span></label>`
  const form=dialog('Export a zmk-config',`<div class="tabs modes"><button type="button" id="mode-repo">New repository</button><button type="button" id="mode-add">Add to my zmk-config</button><button type="button" id="mode-fork">Add to my Miryoku fork</button></div>
    <div class="export-grid"><div>
      <h3>Hardware</h3>
      ${hardwareFields}
      ${[0,1].map(n=>`<div class="line">${names[n]} display<span class="mini">${displayName(doc.sides[n])} · ${doc.sides[n].w}×${doc.sides[n].h}</span></div>`).join('')}
      <p class="note">Change a display with the button under it in the editor.</p>
      <div class="stack" id="keymap-section"><h3>Keymap</h3>
      <label>Keymap<select id="keymap"></select></label>
      <div class="stack" id="fork"><div class="line">Use a fork<span class="mini">optional</span></div>
        ${field('fork-repo','Repository','owner/miryoku_zmk')}${field('fork-revision','Revision','main')}
        <p class="note">Leave the repository empty for upstream Miryoku.</p></div>
      <div class="stack" id="remote-group">${field('remote-repo','Repository','owner/zmk-config')}${field('remote-revision','Revision','main')}${field('remote-path','Keymap path','')}</div>
      <div class="stack" id="own-group"><textarea id="own-text" aria-label="Keymap file contents" autocomplete="off" spellcheck="false"></textarea>
        <div class="line"><span class="mini" id="own-size"></span><button type="button" id="own-upload">${icon('upload')}Upload .keymap</button></div>
        <input type="file" id="own-file" accept=".keymap,.dtsi,.txt,text/plain" hidden></div>
      <p class="warn" id="pending" hidden></p></div>
      <h3>Live mode</h3>
      <label class="line">Live editing over USB (experimental)<input id="live" type="checkbox"></label>
      <p class="note">Plug in the central half and change the design from this page; it passes the other half its design. About 30 KB of flash per half, used from Chrome or Edge. Without it the design is part of the build.</p>
      <h3>ZMK Studio</h3>
      <label class="line">Change keys with ZMK Studio<input id="studio" type="checkbox"></label>
      <p class="note">Adds ZMK Studio to the central half: change the keymap at zmk.studio in Chrome or Edge, without another build. About 25 KB of flash.</p>
    </div><div>
      <div class="stack" id="repo-view"><div class="line"><h3>Files</h3><button type="button" id="copy">${icon('copy')}Copy</button></div>
      <div class="files" id="files"></div>
      <pre class="code" id="code"></pre></div>
      <div class="stack" id="add-view"><h3 id="add-heading"></h3><p class="note" id="add-intro"></p><div class="stack" id="pieces"></div></div>
    </div></div>
    <div id="warnings"></div>
    <p class="note" id="repo-note">Upload the folder to a GitHub repository and GitHub Actions builds the .uf2 files. The README inside the zip has the details.</p>`,
    ()=>download(zip(files(doc)),'application/zip','-zmk-config.zip'),'Download zmk-config.zip')
  $('modal').classList.add('wide')
  const build=()=>doc.build
  hardwareSelects(preview)
  const miryokuFields=Object.entries(miryokuOptions).map(([k,{label,fallback,values}])=>{
    const field=document.createElement('label'), select=document.createElement('select')
    field.append(label,select)
    select.dataset.miryoku=k
    choose(select,[['','Default ('+fallback+')'],...values.map(v=>[v,v])],build().miryoku[k],v=>build().miryoku[k]=v,preview)
    return field
  })
  $('keymap').parentElement.after(...miryokuFields)
  $('keymap').replaceChildren(...Object.entries(keymaps).map(([v,text])=>new Option(text,v)))
  $('keymap').value=keymap
  const inputs={'fork-repo':build().fork.repo,'fork-revision':build().fork.revision,
    'remote-repo':build().remote.repo,'remote-revision':build().remote.revision,'remote-path':build().remote.path}
  for (const [id,value] of Object.entries(inputs)) $(id).value=value
  const why={repo:'Use owner/name, for example manna-harbour/miryoku_zmk.',
    revision:'Use a branch, tag or commit: letters, digits and . _ - /.',
    path:'Use a relative path to a .keymap file, for example config/corne.keymap.'}
  // An empty field is never marked; a filled field that does not fit its format is.
  function check(id,valid,kind) {
    const value=$(id).value.trim(), ok=valid(value)
    $(id).setAttribute('aria-invalid',value!=='' && !ok)
    $(id+'-why').hidden=value==='' || ok
    $(id+'-why').textContent=why[kind]
    return ok
  }
  // Pending input lives in the dialog; the design only takes a group once all of it is valid.
  function apply() {
    const v=id=>$(id).value.trim()
    // The pasted keymap is opaque text: stored as typed, never trimmed, parsed or shown as HTML.
    const ownText=$('own-text').value, ownProblem=keymapProblem(ownText)
    const forkRepo=v('fork-repo')
    const repoOk=forkRepo==='' || check('fork-repo',validRepo,'repo')
    const revisionOk=check('fork-revision',forkRepo==='' ? ()=>true : validRevision,'revision')
    $('fork-revision').disabled=forkRepo===''
    const forkOk=repoOk && revisionOk
    const remoteOk=[check('remote-repo',validRepo,'repo'),check('remote-revision',validRevision,'revision'),check('remote-path',validKeymapPath,'path')].every(Boolean)
    change(()=>{
      if (keymap!=='repo') build().keymap=keymap
      if (forkOk) build().fork={repo:forkRepo,revision:forkRepo?v('fork-revision'):''}
      if (remoteOk) build().remote={repo:v('remote-repo'),revision:v('remote-revision'),path:v('remote-path')}
      if (keymap==='repo' && remoteOk) build().keymap='repo'
      if (!ownProblem) build().ownKeymap=ownText
    })
    const pending=keymap==='own' && ownProblem ? ownProblem
      : keymap==='repo' && !remoteOk ? 'Enter the repository, revision and keymap path to use a keymap from GitHub.'
      : keymap==='miryoku' && !forkOk ? 'Complete the fork, or clear its repository to use upstream Miryoku.' : ''
    $('pending').textContent=pending
    $('pending').hidden=!pending
    form.querySelector('.primary').disabled=!!pending
    preview()
  }
  $('keymap').onchange=()=>{keymap=$('keymap').value;apply()}
  $('live').checked=build().live
  $('live').onchange=()=>{change(()=>build().live=$('live').checked);preview()}
  $('studio').checked=build().studio
  $('studio').onchange=()=>{change(()=>build().studio=$('studio').checked);preview()}
  for (const id of Object.keys(inputs)) $(id).oninput=apply
  $('own-text').value=build().ownKeymap
  $('own-text').oninput=apply
  // The file name is never used: the keymap always goes to config/<shield>.keymap.
  async function load(file) {
    if (!file) return
    if (file.size>keymapLimit) return toast('Keymaps up to 64 KiB only: this file is '+Math.ceil(file.size/1024)+' KiB.')
    try { $('own-text').value=await file.text() } catch { return toast('This file could not be read.') }
    apply()
  }
  $('own-upload').onclick=()=>$('own-file').click()
  $('own-file').onchange=e=>{
    const file=e.target.files[0]
    e.target.value=''
    load(file)
  }
  // A file dropped on the text area is read, instead of the browser opening it in place of the Studio.
  $('own-text').ondragover=e=>{ if (e.dataTransfer.types.includes('Files')) e.preventDefault() }
  $('own-text').ondrop=e=>{
    if (!e.dataTransfer.files.length) return
    e.preventDefault()
    load(e.dataTransfer.files[0])
  }
  for (const mode of exportModes) $('mode-'+mode).onclick=()=>{exportMode=mode;preview()}
  function pieces(list) {
    $('pieces').replaceChildren(...list.map(({path,note,text})=>{
      const piece=document.createElement('div'), head=document.createElement('div'), name=document.createElement('b')
      const button=document.createElement('button'), p=document.createElement('p'), pre=document.createElement('pre')
      piece.className='stack piece'
      head.className='line'
      name.textContent=path
      button.type='button'
      button.innerHTML=icon('copy')
      button.append('Copy')
      button.setAttribute('aria-label','Copy for '+path)
      button.onclick=()=>copy(pre,button)
      p.className='note'
      p.textContent=note
      pre.className='code'
      pre.textContent=text
      // A piece without text is a note only, with nothing to copy.
      head.append(name,...text?[button]:[])
      piece.append(head,p,...text?[pre]:[])
      return piece
    }))
  }
  function preview() {
    const kb=shield(build()), out=files(doc), add=exportMode!=='repo'
    for (const mode of exportModes) $('mode-'+mode).setAttribute('aria-pressed',exportMode===mode)
    $('keymap-section').hidden=$('repo-view').hidden=$('repo-note').hidden=form.querySelector('.primary').hidden=add
    $('add-view').hidden=!add
    const extra=add && (exportMode==='fork' ? miryokuFork(doc) : additions(doc))
    if (add) {
      $('add-heading').textContent=exportMode==='fork' ? 'Add to your Miryoku fork' : 'Add to your zmk-config'
      $('add-intro').textContent=exportMode==='fork'
        ? 'For a fork of manna-harbour/miryoku_zmk that builds with Miryoku\'s own workflow. The fork keeps its keymap. Keebface is the module plus the word '+facts.shield+' in the shield list. Paths are relative to the root of your fork.'
        : 'Keep your keymap. Keebface is two additions: the module in west.yml, and the word '+facts.shield+' in the shield list of build.yaml. Paths are relative to the root of your zmk-config.'
      pieces(extra.pieces)
    }
    $('remote-path').placeholder='config/'+kb+'.keymap'
    const ownText=$('own-text').value
    $('own-text').placeholder='Paste the contents of your '+kb+'.keymap here, upload it, or drop the file here.'
    const lines=ownText.split('\n').length
    $('own-size').textContent=ownText ? lines+(lines===1?' line · ':' lines · ')+(new Blob([ownText]).size/1024).toFixed(1)+' KiB' : 'Nothing pasted yet'
    const paths=Object.keys(out)
    const generic=p=>p.replace('config/'+kb,'config/@')
    if (!paths.some(p=>generic(p)===shown)) shown=generic(paths[0])
    $('files').replaceChildren(...paths.map(p=>{
      const button=document.createElement('button')
      button.type='button'
      button.textContent=p
      button.setAttribute('aria-pressed',generic(p)===shown)
      button.onclick=()=>{shown=generic(p);preview()}
      return button
    }))
    $('code').textContent=out[paths.find(p=>generic(p)===shown)]
    for (const field of miryokuFields) field.hidden=keymap!=='miryoku'
    $('fork').hidden=keymap!=='miryoku'
    $('remote-group').hidden=keymap!=='repo'
    $('own-group').hidden=keymap!=='own'
    const n=1-doc.central
    const needs=doc.sides[n].items.filter(i=>remote(i,n)).map(i=>title(i.key))
    const notes=(add ? extra.warnings : warnings(doc)).concat(needs.length?names[n]+' is the peripheral and shows dashes for '+needs.join(', ')+': it gets no data from the central half.':[])
    $('warnings').replaceChildren(...notes.map(text=>{
      const div=document.createElement('div')
      div.className='warn'
      div.textContent=text
      return div
    }))
  }
  $('copy').onclick=()=>copy($('code'),$('copy'))
  apply()
}

// Flash wizard: ready-made firmware from the published site (firmware/ next to index.html, made by CI), copied
// onto each half, then the design sent over USB. The right half goes first, so that the left, central half is
// the one still plugged in at the end, and so that a keyboard restarted from here still reaches the right half.
const flashOrder=[1,0], sideIds=['left','right']
let firmware=null, flashing=null
const fetched=new Map()
/** A file of the list, fetched once and checked against its size, with a download address for it. */
async function firmwareFile(entry) {
  if (!fetched.has(entry.path)) {
    const bytes=await fetchFirmware(fetch,location.href,entry)
    // The link serves the checked bytes, not a second download that could differ.
    fetched.set(entry.path,{bytes,name:fileName(entry),url:URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))})
  }
  return fetched.get(entry.path)
}
/** A new step replaces the old one under the focus: move it to the heading, which is read out. */
function focusHeading(shown) {
  if (!shown) return
  const heading=$('form').querySelector('h2')
  heading.tabIndex=-1
  heading.focus()
}
const toExport = mode => { $('modal').classList.remove('flash','routes'); exportDialog(mode) }
/** The first screen of Get firmware: every way to get firmware, side by side, before one is picked. */
function chooseRoute() {
  const shown=$('modal').open
  $('modal').classList.remove('flash')
  $('modal').classList.add('routes')
  const form=dialog('Get firmware',`<p>Choose how to get Keebface firmware onto your keyboard. You do this once: after that you change the design from this page, live. <button type="button" class="ask" data-help="glossary">What do these words mean?</button></p>
    ${renderRoutes(routes(),icon)}`)
  form.querySelector('.routes').onclick=e=>{
    const route=e.target.closest('[data-route]')?.dataset.route
    if (route==='ready') flash()
    else if (route==='local') {
      toExport('repo')
      toast('Download zmk-config.zip and run '+facts.localScript+' in the folder. Its README explains how.')
    } else if (route) toExport(route)
  }
  focusHeading(shown)
}
function flash(step=0) {
  const shown=$('modal').open
  $('modal').classList.remove('routes')
  $('modal').classList.add('flash')
  ;[flashHardware,flashHalf,flashHalf,flashConnect][step](step)
  const back=document.createElement('button')
  back.type='button'
  back.textContent='Back'
  back.onclick=()=>step ? flash(step-1) : chooseRoute()
  $('cancel').after(back)
  focusHeading(shown)
}
const flashStatus = text => { $('flash-status').textContent=text }
const downloadLink = (file,text) => `<a class="button" href="${file.url}" download="${file.name}">${icon('download')}${text}</a>`
function flashHardware() {
  const form=dialog('Ready-made firmware',`<p>Put Keebface firmware on your keyboard once: no GitHub account, no build. You copy one file onto each half. After that you change the design live over USB.</p>
    <p class="note">This replaces the firmware and the keymap on the keyboard. <button type="button" class="ask" data-help="glossary-flash">What is flashing?</button></p>
    ${hardwareFields}
    ${[0,1].map(n=>`<div class="line">${names[n]} display<span class="mini">${displayName(doc.sides[n])} · ${doc.sides[n].w}×${doc.sides[n].h}</span></div>`).join('')}
    <label>Keymap<select id="flash-keymap"></select></label>
    <div class="stack" id="flash-match" role="status"></div>`,
    ()=>{next();return false},'Next')
  const primary=form.querySelector('.primary')
  let found=null, manifest=null, asked=0
  function show(lines,className) {
    $('flash-match').replaceChildren(...lines.map(text=>{
      const p=document.createElement('p')
      p.className=className
      p.textContent=text
      return p
    }))
  }
  async function check() {
    const ask=++asked
    found=null
    primary.disabled=true
    primary.textContent='Next'
    show(['Looking for ready-made firmware…'],'note')
    firmware??=loadManifest(fetch,location.href,hardware)
    const result=await firmware
    if (ask!==asked) return
    // A failed request is tried again on the next check.
    if (result.problem) firmware=null
    manifest=result.manifest
    const {variant,reasons}=manifest ? match(manifest,doc,hardware) : {reasons:[result.problem]}
    primary.disabled=false
    if (reasons) {
      // No ready-made firmware: the other ways build firmware for any design, so going back to them is the main action.
      primary.textContent='Other ways to get firmware'
      show(reasons,'warn')
      const note=document.createElement('p')
      note.className='note'
      note.textContent='The other ways build firmware for this design, with your own keymap: on GitHub, in your Miryoku fork or on your computer.'
      return $('flash-match').append(note)
    }
    found=variant
    show(['Ready-made firmware: '+[find('keyboards',variant.keyboard).name,find('controllers',variant.controller).name,variant.display,keymaps[variant.keymap]].join(' · ')+'.',
      'Built from ZMK '+manifest.zmk.slice(0,7)+' and this module at '+manifest.module.slice(0,7)+', with live mode on.'],'note')
    // Only files built with ZMK Studio support say so; the manifest marks them.
    if (variant.studio) $('flash-match').insertAdjacentHTML('beforeend',
      '<p class="note">Change keys afterwards in ZMK Studio, without a build. It is not locked: anyone who can reach the keyboard over USB, or over Bluetooth once paired, can change its keys. <button type="button" class="ask" data-help="glossary-zmk-studio">What is ZMK Studio?</button></p>')
  }
  async function next() {
    if (!found) return chooseRoute()
    const variant=found
    primary.disabled=true
    primary.textContent='Loading files…'
    try {
      const files={left:await firmwareFile(variant.halves.left),right:await firmwareFile(variant.halves.right)}
      // The settings reset file is only for troubleshooting: without it the wizard still goes on.
      const entry=manifest.settingsReset[variant.controller]
      const reset=entry ? await firmwareFile(entry).catch(()=>null) : null
      flashing={variant,files,reset}
      flash(1)
    } catch (error) {
      show([error.message],'warn')
      primary.disabled=false
      primary.textContent='Try again'
    }
  }
  hardwareSelects(check)
  const keymapChoices=prebuiltKeymaps.includes(doc.build.keymap) ? prebuiltKeymaps : [...prebuiltKeymaps,doc.build.keymap]
  choose($('flash-keymap'),keymapChoices.map(k=>[k,keymaps[k]]),doc.build.keymap,v=>doc.build.keymap=v,check)
  check()
}
/**
 * Copies a firmware file onto a UF2 bootloader drive with the File System Access API (Chrome and Edge on a
 * computer); returns what to tell the user, or '' when the user cancelled. Chromium writes to a temporary
 * file beside the target and renames it on close(). The bootloader flashes UF2 blocks as they arrive, under
 * any file name, and restarts after the last one, so the drive can vanish before the write or the close
 * finishes: once writing has begun, an error does not mean that flashing failed, and the user checks the drive.
 */
async function copyToDrive(file) {
  let folder
  try { folder=await showDirectoryPicker({id:'uf2-drive',mode:'readwrite'}) } catch (error) {
    return error.name==='AbortError' ? '' : 'The drive could not be opened: '+error.message
  }
  // Only a bootloader drive has this file: a folder picked by mistake gets nothing written to it.
  const info=await folder.getFileHandle('INFO_UF2.TXT').then(h=>h.getFile()).then(f=>f.slice(0,64).text()).catch(()=>'')
  if (!bootloaderInfo(info)) return 'This is not the bootloader drive: it has no INFO_UF2.TXT. Pick the drive that appeared after the double-tap.'
  let stream
  try { stream=await (await folder.getFileHandle(file.name,{create:true})).createWritable() } catch (error) {
    return 'The file could not be written: '+error.message+' Drag the downloaded file onto the drive instead.'
  }
  try {
    await stream.write(file.bytes)
    await stream.close()
  } catch { /* The drive left while writing: the usual end of a flash. */ }
  return 'Copied. When the drive has disappeared, this half has its new firmware. When the drive is still there, drag the downloaded file onto it.'
}
function flashHalf(step) {
  const n=flashOrder[step-1], side=sideIds[n], file=flashing.files[side]
  // In a frame another site could steer the clicks: nothing that reaches the keyboard or a drive runs there.
  const framed=window.top!==window.self
  const direct=!framed && !!window.showDirectoryPicker
  const drive=doc.build.controller.startsWith('nice_nano') ? ', named NICENANO' : ''
  dialog('Flash the '+side+' half',`<p class="mini">Step ${step+1} of 4</p>
    <ol class="flash-steps ${side}">
      <li><b>Start its bootloader.</b> Connect the ${side} half to this computer with a USB cable. Double-tap its reset button quickly: a USB drive appears${drive}.
        <button type="button" class="ask" data-help="glossary-bootloader">What is a bootloader?</button></li>
      <li><b>Copy the firmware onto the drive.</b> Download the file, then drag it onto the drive.
        ${downloadLink(file,'Download '+side+' half')}
        ${framed ? '<span class="note">To write the file straight onto the drive, open Keebface Studio in its own tab.</span>' : ''}
        ${direct ? `<span class="line"><button type="button" id="direct">${icon('usb')}Copy to the drive</button><span class="badge warn">Experimental</span></span>
          <span class="note">Writes the file straight onto the drive: pick the drive and allow editing. Not yet tried on a keyboard; the download always works.</span>` : ''}</li>
      <li><b>Wait for the drive to disappear.</b> The half then has its new firmware and restarts. Your computer may warn that the drive was not ejected properly: that is expected.</li>
    </ol>
    <p class="note">No drive? Double-tap faster, and use a cable that carries data: some cables only charge.</p>
    <p id="flash-status" role="status"></p>`,()=>{flash(step+1);return false},'Done, next')
  if (direct) $('direct').onclick=async()=>{
    const message=await copyToDrive(file)
    if (message) flashStatus(message)
  }
}
function flashConnect() {
  const reset=flashing.reset, framed=window.top!==window.self
  dialog('Connect the keyboard',`<p class="mini">Step 4 of 4</p>
    <p>Keep only the left half connected by USB. Keebface Studio sends it your design, and the left half passes the right half's design on over the link between the halves: the right half needs no cable.</p>
    ${framed ? '<p class="warn">This page is shown inside another site. Open Keebface Studio in its own tab to connect the keyboard.</p>'
      : navigator.serial ? '' : '<p class="warn">Connecting needs Web Serial: Chrome or Edge on a computer. The firmware works without it.</p>'}
    <div class="line start"><button type="button" class="primary" id="flash-connect">${icon('usb')}Connect keyboard</button><button type="button" class="primary" id="flash-save" hidden>${icon('keep')}Save to keyboard</button></div>
    <p id="flash-status" role="status"></p>
    <p class="note"><button type="button" class="ask" data-help="trouble-connect">No keyboard listed, or it does not answer?</button></p>
    <details><summary>The halves do not pair</summary><div class="stack">
      <p>When only the left half types, or the right half stays blank: clear the stored pairing. This also removes the Bluetooth pairings with your computers; pair them again afterwards.</p>
      <ol><li>Flash the settings reset file onto both halves, the same way as the firmware.</li><li>Flash the firmware onto both halves again.</li></ol>
      ${reset ? downloadLink(reset,'Download settings reset') : '<p class="warn">This site has no settings reset file for this controller.</p>'}
    </div></details>`)
  const state=()=>{
    $('flash-connect').hidden=!!keyboard
    $('flash-connect').disabled=framed || !navigator.serial
    $('flash-save').hidden=framed || !keyboard
    flashStatus(keyboard ? connectedHalves(keyboard.hello,names[doc.central],names[1-doc.central])+' The keyboard shows your design. Save to keyboard keeps it after a restart.' : '')
  }
  $('flash-connect').onclick=async()=>{
    // The keyboard shows the design built into the firmware: send the editor's design instead of loading that one.
    if (!keyboard) await connect(false)
    state()
    if (keyboard) $('flash-save').focus()
  }
  $('flash-save').onclick=()=>$('keep').click()
  state()
}
$('firmware').onclick=chooseRoute

/** Opens Help above any open dialog, at a section or item (`glossary`, `glossary-bootloader`) when given. */
function openHelp(target) {
  if (!$('help-body').firstChild) $('help-body').innerHTML=renderHelp(helpSections())
  if (!$('helpbox').open) $('helpbox').showModal()
  const at=target && $('help-'+target)
  const focus=at || $('help-title')
  focus.tabIndex=-1
  focus.focus()
  if (at) at.scrollIntoView({block:'start'})
  else $('help-body').scrollTop=0
}
$('help').onclick=()=>openHelp()
document.addEventListener('click',e=>{
  const link=e.target.closest('[data-help]')
  if (link) openHelp(link.dataset.help)
})

$('open').onclick=()=>$('file').click()
$('file').onchange=async e=>{
  const file=e.target.files[0]
  e.target.value=''
  if (!file) return
  try {
    // A design with images is larger than one without: 400x400 px of bits is 40 KB of hex.
    if (file.size>262144) throw Error()
    const imported=validate(JSON.parse(await file.text()))
    vetSources(imported,vetted=>{
      change(()=>{doc=vetted;active=0;key=null;zoom=0})
      toast('Design opened')
    })
  } catch {toast('Invalid design. Open a Keebface Studio JSON file up to 256 KiB.')}
}
/**
 * A shared design can name repositories whose code is compiled into the firmware and runs in
 * the user's GitHub Actions build, and can carry a keymap, whose macros can type anything.
 * Asks before keeping them; Remove (and Escape) clears them.
 */
function vetSources(imported,open) {
  const {fork,remote,ownKeymap}=imported.build
  const sources=[['Miryoku fork',fork],['Keymap repository',remote]].filter(([,s])=>s.repo)
    .map(([kind,{repo,revision}])=>kind+': '+repo+' at '+(revision||'(no revision)'))
  const lines=ownKeymap.split('\n').length
  if (ownKeymap.trim()) sources.push('A keymap stored in the design: '+lines+(lines===1?' line':' lines'))
  if (!sources.length) return open(imported)
  let keep=false
  dialog('Code in this design',`<p>This design builds its firmware with:</p><ul id="sources"></ul>
    <pre class="code" id="stored-keymap" hidden></pre>
    <p>This code is compiled into your firmware, and code from repositories runs during your GitHub Actions build. Keep it only if you trust where the design comes from.</p>`,
    ()=>{keep=true},'Keep')
  $('sources').replaceChildren(...sources.map(text=>{
    const li=document.createElement('li')
    li.textContent=text
    return li
  }))
  // The stored keymap is shown, as text, so that Keep is a decision about code the user has seen.
  $('stored-keymap').textContent=ownKeymap
  $('stored-keymap').hidden=!ownKeymap.trim()
  $('cancel').textContent='Remove'
  $('cancel').focus()
  $('modal').addEventListener('close',()=>{
    if (!keep) {
      const build=imported.build
      build.fork={repo:'',revision:''}
      build.remote={repo:'',revision:'',path:''}
      build.ownKeymap=''
      if (build.keymap==='repo') build.keymap='default'
    }
    open(validate(imported))
  },{once:true})
}

function light(code,on) {
  halves.forEach((m,n)=>{
    const index=keyForCode(m,code)
    if (index>=0) $('device'+n).querySelector('.kb-key[data-key="'+index+'"]')?.classList.toggle('on',on)
  })
}
function unlight() {
  held=0
  all('.kb-key.on').forEach(k=>k.classList.remove('on'))
}
document.addEventListener('keydown',e=>{
  if (drag || $('modal').open || $('helpbox').open || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return
  const now=performance.now(), typing=simulation.typing && !meter.idle(now)
  if (simulation.typing) {
    held=modifierBits(e)
    light(e.code,true)
  }
  // Space and Backspace are shortcuts only while you are not typing.
  const typed=typing && ['Space','Backspace'].includes(e.code)
  if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z') {
    e.preventDefault()
    $(e.shiftKey?'redo':'undo').click()
  } else if (!typed && e.code==='Space' && e.target.tagName!=='BUTTON') {
    e.preventDefault()
    $('play').click()
  } else if (!typed && current() && ['Delete','Backspace'].includes(e.key)) {
    e.preventDefault()
    remove()
  } else if (current() && e.key.startsWith('Arrow')) {
    e.preventDefault()
    const k=['ArrowLeft','ArrowRight'].includes(e.key)?'x':'y'
    const d=['ArrowLeft','ArrowUp'].includes(e.key)?-1:1
    const i=current(), size=k==='x'?'w':'h'
    change(()=>i[k]=clamp(i[k]+d*(e.shiftKey?5:1),0,side()[size]-i[size]))
  } else if (simulation.typing && counts(e)) {
    if (typed) e.preventDefault()
    meter.press(now)
  }
  if (!playing) draw()
})
document.addEventListener('keyup',e=>{
  held=modifierBits(e)
  light(e.code,false)
})
addEventListener('blur',unlight)
// Live push: while a keyboard is connected, its displays follow the design. The central half
// talks over USB; firmware that relays (hello.peer) also takes the peripheral's design.
let keyboard=null
function unplugged(message) {
  if (!keyboard) return
  keyboard.transport.close()
  keyboard=null
  $('connect').setAttribute('aria-pressed',false)
  $('connect').querySelector('span').textContent='Connect keyboard'
  $('keep').hidden=true
  if (message) toast(message)
}
function pushDesign() {
  if (!keyboard) return
  const central=doc.sides[doc.central], peer=doc.sides[1-doc.central]
  if (central.w!==keyboard.hello.w || central.h!==keyboard.hello.h) {
    return unplugged(mismatch(keyboard.hello,central,keyboard.hello.effects,keyboard.hello.widgets))
  }
  try {
    keyboard.push.update(encodeDesign(central,widgets,effectIds))
    if (!keyboard.peerPush) return
    const blob=encodeDesign(peer,widgets,effectIds)
    if (blob.length>capacity(keyboard.hello)) throw Error('The '+names[1-doc.central].toLowerCase()+' display design is too large to pass through the central half. Use a smaller image.')
    keyboard.peerPush.update(blob)
  } catch (error) { unplugged(error.message) }
}
/** Replaces side n of the design with a blob read from the keyboard; false when it cannot. */
function load(n,blob) {
  try {
    const shown=structuredClone(doc)
    Object.assign(shown.sides[n],decodeDesign(blob,widgets,effectIds))
    const {items,invert}=validate(shown).sides[n]
    change(()=>{ Object.assign(doc.sides[n],{items,invert}) })
    return true
  } catch { return false }
}
/** Connects to the keyboard. `adopt`: load the designs the keyboard shows into the editor first. */
async function connect(adopt=true) {
  if (keyboard) return unplugged('Keyboard disconnected. It keeps showing the last design until it restarts.')
  if (!navigator.serial) return toast('Live push needs Web Serial: use Chrome or Edge on a computer.')
  let port
  try { port=await navigator.serial.requestPort({filters:[usbFilter]}) } catch { return }
  let transport
  const loaded=[]
  try {
    await port.open({baudRate:115200})
    transport=serialTransport(port,()=>unplugged('The keyboard was unplugged.'))
    const connection=link(transport)
    const hello=await connection.hello()
    const problem=mismatch(hello,doc.sides[doc.central],Object.keys(effectIds).length,Object.keys(widgets).length)
    if (problem) throw Error(problem)
    // Start from what the keyboard shows, so that connecting does not replace it.
    if (adopt && load(doc.central,await connection.get().catch(()=>[]))) loaded.push(doc.central)
    // An empty blob: the peripheral shows its own built-in design, which the central cannot tell.
    if (adopt && hello.peer && load(1-doc.central,await connection.peer.get().catch(()=>[]))) loaded.push(1-doc.central)
    const lost=error=>unplugged(error.message)
    keyboard={transport,connection,hello,push:pusher(connection.set,lost),
      peerPush:hello.peer ? pusher(connection.peer.set,lost) : null}
  } catch (error) {
    if (transport) transport.close(); else port.close().catch(()=>{})
    return toast(connectError(error))
  }
  $('connect').setAttribute('aria-pressed',true)
  $('connect').querySelector('span').textContent='Disconnect'
  $('keep').hidden=false
  const live=keyboard.hello.peer ? [doc.central,1-doc.central] : [doc.central]
  const which=list=>list.map(n=>names[n].toLowerCase()).join(' and ')
  const unread=adopt ? live.filter(n=>!loaded.includes(n)) : []
  toast(connectedHalves(keyboard.hello,names[doc.central],names[1-doc.central])+' '+
    (loaded.length ? 'Loaded the '+which(loaded)+' display'+(loaded.length>1?'s':'')+' from the keyboard. ' : '')+
    (unread.length ? 'The '+which(unread)+' display'+(unread.length>1?'s':'')+' could not be read and now follow'+(unread.length>1?'':'s')+' the editor.'
      : 'The keyboard now follows the editor.'))
  pushDesign()
}
$('connect').onclick=()=>connect()
// Another site can show this page in a frame and steer clicks onto it: no keyboard access there.
if (top!==self) for (const id of ['connect','keep']) {
  $(id).disabled=true
  $(id).title='Open Keebface Studio in its own tab to connect a keyboard.'
}
$('keep').onclick=async()=>{
  if (!keyboard) return
  try {
    await keyboard.connection.save()
    if (keyboard.peerPush) await keyboard.connection.peer.save()
    toast(keyboard.peerPush ? 'Stored on the keyboard, both halves.' : 'Stored on the keyboard.')
  } catch (error) { toast(error.message) }
}

let hover=null
let last=performance.now()
function tick(now) {
  pushDesign()
  if (playing && !document.hidden) {
    time+=Math.min(now-last,100)
    draw()
    if (hover) hover(time)
  }
  last=now
}
library()
refresh()
play()
new ResizeObserver(scale).observe($('stage'))
setInterval(()=>tick(performance.now()),40)
if (firstVisit) {
  persist()
  board()
}
