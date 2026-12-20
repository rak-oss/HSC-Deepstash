const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
(async()=>{
const server=spawn('python',['-m','http.server','8765','--bind','127.0.0.1'],{stdio:'ignore'});
let browser;
try{
  await new Promise(r=>setTimeout(r,300));
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  const context=await browser.newContext({serviceWorkers:'block'});
  const modules={
    'app':"export const initializeApp=x=>x;",
    'auth':`let callback; const auth={currentUser:null}; export const getAuth=()=>auth; export class GoogleAuthProvider{}; export function onAuthStateChanged(a,c){callback=c;queueMicrotask(()=>c(a.currentUser))}; export async function signInWithPopup(a){a.currentUser={uid:'mock-uid'};callback(a.currentUser);return {user:a.currentUser}}; export async function signOut(a){a.currentUser=null;callback(null)};`,
    'firestore':`export const getFirestore=()=>({});export const doc=(...x)=>x;export const serverTimestamp=()=>0;export async function runTransaction(db,fn){const remote=window.__mockCloud??null;let written;const out=await fn({get:async()=>({exists:()=>remote!==null,data:()=>remote}),set:(r,v)=>{written=v}});if(written)window.__mockCloud=written;return out;}`
  };
  await context.route('https://www.gstatic.com/firebasejs/13.5.1/**',async route=>{
    const match=route.request().url().match(/firebase-(app|auth|firestore)\.js$/);
    await route.fulfill({status:200,contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:modules[match[1]]});
  });
  await context.route('https://**/*',r=>r.abort());
  // More recently registered routes take precedence; allow SDK mocks after general network block.
  await context.route('https://www.gstatic.com/firebasejs/13.5.1/**',async route=>{
    const match=route.request().url().match(/firebase-(app|auth|firestore)\.js$/);
    await route.fulfill({status:200,contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:modules[match[1]]});
  });
  const page=await context.newPage(); const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:8765/sutro/');
  await page.waitForFunction(()=>window.sutroSyncBridge);
  await page.locator('#openSettings').click();
  await page.locator('#cloudLogin').click();
  await page.waitForFunction(()=>document.getElementById('cloudStatus').textContent==='সিঙ্ক হয়েছে।');
  const initial=await page.evaluate(()=>({remote:window.__mockCloud,local:JSON.parse(localStorage.getItem('sutro-v1'))}));
  assert.equal(initial.remote.revision,1);
  assert.deepEqual(JSON.parse(initial.remote.payload).cards,{});
  // Simulate cloud progress made on another device; the first device has not changed.
  await page.evaluate(()=>{let p=JSON.parse(window.__mockCloud.payload);p.cards.b1={l:1,due:p.day+1,w:0};p.intro=1;window.__mockCloud={...window.__mockCloud,payload:JSON.stringify(p),revision:2}});
  await page.locator('#cloudSync').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('sutro-v1')).cards.b1?.l===1);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('sutro-cloud-recovery-v1')).cards),{});
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('sutro-v1')).cards.b1.l),1);
  // Remote progress should not reset an active study session automatically.
  await page.locator('#prefsDone').click();
  await page.evaluate(()=>{let p=JSON.parse(window.__mockCloud.payload);p.cards.b2={l:2,due:p.day+3,w:0};p.intro=2;window.__mockCloud={...window.__mockCloud,payload:JSON.stringify(p),revision:3};window.dispatchEvent(new Event('online'))});
  await page.waitForFunction(()=>!document.getElementById('cloudNotice').hidden);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('sutro-v1')).cards.b2),undefined);
  await page.locator('#cloudOpen').click();
  await page.locator('#cloudSync').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('sutro-v1')).cards.b2?.l===2);
  // Existing progress was never lost; app remains functional.
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('sutro-v1')).cards.b1.l),1);
  assert.deepEqual(errors,[]);
  console.log('Browser simulation: sign-in, initial upload, remote restore, recovery copy, deferred pull, explicit pull, no page errors passed.');
}finally{await browser?.close();server.kill()}
})().catch(e=>{console.error(e);process.exit(1)});
