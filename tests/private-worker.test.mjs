import assert from 'node:assert/strict';
import {issueSession,validSession,verifyOwner,handle} from '../private-worker.mjs';
const ORIGIN='https://hsc-deepstash.emonfatineshrak.workers.dev';
const fakeToken='a'.repeat(55)+'.'+'b'.repeat(55)+'.'+'c'.repeat(55);
const owner='testOwnerUid123456789';
const env={OWNER_UID:owner,SESSION_KEY:'A'.repeat(60),APP_CHECK_SITE_KEY:'B'.repeat(40),ASSETS:{fetch:async req=>new Response(new URL(req.url).pathname,{status:200})}};
const other={...env,OWNER_UID:'anotherOwnerUid1234'};
const good=async()=>Response.json({users:[{localId:owner,emailVerified:true,providerUserInfo:[{providerId:'google.com'}]}]});
const wrong=async()=>Response.json({users:[{localId:'someoneElse',emailVerified:true,providerUserInfo:[{providerId:'google.com'}]}]});
const call=(path,init={},fetcher=good,e=env)=>handle(new Request(ORIGIN+path,init),e,fetcher);
const token=await issueSession(env);
const cookie='__Host-sutro-session='+token;
assert.ok(await validSession(env,token));
assert.equal(await validSession(other,token),false);
assert.equal(await validSession(env,token+'x'),false);
assert.equal(await validSession(env,token,Date.now()+3700_000),false);
assert.equal(await validSession({...env,SESSION_KEY:'C'.repeat(60)},token),false);
assert.equal(await verifyOwner(fakeToken,env,good),true);
assert.equal(await verifyOwner(fakeToken,env,wrong),false);
assert.equal(await verifyOwner(fakeToken,env,async()=>Response.json({users:[{localId:owner,emailVerified:false,providerUserInfo:[{providerId:'google.com'}]}]})),false);
assert.equal(await verifyOwner(fakeToken,env,async()=>Response.json({users:[{localId:owner,emailVerified:true,providerUserInfo:[{providerId:'password'}]}]})),false);
assert.equal((await call('/sutro/')).status,303);
assert.equal((await call('/sutro/index.html')).headers.get('location'),'/sutro/login');
for(const p of ['ai-tutor.js','ai-tutor-config.js','firebase-init.js','cloud-sync.js','tutor-core.js']){
  assert.equal((await call('/sutro/'+p)).status,401);
}
for(const p of ['/SUTRO/index.html','/sutro%2findex.html','/sutro//index.html','/sutro/%69ndex.html','/private-worker.mjs','/sutro/ai-tutor-config.js/','/1-minute/sutro/index.html']){
  assert.equal((await call(p)).status,404);
}
assert.equal((await call('/sutro/?q=1',{headers:{cookie}})).headers.get('X-Sutro-Private-App'),'1');
assert.equal((await call('/sutro/index.html',{headers:{cookie}})).status,200);
const cfg=await call('/sutro/ai-tutor-config.js',{headers:{cookie}});
assert.equal(cfg.status,200);assert.match(await cfg.text(),/enabled":true/);assert.match(cfg.headers.get('Cache-Control'),/no-store/);
assert.equal((await call('/sutro/ai-tutor.js',{headers:{cookie:cookie+'; '+cookie}})).status,401);
assert.equal((await call('/sutro/login')).status,200);
assert.equal((await call('/1-minute/')).status,200);assert.equal((await call('/')).status,200);
const req={method:'POST',headers:{origin:ORIGIN,'content-type':'application/json'},body:JSON.stringify({idToken:fakeToken})};
const session=await call('/sutro/session',req);assert.equal(session.status,204);assert.match(session.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
assert.equal((await call('/sutro/session',req,wrong)).status,403);
assert.equal((await call('/sutro/session',{...req,headers:{...req.headers,origin:'https://other.example'}})).status,403);
assert.equal((await call('/sutro/session',req,good,{...env,SESSION_KEY:''})).status,503);
const end=await call('/sutro/logout',{method:'POST',headers:{origin:ORIGIN,cookie}});assert.equal(end.status,204);assert.match(end.headers.get('set-cookie'),/Max-Age=0/);
// Configuration faults must not be reported as "wrong account".
const {checkOwner}=await import('../private-worker.mjs');
const refBlocked=async()=>Response.json({error:{code:403,message:'API_KEY_HTTP_REFERRER_BLOCKED'}},{status:403});
const expired=async()=>Response.json({error:{code:400,message:'TOKEN_EXPIRED'}},{status:400});
assert.deepEqual(await checkOwner(fakeToken,env,refBlocked),{ok:false,status:502,reason:'lookup-403-API_KEY_HTTP_REFERRER_BLOCKED'});
assert.equal((await checkOwner(fakeToken,env,expired)).status,403);
assert.equal((await checkOwner(fakeToken,env,async()=>{throw new TypeError('net')})).reason,'lookup-network');
assert.equal((await checkOwner(fakeToken,env,wrong)).reason,'not-owner');
const blocked=await call('/sutro/session',req,refBlocked);
assert.equal(blocked.status,502);assert.equal(blocked.headers.get('X-Sutro-Reason'),'lookup-403-API_KEY_HTTP_REFERRER_BLOCKED');assert.equal(blocked.headers.get('set-cookie'),null);
const notOwner=await call('/sutro/session',req,wrong);assert.equal(notOwner.headers.get('X-Sutro-Reason'),null);
console.log('Private access, session security, exact routing, and public app tests passed.');
