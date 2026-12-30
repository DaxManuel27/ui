// Shoot single-folder HTML landing pages at 1440 x 900: the top, then one picture per section. Needs playwright.
//   node tools/shoot_static.mjs <root> <out dir> <prefix> <cdn dir> <page folder> [...]
// Requests to cdn.jsdelivr.net/npm/<name>@<version>/ are answered from <cdn dir>/<name>@<version>/ (npm pack), so it runs offline.
// The same goes for gsap and three.js from cdnjs. WAIT and LIMIT are the settling time and the limit per step, in ms.
import {createRequire} from 'module';import http from 'http';import fs from 'fs';import path from 'path';
const {chromium}=createRequire(import.meta.url)('playwright');
const [root,out,prefix,cdn,...q]=process.argv.slice(2);
const T={html:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript',svg:'image/svg+xml',json:'application/json',webp:'image/webp',png:'image/png',jpg:'image/jpeg',woff2:'font/woff2',glb:'model/gltf-binary',mp4:'video/mp4'};
const type=p=>T[p.split('.').pop()]||'application/octet-stream';
const s=http.createServer((r,w)=>{let p=path.join(root,path.normalize(decodeURIComponent(r.url.split('?')[0])));if(p.endsWith('/'))p+='index.html';fs.readFile(p,(e,d)=>{w.writeHead(e?404:200,{'content-type':type(p)});w.end(e?'':d)})}).listen(0);
const at=`http://localhost:${s.address().port}/`;
const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});const log={};
await Promise.all([0,1].map(async()=>{const c=await b.newContext({viewport:{width:1440,height:900}});
await c.route('https://cdn.jsdelivr.net/npm/**',r=>{const p=path.join(cdn,path.normalize(new URL(r.request().url()).pathname.slice(5)));fs.existsSync(p)?r.fulfill({body:fs.readFileSync(p),contentType:type(p),headers:{'access-control-allow-origin':'*'}}):r.abort()});
await c.route('https://cdnjs.cloudflare.com/ajax/libs/**',r=>{const [lib,v,...f]=new URL(r.request().url()).pathname.slice(11).split('/');const p=lib==='three.js'?`${cdn}/three@0.${v.slice(1)}.0/build/${f.join('/')}`:`${cdn}/${lib}@${v}/dist/${f.join('/')}`;fs.existsSync(p)?r.fulfill({body:fs.readFileSync(p),contentType:'text/javascript',headers:{'access-control-allow-origin':'*'}}):r.abort()});
for(let d;(d=q.shift());){const p=await c.newPage();p.setDefaultTimeout(+process.env.LIMIT||20000);const errs=[];p.on('pageerror',e=>errs.push(String(e).slice(0,90)));p.on('requestfailed',r=>errs.push('net '+r.url().slice(0,90)));const name=`${out}/${prefix}-${path.basename(d)}`;try{
await p.goto(at+d+'/',{waitUntil:'load'});await p.waitForTimeout(+process.env.WAIT||3000);await p.screenshot({path:`${name}-0.jpg`,type:'jpeg',quality:92});
const {H,tops}=await p.evaluate(()=>{const H=document.documentElement.scrollHeight;return{H,tops:[...document.querySelectorAll('section,footer,main>*,main>div>*,body>div>*')].map(x=>x.getBoundingClientRect()).filter(r=>r.height>300&&r.width>900).flatMap(r=>{const a=[];for(let y=r.top+scrollY;y<r.bottom+scrollY-350;y+=900)a.push(Math.round(y));return a})}});
let ys=[];for(const y of tops.sort((a,b)=>a-b)){const v=Math.min(y,H-900);if(v-(ys.at(-1)??0)>=600)ys.push(v)}
if(ys.length>7)ys=Array.from({length:7},(_,i)=>ys[Math.round(i*(ys.length-1)/6)]);
let n=1,y0=0;await p.mouse.move(1400,450);for(const y of ys){for(;y0<y;){y0=Math.min(y,y0+700);await p.evaluate(y=>window.scrollTo({top:y,behavior:'instant'}),y0);await p.waitForTimeout(100)}
await p.waitForTimeout(1200);await p.screenshot({path:`${name}-${n++}.jpg`,type:'jpeg',quality:92})}log[d]=[n,H,...errs.slice(0,2)]}catch(e){log[d]=['ERR',String(e).slice(0,120),...errs.slice(0,2)]}await p.close()}}));
for(const [k,v] of Object.entries(log))console.log(path.basename(k),...v);await b.close();s.close();
