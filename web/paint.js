// Image dialogs for the animation slot: convert an uploaded picture to 1 bit, or draw pixels.
// Pictures are decoded and converted in the browser and never leave it.
import {unpack,pack,fromRGBA,line,flood,shift,invert,resize} from './image.js'
import {icon} from './icons.js'

const $ = id => document.getElementById(id)
// Decoded size cap for uploads: room for a 48 MP phone photo, far below a decompression bomb.
const maxSide=12000, maxPixels=50e6
const limit = (n,max) => Math.min(max,Math.max(8,Math.round(Number(n)||0)))

/**
 * Draws an image item {w,h,bits,flip,invert} onto `canvas` at one canvas pixel per image pixel:
 * lit pixels in `ink`, the rest transparent, rotated and inverted the way render.js draws effects.
 * Redraws only when something changed.
 */
export function drawBits(canvas,{w,h,bits,flip=false,invert:inverted=false},ink) {
  const token=[w,h,bits,flip,inverted,ink].join()
  if (canvas.dataset.token===token) return
  canvas.dataset.token=token
  canvas.width=w
  canvas.height=h
  const ctx=canvas.getContext('2d'), pixels=unpack(bits,w,h)
  ctx.clearRect(0,0,w,h)
  ctx.fillStyle=ink
  for (let i=0;i<pixels.length;i++) {
    if (pixels[flip ? pixels.length-i-1 : i] !== Number(inverted)) ctx.fillRect(i%w,Math.floor(i/w),1,1)
  }
}

const sizeFields = (w,h,max) => `<div class="row">
  <label>Width (px)<input type="number" id="img-w" value="${w}" min="8" max="${max.w}"></label>
  <label>Height (px)<input type="number" id="img-h" value="${h}" min="8" max="${max.h}"></label></div>`

/**
 * Opens the upload dialog. `dialog` is the editor's dialog(heading, body, apply, label) and returns
 * its form; `max` the display size; `apply({w,h,bits})` receives the converted image.
 */
export function uploadDialog(dialog,{max,ink,toast},apply) {
  let source=null, result=null
  const form=dialog('Upload image',`<div class="image-grid">
    <div class="pixels" id="img-box"><canvas id="img-preview" hidden></canvas><p class="note" id="img-empty">Choose a picture to see the 1-bit preview.</p></div>
    <div class="stack">
      <label>Picture<input type="file" id="img-file" accept="image/*"></label>
      ${sizeFields(max.w,max.h,max)}
      <label>Threshold <output id="img-level">128</output><input type="range" id="img-threshold" min="1" max="254" value="128"></label>
      <label class="line">Dither<input type="checkbox" id="img-dither"></label>
      <label class="line">Invert<input type="checkbox" id="img-invert"></label>
      <p class="note">The picture is converted in your browser and is never uploaded. Up to 8 MB.</p>
    </div></div>`,()=>result ? apply(result) : false)
  form.closest('dialog').classList.add('wide')
  const submit=form.querySelector('.primary')
  submit.disabled=true
  function convert() {
    if (!source) return
    const w=limit($('img-w').value,max.w), h=limit($('img-h').value,max.h)
    const bits=fromRGBA(source.data,source.w,source.h,w,h,
      {threshold:Number($('img-threshold').value),dither:$('img-dither').checked,invert:$('img-invert').checked})
    result={w,h,bits}
    const preview=$('img-preview'), zoom=Math.max(1,Math.floor(Math.min(300/w,360/h)))
    drawBits(preview,result,ink)
    preview.style.width=w*zoom+'px'
    preview.style.height=h*zoom+'px'
    $('img-empty').hidden=true
    preview.hidden=false
    submit.disabled=false
  }
  $('img-file').onchange=async e=>{
    const file=e.target.files[0]
    if (!file) return
    if (file.size>8*1024*1024) return toast('This picture is larger than 8 MB.')
    if (!file.type.startsWith('image/')) return toast('This file is not a picture.')
    try {
      // Read the size before decoding: a small file can decode to a bitmap of gigabytes.
      // The load event needs only the header; decode() would decode every pixel.
      const url=URL.createObjectURL(file), img=new Image()
      await new Promise((ok,no)=>{img.onload=ok;img.onerror=no;img.src=url}).finally(()=>URL.revokeObjectURL(url))
      const {naturalWidth:iw,naturalHeight:ih}=img
      if (Math.max(iw,ih)>maxSide || iw*ih>maxPixels) {
        return toast('This picture is '+iw+'×'+ih+' px. Use one up to '+maxSide+' px a side and '+maxPixels/1e6+' megapixels.')
      }
      // Shrink large pictures first: the conversion averages pixels, so 512 px is plenty.
      const scale=Math.min(1,512/Math.max(iw,ih))
      const canvas=document.createElement('canvas')
      canvas.width=Math.max(1,Math.round(iw*scale))
      canvas.height=Math.max(1,Math.round(ih*scale))
      const bitmap=await createImageBitmap(img,{resizeWidth:canvas.width,resizeHeight:canvas.height,resizeQuality:'high'})
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      ctx.drawImage(bitmap,0,0)
      bitmap.close()
      source={data:ctx.getImageData(0,0,canvas.width,canvas.height).data,w:canvas.width,h:canvas.height}
      convert()
    } catch { toast('This picture could not be read. Try a PNG or JPEG file.') }
  }
  $('img-threshold').oninput=e=>{$('img-level').textContent=e.target.value;convert()}
  for (const id of ['img-w','img-h','img-dither','img-invert']) $(id).oninput=convert
  for (const id of ['img-w','img-h']) $(id).onchange=e=>{e.target.value=limit(e.target.value,max[id.at(-1)]);convert()}
  return form
}

