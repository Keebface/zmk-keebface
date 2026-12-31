const modules = new Map()
const instances = new WeakMap()

async function load(id) {
  const response = await fetch('./wasm/' + id + '.wasm')
  if (!response.ok) throw Error('Could not load ' + id)
  return WebAssembly.compile(await response.arrayBuffer())
}

export async function prepare(effects) {
  await Promise.all(['widgets',...Object.keys(effects)].map(async key => modules.set(key,await load(key))))
}

function instance(key) {
  const api = new WebAssembly.Instance(modules.get(key)).exports
  api._initialize()
  return api
}

// Widget styles and the layer name are fixed per instance; a change makes a new instance.
function configure(api, item, info, label) {
  const index = info.styles ? info.styles.findIndex(s => s.id === item.style) : -1
  api.style(info.id, Math.max(index, 0))
  if (Number.isInteger(item.layers)) api.layers(item.layers)
  const bytes = new TextEncoder().encode(label ?? '').subarray(0, 23)
  const buffer = new Uint8Array(api.memory.buffer, api.label(), 24)
  buffer.fill(0)
  buffer.set(bytes)
}

export function paint(canvas, item, time, ink, info, value, label) {
  const {w,h,key,ms,flip,invert,style,layers} = item
  const token = [key,w,h,ms,flip,invert,ink,style,layers,label].join()
  let state = instances.get(canvas)
  if (state?.token !== token) {
    const api = instance(info ? 'widgets' : key)
    canvas.width=w
    canvas.height=h
    state={token,api,frame:-1,origin:time,ctx:canvas.getContext('2d')}
    if (info) configure(api, item, info, label)
    else state.pixels=new Uint8Array(api.memory.buffer,api.start(w,h),w*h)
    instances.set(canvas,state)
  }
  const {ctx,api,pixels}=state
  if (info) {
    const rows = new Uint32Array(api.memory.buffer,api.widget(info.id,value,time),h)
    ctx.clearRect(0,0,w,h)
    ctx.fillStyle=ink
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) if ((rows[y]>>>x)&1) ctx.fillRect(x,y,1,1)
  } else {
    const frame = Math.floor((time-state.origin)/ms)
    if (frame === state.frame) return
    state.frame=frame
    api.render(frame)
    ctx.clearRect(0,0,w,h)
    ctx.fillStyle=ink
    for (let i=0;i<pixels.length;i++) {
      if (pixels[flip ? pixels.length-i-1 : i] !== Number(invert)) ctx.fillRect(i%w,Math.floor(i/w),1,1)
    }
  }
}
