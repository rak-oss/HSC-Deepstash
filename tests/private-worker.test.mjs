// Tests for the live Worker: real RS256 tokens signed by a throwaway test key.
import assert from 'node:assert/strict';
import {issueSession,validSession,verifyOwner,handle} from '../private-worker.mjs';
const ORIGIN='https://hsc-deepstash.emonfatineshrak.workers.dev', PROJECT='hsc-deepstash';
const owner='testOwnerUid1234567890abcdef';
const enc=new TextEncoder();
const b64u=b=>Buffer.from(b).toString('base64url');
const {privateKey,publicKey}=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const other=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk={...(await crypto.subtle.exportKey('jwk',publicKey)),kid:'k1',alg:'RS256',use:'sig'};
delete jwk.key_ops; delete jwk.ext;
const now=Date.now(), t=Math.floor(now/1000);
async function token(over={},{key=privateKey,kid='k1',alg='RS256'}={}){
  const h=b64u(JSON.stringify({alg,kid,typ:'JWT'}));
  const p=b64u(JSON.stringify({iss:'https://securetoken.google.com/'+PROJECT,aud:PROJECT,sub:owner,email_verified:true,firebase:{sign_in_provider:'google.com'},iat:t-10,exp:t+3500,auth_time:t-20,...over}));
  const s=new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,enc.encode(h+'.'+p)));
  return h+'.'+p+'.'+b64u(s);
}
const keys=async()=>Response.json({keys:[jwk]},{headers:{'cache-control':'public, max-age=600'}});
const env={OWNER_UID:owner,SESSION_KEY:'A'.repeat(60),APP_CHECK_SITE_KEY:'B'.repeat(40),ASSETS:{fetch:async req=>new Response(new URL(req.url).pathname,{status:200})}};
let n=0; const ok=(x,m)=>{assert.ok(x,m);n++}; const eq=(a,b,m)=>{assert.equal(a,b,m);n++};

// Token verification
ok(await verifyOwner(await token(),env,keys,now),'valid owner token');
eq(await verifyOwner(await token({sub:'someoneElse'}),env,keys,now),false,'other account');
eq(await verifyOwner(await token({aud:'other-project'}),env,keys,now),false,'wrong audience');
eq(await verifyOwner(await token({iss:'https://evil.example'}),env,keys,now),false,'wrong issuer');
eq(await verifyOwner(await token({exp:t-1}),env,keys,now),false,'expired');
eq(await verifyOwner(await token({email_verified:false}),env,keys,now),false,'unverified email');
eq(await verifyOwner(await token({firebase:{sign_in_provider:'password'}}),env,keys,now),false,'not Google');
eq(await verifyOwner(await token({},{key:other.privateKey}),env,keys,now),false,'forged signature');
eq(await verifyOwner(await token({},{kid:'unknown'}),env,keys,now),false,'unknown key id');
eq(await verifyOwner(await token({},{alg:'none'}),env,keys,now),false,'alg none');
const parts=(await token()).split('.'); parts[1]=b64u(JSON.stringify({...JSON.parse(Buffer.from(parts[1],'base64url')),sub:owner+'x'}));
eq(await verifyOwner(parts.join('.'),env,keys,now),false,'tampered payload');
await assert.rejects(verifyOwner(await token(),env,async()=>new Response('x',{status:500}),now),/key-status-500/);n++;

// Sessions
const s=await issueSession(env); const cookie='__Host-sutro-session='+s;
ok(await validSession(env,s));eq(await validSession({...env,OWNER_UID:'anotherOwnerUid1234567'},s),false);eq(await validSession(env,s+'x'),false);
eq(await validSession(env,s,Date.now()+3700_000),false);