const tools=[['pencil','pen','Pencil'],['eraser','eraser','Eraser'],['line','line','Line'],['fill','fill','Fill area']]
const actions=[['invert','invert','Invert all pixels'],['clear','trash','Clear'],null,
  ['up','nudge-up','Shift up one pixel'],['down','nudge-down','Shift down one pixel'],
  ['left','nudge-left','Shift left one pixel'],['right','nudge-right','Shift right one pixel'],null,
  ['undo','undo','Undo (⌘Z)'],['redo','redo','Redo (⇧⌘Z)']]
const button = ([id,name,label],kind) => `<button type="button" data-${kind}="${id}" title="${label}" aria-label="${label}">${icon(name)}</button>`

/**
 * Opens the pixel editor for an image {w,h,bits} (bits null for a new, empty drawing).
 * `max` is the display size, `apply({w,h,bits})` receives the result; Cancel discards it.
 */
export function drawDialog(dialog,{w,h,bits,max,ink,heading},apply) {
  let size={w,h}, pixels=bits ? unpack(bits,w,h) : new Uint8Array(w*h), tool='pencil', stroke=null
  const undo=[], redo=[]
  const form=dialog(heading,`<div class="image-grid">
    <div class="pixels"><canvas id="paint" aria-label="Pixel editor"></canvas></div>
    <div class="stack">
      <div class="toolbar">${tools.map(t=>button(t,'tool')).join('')}</div>
      <div class="toolbar">${actions.map(a=>a?button(a,'act'):'<i></i>').join('')}</div>
      ${sizeFields(w,h,max)}
      <p class="note">Draw with the pointer. Line draws from where you press to where you release. Changing the size scales the drawing.</p>
    </div></div>`,()=>apply({...size,bits:pack(pixels,size.w,size.h)}))
  form.closest('dialog').classList.add('wide')
  const canvas=$('paint')
  function render() {
    const {w,h}=size
    const ratio=Math.max(1,Math.round(devicePixelRatio))
    const zoom=Math.max(4,Math.floor(Math.min(440/w,(innerHeight-250)/h)))
    const cell=zoom*ratio
    canvas.width=w*cell
    canvas.height=h*cell
    canvas.style.width=w*zoom+'px'
    canvas.style.height=h*zoom+'px'
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#060810'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.fillStyle=ink
    for (let i=0;i<pixels.length;i++) if (pixels[i]) ctx.fillRect(i%w*cell,Math.floor(i/w)*cell,cell,cell)
    ctx.fillStyle='#ffffff1c'
    for (let x=1;x<w;x++) ctx.fillRect(x*cell,0,1,canvas.height)
    for (let y=1;y<h;y++) ctx.fillRect(0,y*cell,canvas.width,1)
    $('img-w').value=w
    $('img-h').value=h
    form.querySelector('[data-act=undo]').disabled=!undo.length
    form.querySelector('[data-act=redo]').disabled=!redo.length
    for (const b of form.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed',b.dataset.tool===tool)
  }
  const snapshot = () => ({...size,pixels})
  function edit(next) {
    undo.push(snapshot())
    if (undo.length>100) undo.shift()
    redo.length=0
    next()
    render()
  }
  function restore(from,to) {
    if (!from.length) return
    to.push(snapshot())
    ;({pixels,...size}=from.pop())
    render()
  }
  const packed = () => pack(pixels,size.w,size.h)
  const run = {
    invert:()=>edit(()=>pixels=unpack(invert(packed(),size.w,size.h),size.w,size.h)),
    clear:()=>edit(()=>pixels=new Uint8Array(size.w*size.h)),
    up:()=>nudge(0,-1), down:()=>nudge(0,1), left:()=>nudge(-1,0), right:()=>nudge(1,0),
    undo:()=>restore(undo,redo), redo:()=>restore(redo,undo),
  }
  function nudge(dx,dy) { edit(()=>pixels=unpack(shift(packed(),size.w,size.h,dx,dy),size.w,size.h)) }
  for (const b of form.querySelectorAll('[data-act]')) b.onclick=()=>run[b.dataset.act]()
  for (const b of form.querySelectorAll('[data-tool]')) b.onclick=()=>{tool=b.dataset.tool;render()}
  for (const k of ['w','h']) $('img-'+k).onchange=e=>{
    const value=limit(e.target.value,max[k])
    if (value===size[k]) return render()
    const next={...size,[k]:value}
    edit(()=>{
      pixels=unpack(resize(packed(),size.w,size.h,next.w,next.h),next.w,next.h)
      size=next
    })
  }
  const at = e => {
    const r=canvas.getBoundingClientRect()
    return {x:Math.floor((e.clientX-r.left)*size.w/r.width),y:Math.floor((e.clientY-r.top)*size.h/r.height)}
  }
  canvas.onpointerdown=e=>{
    if (e.button!==0) return
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    const p=at(e)
    edit(()=>{
      if (tool==='fill') pixels=flood(pixels,size.w,size.h,p.x,p.y,1)
      else {
        stroke={id:e.pointerId,base:pixels,start:p,last:p}
        if (tool!=='line') pixels=line(pixels,size.w,size.h,p.x,p.y,p.x,p.y,tool==='pencil')
      }
    })
  }
  canvas.onpointermove=e=>{
    if (stroke?.id!==e.pointerId) return
    const p=at(e), {w,h}=size
    // Segments between pointer events keep fast strokes continuous.
    pixels=tool==='line' ? line(stroke.base,w,h,stroke.start.x,stroke.start.y,p.x,p.y,1)
      : line(pixels,w,h,stroke.last.x,stroke.last.y,p.x,p.y,tool==='pencil')
    stroke.last=p
    render()
  }
  canvas.onpointerup=canvas.onpointercancel=()=>stroke=null
  form.onkeydown=e=>{
    if (/INPUT/.test(e.target.tagName) || !(e.ctrlKey||e.metaKey) || e.key.toLowerCase()!=='z') return
    e.preventDefault()
    run[e.shiftKey?'redo':'undo']()
  }
  render()
  return form
}
