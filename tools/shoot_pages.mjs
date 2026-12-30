// Shoot each Landing Page Atlas design at 1440 x 900, one picture per section. Needs playwright.
//   node tools/shoot_pages.mjs <landing-page-atlas checkout> <out dir>
import {createRequire} from 'module';import http from 'http';import fs from 'fs';import path from 'path';
const { chromium } = createRequire(import.meta.url)('playwright');
const [R, OUT] = process.argv.slice(2);
const T={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml'};
const s=http.createServer((q,r)=>{let p=path.join(R,decodeURIComponent(q.url.split('?')[0]));if(p.endsWith('/'))p+='index.html';fs.readFile(p,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':T[path.extname(p)]||'application/octet-stream'});r.end(d)})}).listen(8931);
const only=process.argv.slice(4);let q=fs.readdirSync(R+'/designs').filter(d=>!only.length||only.includes(d.slice(0,2)));const b=await chromium.launch();const meta={};
await Promise.all([0,1,2,3].map(async()=>{const c=await b.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});for(let d;d=q.shift();){const p=await c.newPage();try{await p.goto(`http://localhost:8931/designs/${d}/`,{waitUntil:'load',timeout:20000});await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(1200);
const {tops,H,t}=await p.evaluate(()=>{const H=document.documentElement.scrollHeight;const e=[...document.querySelectorAll('section,footer,main>*')].map(x=>x.getBoundingClientRect()).filter(r=>r.height>240&&r.width>900);return{H,t:document.title,tops:e.flatMap(r=>{const a=[];for(let y=r.top+scrollY;y<r.bottom+scrollY-300;y+=900)a.push(Math.round(y));return a})}});
const ys=[0];for(const y of tops.sort((a,b)=>a-b)){const v=Math.min(y,H-900);if(v-ys.at(-1)>=560)ys.push(v)}
let n=0;for(const y of ys.slice(0,9)){await p.evaluate(y=>window.scrollTo({top:y,behavior:'instant'}),y);await p.waitForTimeout(n?1100:900);await p.screenshot({path:`${OUT}/atlas-${d}-${n++}.png`})}meta[d]={n,H,t}}catch(e){meta[d]={err:String(e).slice(0,200)}}await p.close()}}));
console.log(Object.keys(meta).length,Object.entries(meta).filter(x=>x[1].err),Object.values(meta).map(x=>x.n).join(' '));await b.close();s.close();