// Routing and session endpoint
const call=(path,init={},fetcher=keys,e=env)=>handle(new Request(ORIGIN+path,init),e,fetcher);
eq((await call('/sutro/')).status,303);
eq((await call('/sutro/',{},keys,{...env,STUDY_FALLBACK:'on'})).status,200,'fallback study page');
eq(await (await call('/sutro/',{},keys,{...env,STUDY_FALLBACK:'on'})).text(),'/basic/index.html');
eq((await call('/sutro/ai-tutor.js',{},keys,{...env,STUDY_FALLBACK:'on'})).status,401,'AI code stays private in fallback');
eq((await call('/sutro/ai-tutor-config.js',{},keys,{...env,STUDY_FALLBACK:'on'})).status,401);
for(const p of ['ai-tutor.js','ai-tutor-config.js','firebase-init.js','cloud-sync.js','tutor-core.js'])eq((await call('/sutro/'+p)).status,401);
for(const p of ['/SUTRO/index.html','/sutro%2findex.html','/sutro//index.html','/sutro/%69ndex.html','/private-worker.mjs','/basic/index.html'])eq((await call(p)).status,404,p);
eq((await call('/sutro/',{headers:{cookie}})).headers.get('X-Sutro-Private-App'),'1');
const cfg=await call('/sutro/ai-tutor-config.js',{headers:{cookie}});eq(cfg.status,200);assert.match(await cfg.text(),/gemini-3.8-flash/);
const post=async tok=>({method:'POST',headers:{origin:ORIGIN,'content-type':'application/json'},body:JSON.stringify({idToken:tok})});
const good=await call('/sutro/session',await post(await token()));eq(good.status,204);assert.match(good.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
eq((await call('/sutro/session',await post(await token({sub:'x'.repeat(28)})))).status,403);
const down=await call('/sutro/session',await post(await token()),async()=>new Response('x',{status:503}));
eq(down.status,503,'key server down is not "wrong account"');eq(down.headers.get('X-Sutro-Error'),'key-status-503');
const net=await call('/sutro/session',await post(await token()),async()=>{throw new TypeError('offline')});eq(net.headers.get('X-Sutro-Error'),'verify-network');
eq((await call('/sutro/session',{...(await post(await token())),headers:{origin:'https://other.example','content-type':'application/json'}})).status,403);
eq((await call('/sutro/session',await post(await token()),keys,{...env,SESSION_KEY:''})).headers.get('X-Sutro-Error'),'configuration');
const end=await call('/sutro/logout',{method:'POST',headers:{origin:ORIGIN,cookie}});eq(end.status,204);assert.match(end.headers.get('set-cookie'),/Max-Age=0/);

// --- session recovery support (live-sync-staging, 21 Dec) ---
const setCookies=r=>r.headers.getSetCookie?r.headers.getSetCookie():[r.headers.get('set-cookie')];
eq((await call('/sutro/session-recovery.js')).status,200,'recovery module is public');
eq((await call('/sutro/session-status')).status,401,'no cookie -> 401');
eq((await call('/sutro/session-status',{headers:{cookie}})).status,204,'valid cookie -> 204');
eq((await call('/sutro/session-status',{headers:{cookie}})).headers.get('cache-control'),'private, no-store');
// expired token -> 401 so the client refreshes, not 403
eq((await call('/sutro/session',await post(await token({iat:t-4000,exp:t-10,auth_time:t-4000})))).status,401,'expired token 401');
// cookie never outlives the token
const short=await call('/sutro/session',await post(await token({iat:t-3000,exp:t+600,auth_time:t-3000})));
eq(short.status,204);assert.match(setCookies(short).join('|'),/Max-Age=(59\d|600);/,'cookie capped to token exp');
const shortVal=setCookies(short)[0].split(';')[0].split('=').slice(1).join('=');
eq(await validSession(env,shortVal,Date.now()+700_000),false,'session invalid after token exp');
// logout sets marker; older sessions and pre-logout tokens are refused
const out=await call('/sutro/logout',{method:'POST',headers:{origin:ORIGIN,cookie}});
const outCookies=setCookies(out).join('|');assert.match(outCookies,/__Host-sutro-session=; Max-Age=0/);assert.match(outCookies,/__Host-sutro-out=\d+; Max-Age=3600; Path=\/; HttpOnly; Secure; SameSite=Strict/);n+=2;
const marker=Math.floor(Date.now()/1000)+1; // marker one second after the old session/token were issued
const withOut=cookie+'; __Host-sutro-out='+marker;
eq((await call('/sutro/session-status',{headers:{cookie:withOut}})).status,401,'pre-logout session refused');
eq((await call('/sutro/',{headers:{cookie:withOut}})).status,303,'pre-logout session cannot open app');
const late={...(await post(await token())),headers:{origin:ORIGIN,'content-type':'application/json',cookie:'__Host-sutro-out='+marker}};
eq((await call('/sutro/session',late)).status,401,'pre-logout token refused');
const fresh={...(await post(await token({iat:marker+5,auth_time:marker+5,exp:marker+3600}))),headers:{origin:ORIGIN,'content-type':'application/json',cookie:'__Host-sutro-out='+marker}};
const freshR=await handle(new Request(ORIGIN+'/sutro/session',fresh),env,keys);
eq(freshR.status,204,'new sign-in after logout accepted');assert.match(setCookies(freshR).join('|'),/__Host-sutro-out=; Max-Age=0/,'marker cleared on new sign-in');n++;
console.log(`Live worker: ${n} assertions passed (real RS256 tokens, fallback routing, session security).`);
