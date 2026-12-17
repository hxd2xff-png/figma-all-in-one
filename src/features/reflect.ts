type Options = {
  angle: number
  opacity: number
  length: number
  gap: number
  blur: number
  fade: number
}
const key = 'reflection-v1'

function resolve(node: SceneNode) {
  const raw = node.getPluginData(key)
  if (!raw) return { source: node, old: null, options: null }
  const { id, options } = JSON.parse(raw)
  if (options.angle == null) {
    const legacy: Record<string, number> = {right:0,bottom:90,left:180,top:270}
    options.angle = legacy[options.direction] ?? 90
    delete options.direction
  }
  const source = node.parent?.children.find(child => child.id === id)
  if (!source) throw Error('找不到同级原图层，请重新选择原图生成')
  return { source, old: node, options }
}

export function geometry(w: number, h: number, o: Options) {
  // Reflect across the tangent at the furthest projection of the source rectangle.
  const rad = o.angle * Math.PI / 180
  const clean = (v: number) => Math.abs(v) < 1e-12 ? 0 : v
  const x = clean(Math.cos(rad)), y = clean(Math.sin(rad))
  const span = Math.abs(x)*w + Math.abs(y)*h
  const cross = Math.abs(y)*w + Math.abs(x)*h
  const a = clean(1-2*x*x), b = clean(-2*x*y)
  const flip: Transform = [[a,b,((1-a)*w-b*h)/2],[b,-a,((1+a)*h-b*w)/2]]
  // Mask covers the entire reflected rectangle even when it extends outside the frame.
  const maskTransform: Transform = [
    [x,-y,(w-x*span+y*cross)/2], [y,x,(h-y*span-x*cross)/2]
  ]
  const stop = (position: number, alpha: number) => ({position,color:{r:1,g:1,b:1,a:alpha}})
  const stops = [stop(0,1)]
  if (o.fade < 100) stops.push(stop(o.length*(100-o.fade)/10000,1))
  stops.push(stop(o.length/100,0))
  return {flip,maskTransform,span,cross,stops,dx:x*(span+o.gap),dy:y*(span+o.gap)}
}

function create(node: SceneNode, o: Options) {
  const {source, old} = resolve(node)
  const parent = source.parent
  if (!parent || !['PAGE','FRAME','GROUP','COMPONENT','SECTION'].includes(parent.type)
    || !['RECTANGLE','ELLIPSE','POLYGON','STAR','VECTOR','BOOLEAN_OPERATION','TEXT','FRAME','GROUP','INSTANCE'].includes(source.type)
    || source.locked || node.locked || ('isMask' in source && source.isMask) || !source.width || !source.height)
    throw Error('请选择未锁定的普通图层、画框或实例')
  for (let p: BaseNode | null = parent; p; p = p.parent)
    if (p.type === 'INSTANCE') throw Error('请选择整个实例')
  const w = source.width, h = source.height
  const {flip,maskTransform,span,cross,stops,dx,dy} = geometry(w,h,o)
  const frame = figma.createFrame()
  let copy: SceneNode | undefined
  let mask: RectangleNode | undefined
  try {
    frame.name = source.name + ' · 倒影'
    frame.fills = []
    frame.clipsContent = false
    frame.resize(w,h)
    frame.opacity = o.opacity / 100
    frame.setPluginData(key, JSON.stringify({id:source.id,options:o}))
    mask = figma.createRectangle()
    frame.appendChild(mask)
    mask.resize(span,cross)
    mask.relativeTransform = maskTransform
    mask.name = '渐隐蒙版'
    mask.fills = [{type:'GRADIENT_LINEAR',gradientTransform:[[1,0,0],[0,1,0]],gradientStops:stops}]
    mask.isMask = true
    mask.maskType = 'ALPHA'
    copy = source.clone()
    frame.appendChild(copy)
    copy.relativeTransform = flip
    if (o.blur) frame.effects = [{type:'LAYER_BLUR',blurType:'NORMAL',radius:o.blur,visible:true}]
    parent.insertChild(parent.children.indexOf(old || source),frame)
    if ('layoutMode' in parent && parent.layoutMode !== 'NONE') frame.layoutPositioning = 'ABSOLUTE'
    // Translate along the source's own axes, including rotated or mirrored parents.
    const [[a,b,x],[c,d,y]] = source.relativeTransform
    frame.relativeTransform = [[a,b,x+a*dx+b*dy],[c,d,y+c*dx+d*dy]]
    old?.remove()
    return frame
  } catch (error) {
    copy?.remove()
    mask?.remove()
    frame.remove()
    throw error
  }
}

export async function reflect(o?: Options, token?: number) {
  const selection = figma.currentPage.selection.slice()
  if (!o) {
    const reply = (data: object) => figma.ui.postMessage({type:'reflect-info',token,...data})
    if (!selection.length) return reply({count:0})
    try {
      const {source,options} = resolve(selection[0])
      const info = {count:selection.length,options,w:source.width,h:source.height}
      reply(info)
      const bytes = await source.exportAsync({format:'PNG',useAbsoluteBounds:true,
        constraint:{type:source.width >= source.height ? 'WIDTH':'HEIGHT',value:360}})
      reply({...info,png:figma.base64Encode(bytes)})
    } catch { reply({count:selection.length,error:true}) }
    return
  }
  const results: FrameNode[] = []
  let reason = ''
  for (const node of selection) {
    try { results.push(create(node,o)) }
    catch (e) { reason = e instanceof Error ? e.message : String(e) }
  }
  if (results.length) {
    figma.currentPage.selection = results
    figma.commitUndo()
  }
  figma.notify(!selection.length ? '请先选择图层' : '已生成 ' + results.length + ' 个倒影' +
    (reason ? '，跳过 ' + (selection.length-results.length) + ' 个：' + reason : ''))
}
