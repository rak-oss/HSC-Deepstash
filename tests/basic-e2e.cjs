const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const ROOT=process.argv[2],O='https://hsc-deepstash.emonfatineshrak.workers.dev';
const mime=p=>p.endsWith('.js')?'application/javascript':p.endsWith('.html')?'text/html; charset=utf-8':'application/octet-stream';
const fb=signedIn=>({
 app:"export const initializeApp=x=>({options:x});",
 auth:`const listeners=[];const user=${signedIn?"{uid:'ownerUid1234567',async getIdToken(){return 'tok'},async getIdTokenResult(){return {token:'tok',expirationTime:new Date(Date.now()+3.4e6).toUTCString()}}}":'null'};
  const auth={currentUser:user,async authStateReady(){},async signOut(){auth.currentUser=null;window.__signedOut=true;listeners.forEach(f=>f(null))}};
  export const getAuth=()=>auth;export class GoogleAuthProvider{};export const signInWithPopup=async()=>({user});
  export const signOut=a=>a.signOut();export const onAuthStateChanged=(a,f)=>{listeners.push(f);queueMicrotask(()=>f(a.currentUser))};`,
 firestore:"export const getFirestore=()=>({});export const doc=(...x)=>x;export const serverTimestamp=()=>0;export async function runTransaction(d,fn){return fn({get:async()=>({exists:()=>false}),set:()=>{}})}"});
async function run(name,{signedIn,session,status=204},check){
 const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
 const ctx=await b.newContext({serviceWorkers:'block',viewport:{width:360,height:780},isMobile:true});
 await ctx.route('https://**/*',r=>r.abort());
 await ctx.route('https://www.gstatic.com/firebasejs/13.5.1/**',r=>{const m=r.request().url().match(/firebase-([a-z-]+)\.js$/);r.fulfill({status:200,contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:fb(signedIn)[m[1]]})});
 const hits=[];
 await ctx.route(O+'/**',r=>{const u=new URL(r.request().url());hits.push(r.request().method()+' '+u.pathname);
  if(u.pathname==='/sutro/session')return r.fulfill({status:session,headers:session===503?{'X-Sutro-Error':'key-status-503'}:{}});
  if(u.pathname==='/sutro/session-status')return r.fulfill({status});
  if(u.pathname==='/sutro/logout')return r.fulfill({status:204});
  let p=u.pathname;if(p==='/sutro/')p=hits.filter(h=>h==='GET /sutro/').length>1?'/sutro/index.html':'/basic/index.html';
  if(p==='/sutro/cloud-sync.js'&&hits.filter(h=>h==='GET /sutro/').length<2)p='/basic/cloud-sync.js';
  const f=path.join(ROOT,p);r.fulfill(fs.existsSync(f)?{status:200,contentType:mime(p),body:fs.readFileSync(f)}:{status:404,body:''})});
 const pg=await ctx.newPage();const errs=[];pg.on('pageerror',e=>errs.push(e.message));
 await pg.goto(O+'/sutro/');await pg.waitForTimeout(1500);
 const out=await pg.evaluate(()=>({bar:document.getElementById('aiSessionBar')?.textContent?.trim(),barHidden:document.getElementById('aiSessionBar')?.hidden,retry:!document.querySelector('#aiSessionBar button')?.hidden,login:!document.querySelector('#aiSessionBar a')?.hidden,isFullApp:!!document.getElementById('aiTutor'),cards:document.body.innerText.includes('৬৩২')||document.body.innerText.includes('কার্ড'),overflow:document.documentElement.scrollWidth>innerWidth}));
 console.log(name,JSON.stringify({...out,hits:hits.filter(h=>h.includes('session')||h==='GET /sutro/'),errs}));
 await check(out,hits,pg,errs);await pg.screenshot({path:'/home/claude/scripts/basic-'+name+'.png'});await b.close();
}
(async()=>{
 await run('recovers',{signedIn:true,session:204},(o,h,pg,e)=>{assert.equal(o.isFullApp,true,'redirected into full app');assert.equal(h.filter(x=>x==='GET /sutro/').length,2);assert.deepEqual(e,[])});
 await run('server-503',{signedIn:true,session:503},(o,h,pg,e)=>{assert.equal(o.isFullApp,false);assert.equal(o.barHidden,false);assert.match(o.bar,/503 · key-status-503/);assert.equal(o.retry,true);assert.equal(o.cards,true,'study still usable');assert.equal(o.overflow,false);assert.deepEqual(e,[])});
 await run('cookie-blocked',{signedIn:true,session:204,status:401},(o,h)=>{assert.equal(o.isFullApp,false);assert.match(o.bar,/cookie-not-stored/);assert.equal(h.filter(x=>x==='GET /sutro/').length,1,'no redirect')});
 await run('signed-out',{signedIn:false,session:204},(o,h)=>{assert.equal(o.login,true);assert.equal(h.some(x=>x.includes('POST /sutro/session')),false,'no mint when signed out')});
 console.log('PASS basic page recovery');
})().catch(e=>{console.error('FAIL',e.message);process.exit(1)});
