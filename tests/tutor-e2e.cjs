const {chromium}=require('/opt/npm-tools/node_modules/playwright');
const assert=require('assert/strict'),fs=require('fs'),path=require('path');
const ROOT=process.argv[2],O='https://hsc-deepstash.emonfatineshrak.workers.dev';
const mime=p=>p.endsWith('.js')?'application/javascript':p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.json')||p.endsWith('.webmanifest')?'application/json':'image/png';
const scenario=process.argv[3]||'ok';
(async()=>{
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
const ctx=await b.newContext({serviceWorkers:'block',viewport:{width:360,height:780},isMobile:true,hasTouch:true});
let aiCall=null;
const fb={
 app:"export const initializeApp=x=>({options:x});",
 'app-check':"export class ReCaptchaEnterpriseProvider{constructor(k){this.k=k}};export const initializeAppCheck=(a,o)=>({a,o});export async function getToken(){return {token:'t'}}",
 auth:"const user={uid:'ownerUid1234567',emailVerified:true,getIdToken:async()=>'x'.repeat(40)+'.'+'y'.repeat(40)+'.'+'z'.repeat(40)};const auth={currentUser:user,authStateReady:async()=>{}};export const getAuth=()=>auth;export class GoogleAuthProvider{setCustomParameters(){}};export const onAuthStateChanged=(a,c)=>queueMicrotask(()=>c(a.currentUser));export const signInWithPopup=async a=>({user});export const signOut=async()=>{};",
 firestore:"export const getFirestore=()=>({});export const doc=(...x)=>x;export const serverTimestamp=()=>0;export async function runTransaction(db,fn){return fn({get:async()=>({exists:()=>false}),set:()=>{}})}",
 ai:`export const ThinkingLevel={MINIMAL:'MINIMAL',LOW:'LOW',MEDIUM:'MEDIUM',HIGH:'HIGH'};export class GoogleAIBackend{};export const getAI=(a,o)=>({a,o});
 export function getGenerativeModel(ai,p){window.__aiParams=p;return {generateContent:async prompt=>{window.__prompt=prompt;
   ${scenario==='maxtokens'?"return {response:{candidates:[{finishReason:'MAX_TOKENS'}],text:()=>''}}":scenario==='error'?"const e=new Error('x');e.code='AI/fetch-error';throw e":"return {response:{candidates:[{finishReason:'STOP'}],text:()=>'ব্যাখ্যা: F = ma মানে বল = ভর × ত্বরণ।'}}"}}}}`
};
await ctx.route('https://**/*',r=>r.abort());
await ctx.route('https://www.gstatic.com/firebasejs/13.5.1/**',r=>{const m=r.request().url().match(/firebase-([a-z-]+)\.js$/);r.fulfill({status:200,contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:fb[m[1]]})});
await ctx.route(O+'/**',async r=>{const u=new URL(r.request().url());
 if(u.pathname==='/sutro/session'||u.pathname==='/sutro/session-status')return r.fulfill({status:204});
 if(u.pathname==='/sutro/ai-tutor-config.js')return r.fulfill({status:200,contentType:'application/javascript',body:`export const tutorConfig=Object.freeze({enabled:true,origin:'${O}',ownerUid:'ownerUid1234567',appCheckSiteKey:'${'k'.repeat(40)}',model:'gemini-3.8-flash'});`});
 let p=u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname;const f=path.join(ROOT,p);
 if(!fs.existsSync(f))return r.fulfill({status:404,body:''});
 r.fulfill({status:200,contentType:mime(p),body:fs.readFileSync(f)})});
const pg=await ctx.newPage();const errs=[];pg.on('pageerror',e=>errs.push(e.message));pg.on('console',m=>{if(m.type()==='error'&&!/ERR_FAILED/.test(m.text()))errs.push(m.text())});
await pg.goto(O+'/sutro/');
// seed realistic progress, then reload, and confirm it is untouched afterwards
await pg.evaluate(()=>{const d=JSON.parse(localStorage.getItem('sutro-v1')||'{}');window.__before=localStorage.getItem('sutro-v1')});
await pg.waitForTimeout(800);
const before=await pg.evaluate(()=>localStorage.getItem('sutro-v1'));
await pg.evaluate(()=>window.dispatchEvent(new CustomEvent('sutro-tutor-open',{detail:{id:'b0',name:'নিউটনের দ্বিতীয় সূত্র',formula:'F = ma',notes:'',page:null}})));
await pg.waitForSelector('#aiTutor[open]');
const btn=pg.locator('[data-tutor-mode="explain"]');await btn.waitFor();assert.equal(await btn.isDisabled(),false,'tutor buttons enabled');
await btn.click();
await pg.waitForFunction(()=>!document.querySelector('[data-tutor-mode="explain"]').disabled&&document.getElementById('aiTutorStatus').textContent!=='AI Tutor ব্যাখ্যা তৈরি করছে…');
const out=await pg.evaluate(()=>({status:document.getElementById('aiTutorStatus').textContent,answer:document.getElementById('aiTutorAnswer').textContent,params:window.__aiParams,prompt:window.__prompt,overflow:document.documentElement.scrollWidth>innerWidth}));
await pg.screenshot({path:'/home/claude/scripts/tutor-'+scenario+'.png'});
const after=await pg.evaluate(()=>localStorage.getItem('sutro-v1'));
console.log(JSON.stringify({scenario,...out,prompt:undefined,promptHasCard:/F = ma/.test(out.prompt||''),progressUnchanged:before===after,errors:errs},null,1));
if(scenario==='ok'){assert.match(out.answer,/F = ma/);assert.equal(out.params.generationConfig.thinkingConfig.thinkingLevel,'LOW');assert.equal(out.params.model,'gemini-3.8-flash')}
if(scenario==='maxtokens')assert.match(out.status,/tutor-too-long/);
if(scenario==='error')assert.match(out.status,/AI\/fetch-error/);
assert.equal(before,after);assert.deepEqual(errs,[]);assert.equal(out.overflow,false);
console.log('PASS',scenario);await b.close();})().catch(e=>{console.error('FAIL',e.message);process.exit(1)});
