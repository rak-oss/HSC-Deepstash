// Unit tests for sutro/session-recovery.js with fake Firebase auth and server.
import assert from 'node:assert/strict';
const store=new Map();
globalThis.sessionStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
let replaced=[];globalThis.location={replace:u=>replaced.push(u)};
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true,writable:true});
const {createSessionManager,STATES}=await import('../sutro/session-recovery.js');
let n=0;const eq=(a,b,m)=>{assert.equal(a,b,m);n++};const ok=(x,m)=>{assert.ok(x,m);n++};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function fakeAuth(uid='owner'){
  const a={currentUser:uid?{uid,refreshes:0,async getIdTokenResult(){return{token:'t-'+this.refreshes,expirationTime:new Date(Date.now()+55*60e3).toUTCString()}},async getIdToken(force){if(force)this.refreshes++;return 't-'+this.refreshes}}:null,
    async authStateReady(){},async signOut(){log.push('firebase-signOut');a.currentUser=null}};return a;}
let log=[];
function server(plan){ // plan: array of statuses for /sutro/session, status for status endpoint
  const calls=[];let i=0;
  const f=async(url,init={})=>{calls.push(url+(init.method?' '+init.method:''));log.push(url);
    if(url==='/sutro/session'){const s=plan.session[Math.min(i++,plan.session.length-1)];if(plan.delay)await sleep(plan.delay);if(s==='throw')throw new TypeError('net');return new Response(null,{status:s,headers:s===503?{'X-Sutro-Error':'key-status-503'}:{}})}
    if(url==='/sutro/session-status')return new Response(null,{status:plan.status??204});
    if(url==='/sutro/logout'){return new Response(null,{status:plan.logout??204})}
    throw Error('unexpected '+url)};
  f.calls=calls;return f;}
const reset=()=>{store.clear();replaced=[];log=[];navigator.onLine=true};

// 1. happy path: ready, confirmed via status
reset();let f=server({session:[204]});let states=[];let m=createSessionManager({auth:fakeAuth(),fetcher:f,onState:s=>states.push(s)});
eq(await m.ensure(),'ready');eq(states.at(-1),STATES.READY);eq(f.calls.join(','),'/sutro/session POST,/sutro/session-status');
// 2. single-flight: five triggers at once -> one mint
reset();f=server({session:[204],delay:30});m=createSessionManager({auth:fakeAuth(),fetcher:f});
const r=await Promise.all([m.ensure(),m.ensure(),m.ensure({manual:true}),m.ensure(),m.ensure()]);
eq(new Set(r).size,1);eq(f.calls.filter(c=>c.startsWith('/sutro/session POST')).length,1,'one mint only');
// 3. 401 -> one forced refresh retry, then ready
reset();const a3=fakeAuth();f=server({session:[401,204]});m=createSessionManager({auth:a3,fetcher:f});
eq(await m.ensure(),'ready');eq(a3.currentUser.refreshes,1,'token force-refreshed once');
// 4. 401 twice -> error, no loop
reset();f=server({session:[401,401,401]});m=createSessionManager({auth:fakeAuth(),fetcher:f});
eq(await m.ensure(),'error');eq(f.calls.filter(c=>c.startsWith('/sutro/session POST')).length,2,'max two mints');
// 5. 403 -> denied, no retry
reset();f=server({session:[403]});m=createSessionManager({auth:fakeAuth(),fetcher:f});
eq(await m.ensure(),'denied');eq(f.calls.length,1);
// 6. 503 -> error with code; automatic retry within cooldown skipped; manual retry allowed
reset();f=server({session:[503,204]});states=[];const details=[];m=createSessionManager({auth:fakeAuth(),fetcher:f,onState:(s,d)=>{states.push(s);details.push(d)}});
eq(await m.ensure(),'error');ok(details.at(-1).includes('503 · key-status-503'));
eq(await m.ensure(),'cooldown','auto retry blocked by cooldown');eq(f.calls.length,1);
eq(await m.ensure({manual:true}),'ready','manual retry ignores cooldown');
// 7. cookie not stored (blocked) -> error, not a blind redirect
reset();f=server({session:[204],status:401});m=createSessionManager({auth:fakeAuth(),fetcher:f});
eq(await m.ensure(),'error');eq(m.detail,'cookie-not-stored');
// 8. offline -> no request
reset();navigator.onLine=false;f=server({session:[204]});m=createSessionManager({auth:fakeAuth(),fetcher:f});
eq(await m.ensure(),'offline');eq(f.calls.length,0);navigator.onLine=true;
// 9. signed out -> no request
reset();f=server({session:[204]});m=createSessionManager({auth:fakeAuth(null),fetcher:f});
eq(await m.ensure(),'signed-out');eq(f.calls.length,0);
// 10. account switch during mint -> result discarded
reset();const a10=fakeAuth();f=server({session:[204],delay:40});m=createSessionManager({auth:a10,fetcher:f});
const p10=m.ensure();await sleep(10);a10.currentUser={...a10.currentUser,uid:'someone-else'};eq(await p10,'stale');
// 11. recoverToApp: redirects once; landing on basic again within window -> error, no second redirect
reset();f=server({session:[204]});m=createSessionManager({auth:fakeAuth(),fetcher:f});
eq(await m.recoverToApp(),'ready');eq(replaced.join(),'/sutro/');
const m2=createSessionManager({auth:fakeAuth(),fetcher:server({session:[204]})});
eq(await m2.recoverToApp(),'error','loop guard');eq(replaced.length,1,'no second redirect');
// 12. logout waits for the in-flight mint, then server logout, then Firebase signOut
reset();const a12=fakeAuth();f=server({session:[204],delay:50});m=createSessionManager({auth:a12,fetcher:f});
const pending=m.ensure();await sleep(5);await m.logout();
eq(await pending,'stale','late mint result ignored');
const order=log.filter(x=>x!=='/sutro/session-status');
eq(order.join(','),'/sutro/session,/sutro/logout,firebase-signOut','mint settles, then logout, then signOut');
eq(m.state,STATES.LOGGED_OUT);eq(await m.ensure(),'stale','no recovery after logout');
// 13. logout failure -> error state, Firebase still signed in, can retry
reset();const a13=fakeAuth();f=server({session:[204],logout:503});m=createSessionManager({auth:a13,fetcher:f});
await assert.rejects(m.logout());n++;ok(a13.currentUser,'not signed out when server logout failed');eq(m.state,STATES.ERROR);
// 14. cross-tab: logout in tab A stops tab B
reset();const fa=server({session:[204]}),fb=server({session:[204],delay:40});
const A=createSessionManager({auth:fakeAuth(),fetcher:fa}),statesB=[];const B=createSessionManager({auth:fakeAuth(),fetcher:fb,onState:s=>statesB.push(s)});
const pb=B.ensure();await sleep(5);await A.logout();await sleep(20);
eq(await pb,'stale','tab B drops its late result');ok(statesB.includes(STATES.LOGGED_OUT),'tab B told to leave');
// 15. resume after new sign-in
B.resume();eq(await B.ensure({manual:true}),'ready');
console.log(`Session recovery: ${n} assertions passed (mock auth/server).`);
process.exit(0);
