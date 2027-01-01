// Run with Node.js 20+ using: node --test stylekit.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const manifest = require("./manifest.json");
const source = fs.readFileSync(__dirname + "/" + manifest.main, "utf8");
const ctx = vm.createContext({});
vm.runInContext(source, ctx);
const plain = x => JSON.parse(JSON.stringify(x));
const red = ctx.solid("#FF0000");
const tile = {id:"1", fills:red};
const run = {fontName:{family:"Inter",style:"Bold"},fontSize:24,
  lineHeight:{unit:"PIXELS",value:32},letterSpacing:{unit:"PERCENT",value:-1},fills:red};
const text = {id:"2",type:"TEXT",getStyledTextSegments:()=>[run,
  {...run,fontSize:32, fontName:{family:"Manrope",style:"Medium"},fills:ctx.solid("#FAFAFA")},run]};

test("offline manifest and UI script", () => {
  assert.deepEqual(manifest.networkAccess.allowedDomains, ["none"]);
  const html = fs.readFileSync(__dirname + "/" + manifest.ui, "utf8");
  new vm.Script(html.match(/<script>([\s\S]+)<\/script>/)[1]);
});
test("no selection", () => {
  assert.deepEqual(plain(ctx.scan([])),{layers:0,colors:[],styles:[]});
});
test("nested selection, duplicates, hidden children and transparent paints", () => {
  const d=ctx.scan([{id:"group",children:[tile,{id:"hidden",visible:false,children:[text]},
    {id:"3",fills:ctx.solid("#000000",0),strokes:ctx.solid("#FF0000",0.5)},
    {id:"4",opacity:0,fills:ctx.solid("#FFFFFF")}]},tile]);
  assert.equal(d.layers,3);
  assert.deepEqual(plain(d.colors),[{hex:"#FF0000",alpha:100},{hex:"#FF0000",alpha:50}]);
  assert.equal(d.styles.length,0);
});
test("gradient stops and invisible paints", () => {
  const d=ctx.scan([{id:"g",fills:[{type:"GRADIENT_LINEAR",opacity:0.5,gradientStops:[
    {color:{r:0,g:0.5,b:1,a:0.5}}]}, {...red[0],visible:false},{type:"IMAGE"}]}]);
  assert.deepEqual(plain(d.colors),[{hex:"#0080FF",alpha:25}]);
});
test("mixed text, ordering and repeated styles", () => {
  const d=ctx.scan([text]);
  assert.equal(d.colors.length,2);
  assert.deepEqual(plain(d.styles.map(s=>s.size)),[32,24]);
  assert.deepEqual(plain(d.styles[1]),{family:"Inter",style:"Bold",size:24,line:"32 px",tracking:"-1%"});
});
test("placement to the right of other frames", () => {
  const roots=[{absoluteBoundingBox:{x:1,y:20,width:30}}];
  assert.deepEqual(plain(ctx.placement({children:[{absoluteBoundingBox:{x:200,width:300}}]},roots)),{x:620,y:20});
});
test("plugin messages, dark theme and missing font fallback", async () => {
  const nodes=[],messages=[];
  const create=()=>{const n={children:[],appendChild(c){this.children.push(c)},resize(w,h){this.width=w;this.height=h}};
    nodes.push(n);return n};
  const page={id:"p",selection:[text],children:[]};
  const figma={currentPage:page,showUI(){},on(){},ui:{postMessage:m=>messages.push(m)},
    loadFontAsync:async f=>{if(f.family==="Manrope")throw Error("missing")},
    createFrame:create,createText:create,createRectangle:create,viewport:{scrollAndZoomIntoView(){}},
    closePlugin:m=>messages.push(m)};
  vm.runInNewContext(source,{figma,__html__:""});
  await figma.ui.onmessage({type:"refresh"});
  assert.equal(messages[0].styles,2);
  await figma.ui.onmessage({type:"build",typefaces:true,dark:true,title:"Test"});
  assert.equal(page.selection[0].name,"StyleKit / Test");
  assert.equal(ctx.asHex(page.selection[0].fills[0].color),"#16191E");
  assert(nodes.some(n=>n.characters==="Типографика"));
  assert(!nodes.some(n=>n.characters==="Палитра"));
  assert.match(messages.at(-1),/Inter/);
});
