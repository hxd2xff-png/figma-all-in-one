const assert = require('node:assert/strict')
const { geometry, reflect } = require('./.reflect.cjs')
const opts = { angle:90, gap:5, length:60, opacity:40, fade:100, blur:0 }
for (const [angle, x, y] of [[270,0,-55],[90,0,55],[180,-105,0],[0,105,0]]) {
  const g = geometry(100,50,{...opts,angle})
  assert.deepEqual([g.dx,g.dy],[x,y])
  assert.deepEqual(g.flip, x ? [[-1,0,100],[0,1,0]] : [[1,0,0],[0,-1,50]])
  assert.deepEqual(g.stops.map(s=>[s.position,s.color.a]),
    [[0,1],[0.6,0]])
}
for (const angle of [15,34.5,135,226,315]) {
  const g = geometry(100,50,{...opts,angle})
  const rad = angle*Math.PI/180, x=Math.cos(rad), y=Math.sin(rad)
  const [[a,b],[c,d]]=g.flip
  assert.ok(Math.abs(a*x+b*y+x)<1e-9 && Math.abs(c*x+d*y+y)<1e-9)
  assert.ok(Math.abs(g.dx*x+g.dy*y-g.span-5)<1e-9)
  assert.ok(Math.abs(g.maskTransform[0][0]-x)<1e-9 && Math.abs(g.maskTransform[1][0]-y)<1e-9)
}
function container(type) {
  return {
    type, children:[],
    insertChild(i,n) { this.children.splice(i,0,n); n.parent=this },
    appendChild(n) { this.insertChild(this.children.length,n) },
    remove() { this.parent.children.splice(this.parent.children.indexOf(this),1) },
    resize(w,h) { this.width=w; this.height=h },
    getPluginData() { return this.data || '' },
    setPluginData(k,v) { this.data=v }
  }
}
const page = container('PAGE')
global.figma = {currentPage:page,createFrame:()=>container('FRAME'),
  createRectangle:()=>container('RECTANGLE'),commitUndo(){},notify(){}}
for (const id of ['a','b']) page.appendChild({...container('RECTANGLE'),id,
  width:100,height:50,relativeTransform:[[0,-1,200],[1,0,10]],clone(){return container('RECTANGLE')}})
page.selection=page.children.slice()
async function test() {
  await reflect(opts)
  assert.equal(page.children.length,4)
  assert.equal(page.selection.length,2)
  const frame=page.selection[0]
  assert.deepEqual(frame.relativeTransform,[[0,-1,145],[1,0,10]])
  assert.equal(frame.children[0].maskType,'ALPHA')
  assert.equal(frame.opacity,0.4)
  await reflect({...opts,angle:0,blur:6})
  assert.equal(page.children.length,4)
  assert.ok(!page.children.includes(frame))
  assert.equal(page.selection[0].effects[0].radius,6)
  assert.deepEqual(page.selection[0].relativeTransform,[[0,-1,200],[1,0,115]])
  console.log('倒影四向变换、渐隐、旋转、批量与更新通过')
}
test().catch(error=>{console.error(error);process.exitCode=1})
