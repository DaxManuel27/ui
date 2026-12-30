// Shoot OpenLandingPage templates from their live demos at 1440 x 900, one picture per section below the first. Needs playwright.
//   node tools/shoot_openlanding.mjs <out dir> <slug> [<slug> ...]
import {createRequire} from 'module';const {chromium}=createRequire(import.meta.url)('playwright');
const [out, ...slugs] = process.argv.slice(2);
const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});
const q=[...slugs];const log={};
await Promise.all([0,1,2].map(async()=>{const c=await b.newContext({viewport:{width:1440,height:900}});
for(let d;(d=q.shift());){const p=await c.newPage();await p.addInitScript(()=>{const k=()=>{for(const e of document.querySelectorAll('olp-template-bar'))e.remove()};new MutationObserver(k).observe(document,{childList:true,subtree:true})});p.setDefaultTimeout(25000);try{
await p.goto(`https://www.openlanding.page/templates/${d}`,{waitUntil:'load',timeout:25000});await p.waitForTimeout(2500);
const {H,tops}=await p.evaluate(()=>{const H=document.documentElement.scrollHeight;return{H,tops:[...document.querySelectorAll('section,footer,main>*,main>div>*')].map(x=>x.getBoundingClientRect()).filter(r=>r.height>300&&r.width>900).flatMap(r=>{const a=[];for(let y=r.top+scrollY;y<r.bottom+scrollY-350;y+=900)a.push(Math.round(y));return a})}});
let ys=[];for(const y of tops.sort((a,b)=>a-b)){const v=Math.min(y,H-900);if(v-(ys.at(-1)??0)>=600)ys.push(v)}
if(ys.length>8)ys=Array.from({length:8},(_,i)=>ys[Math.round(i*(ys.length-1)/7)]);
let n=1,at=0;await p.mouse.move(1400,450);for(const y of ys){for(;at<y;){at=Math.min(y,at+700);await p.evaluate(y=>window.scrollTo({top:y,behavior:'instant'}),at);await p.waitForTimeout(120)}
await p.waitForTimeout(1300);await p.screenshot({path:`${out}/olp-${d}-${n++}.jpg`,type:'jpeg',quality:92})}log[d]={n:n-1,H}}catch(e){log[d]={err:String(e).slice(0,120)}}await p.close()}}));
console.log(JSON.stringify(log),'left',q.join(' '));await b.close();
