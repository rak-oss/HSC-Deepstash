// All requests go through this worker; the asset binding is not directly public.
// Firebase verifies the ID token, and the worker issues a short-lived signed cookie.
const PROJECT='hsc-deepstash';
const API_KEY='AIzaSyDNVzJRImiJOyHxbojd9ZvOOCMPVCd13FA'; // Firebase public web config, not a Gemini key.
const COOKIE='__Host-sutro-session';
const ORIGIN='https://hsc-deepstash.emonfatineshrak.workers.dev';
const SESSION_SECONDS=3600;
const enc=new TextEncoder();
const decoder=new TextDecoder();
const b64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64=str=>Uint8Array.from(atob(str.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const configReady=env=>typeof env.OWNER_UID==='string'&&env.OWNER_UID.length>10&&typeof env.SESSION_KEY==='string'&&env.SESSION_KEY.length>=43&&typeof env.APP_CHECK_SITE_KEY==='string'&&env.APP_CHECK_SITE_KEY.length>20;
async function hmacKey(env){
  return crypto.subtle.importKey('raw',enc.encode(env.SESSION_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
export async function issueSession(env,now=Date.now()){
  if(!configReady(env))throw Error('unconfigured');
  const data=b64url(enc.encode(JSON.stringify({v:1,project:PROJECT,owner:env.OWNER_UID,exp:Math.floor(now/1000)+SESSION_SECONDS,nonce:b64url(crypto.getRandomValues(new Uint8Array(12)))})));
  const signature=b64url(new Uint8Array(await crypto.subtle.sign('HMAC',await hmacKey(env),enc.encode(data))));
  return data+'.'+signature;
}
export async function validSession(env,value,now=Date.now()){
  try{
    if(!configReady(env)||typeof value!=='string'||value.length>1024)return false;
    const chunks=value.split('.');
    if(chunks.length!==2||chunks.some(x=>!/^[A-Za-z0-9_-]+$/.test(x)))return false;
    const [data,sig]=chunks;
    if(!await crypto.subtle.verify('HMAC',await hmacKey(env),unb64(sig),enc.encode(data)))return false;
    const p=JSON.parse(decoder.decode(unb64(data))), epoch=Math.floor(now/1000);
    return p.v===1&&p.project===PROJECT&&p.owner===env.OWNER_UID&&Number.isInteger(p.exp)&&p.exp>epoch&&p.exp<=epoch+SESSION_SECONDS;
  }catch{return false}
}
function cookie(req){
  const values=(req.headers.get('cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(COOKIE+'='));
  return values.length===1?values[0].slice(COOKIE.length+1):'';
}
const cookieHeader=(value,maxAge)=>COOKIE+'='+value+'; Max-Age='+maxAge+'; Path=/; HttpOnly; Secure; SameSite=Strict';
const noStore={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const reply=(body,status=200,headers={})=>new Response(body,{status,headers:{...noStore,...headers}});
const redirect=(path,status=303)=>reply(null,status,{Location:path});
function privateResponse(res,app=false){
  const headers=new Headers(res.headers);
  headers.set('Cache-Control','private, no-store');
  headers.set('X-Content-Type-Options','nosniff');
  if(app&&res.ok)headers.set('X-Sutro-Private-App','1');
  return new Response(res.body,{status:res.status,statusText:res.statusText,headers});
}
const publicSutro=new Set(['/sutro/sw.js','/sutro/manifest.webmanifest','/sutro/icons/icon-192.png','/sutro/icons/icon-512.png','/sutro/icons/icon-maskable-512.png','/sutro/icons/apple-touch-icon.png','/sutro/private-login.js']);
const privateAssets=new Set(['/sutro/index.html','/sutro/cloud-sync.js','/sutro/sync-core.js','/sutro/firebase-init.js','/sutro/ai-tutor.js','/sutro/tutor-core.js']);
const publicAssets=new Set(['/index.html','/1-minute/index.html','/1-minute/sw.js','/1-minute/manifest.webmanifest','/1-minute/icons/icon-192.png','/1-minute/icons/icon-512.png','/1-minute/icons/icon-maskable-512.png','/1-minute/icons/apple-touch-icon.png']);
function asset(req,env,path){
  const url=new URL(req.url);url.pathname=path;url.search='';
  // Do not forward bearer credentials, cookies or client-provided routing headers.
  return env.ASSETS.fetch(new Request(url,{method:req.method==='HEAD'?'HEAD':'GET'}));
}
// Returns {ok, status, reason}. status 403 means "verified, but not the owner";
// 502 means Google could not be asked, so the user must NOT be told the account is wrong.
// reason is a short, non-secret code for Cloudflare logs (never the token).
export async function checkOwner(idToken,env,fetcher=fetch){
  if(!configReady(env))return {ok:false,status:503,reason:'worker-unconfigured'};
  if(typeof idToken!=='string'||idToken.length<100||idToken.length>8192||!/^[-A-Za-z0-9_]+\.[-A-Za-z0-9_]+\.[-A-Za-z0-9_]+$/.test(idToken))return {ok:false,status:400,reason:'malformed-token'};
  let r;
  try{
    r=await fetcher('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+API_KEY,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken}),redirect:'error',
    });
  }catch{return {ok:false,status:502,reason:'lookup-network'}}
  if(!r.ok){
    let code='';try{code=String((await r.json())?.error?.message||'')}catch{}
    code=code.replace(/[^A-Z0-9_ :-]/gi,'').slice(0,80);
    // Expired/invalid tokens are the user's to retry; anything else (API key
    // restriction, App Check enforcement on Auth, quota) is a configuration fault.
    const tokenProblem=/^(INVALID_ID_TOKEN|TOKEN_EXPIRED|USER_NOT_FOUND|USER_DISABLED)/.test(code);
    return {ok:false,status:tokenProblem?403:502,reason:'lookup-'+r.status+(code?'-'+code:'')};
  }
  let users;try{({users}=await r.json())}catch{return {ok:false,status:502,reason:'lookup-bad-json'}}
  const u=Array.isArray(users)&&users.length===1?users[0]:null;
  // Firebase verified the token for this project's API key. Restrict to the
  // account's immutable UID, verified email and linked Google identity.
  if(!u)return {ok:false,status:403,reason:'no-user'};
  if(u.localId!==env.OWNER_UID)return {ok:false,status:403,reason:'not-owner'};
  if(u.emailVerified!==true)return {ok:false,status:403,reason:'email-unverified'};
  if(u.disabled===true)return {ok:false,status:403,reason:'disabled'};
  if(!(Array.isArray(u.providerUserInfo)&&u.providerUserInfo.some(p=>p.providerId==='google.com')))return {ok:false,status:403,reason:'not-google'};
  return {ok:true,status:204,reason:'ok'};
}
export async function verifyOwner(idToken,env,fetcher=fetch){
  return (await checkOwner(idToken,env,fetcher)).ok;
}
export async function handle(req,env,fetcher=fetch){
  try{
    const url=new URL(req.url),path=url.pathname;
    // Exact route allowlist prevents encoded-path or alternate-URL asset bypasses.
    if(url.origin!==ORIGIN)return reply('Not found',404);
    if(path==='/sutro')return redirect('/sutro/',301);
    if(path==='/1-minute')return redirect('/1-minute/',301);
    const method=req.method;
    if(path==='/sutro/session'||path==='/sutro/logout'){
      if(method!=='POST'||req.headers.get('origin')!==ORIGIN)return reply('Forbidden',403);
      if(path==='/sutro/logout')return reply(null,204,{'Set-Cookie':cookieHeader('',0)});
      if(!configReady(env))return reply('not configured',503);
      if(!req.headers.get('content-type')?.startsWith('application/json'))return reply('Bad request',400);
      if(Number(req.headers.get('content-length')||0)>9000||!req.body)return reply('Bad request',400);
      const reader=req.body.getReader(),bodyDecoder=new TextDecoder();let bytes='',size=0;
      while(true){
        const {done,value}=await reader.read();if(done)break;
        size+=value.byteLength;
        if(size>9000){await reader.cancel();return reply('Bad request',400)}
        bytes+=bodyDecoder.decode(value,{stream:true});
      }
      bytes+=bodyDecoder.decode();
      let token;try{token=JSON.parse(bytes).idToken}catch{return reply('Bad request',400)}
      const check=await checkOwner(token,env,fetcher);
      if(!check.ok){
        console.log('sutro-session-refused',check.reason);
        // Only configuration faults get a reason header; owner checks stay opaque.
        if(check.status===403||check.status===400)return reply(check.status===403?'Forbidden':'Bad request',check.status);
        return reply('Verification unavailable',check.status===503?503:502,{'X-Sutro-Reason':check.reason});
      }
      return reply(null,204,{'Set-Cookie':cookieHeader(await issueSession(env),SESSION_SECONDS)});
    }
    if(method!=='GET'&&method!=='HEAD')return reply('Method not allowed',405);
    if(path==='/sutro/login'||path==='/sutro/private-login.html'){
      return privateResponse(await asset(req,env,'/sutro/private-login.html'));
    }
    if(path==='/'||path==='/1-minute/'||publicAssets.has(path)){
      return asset(req,env,path==='/'?'/index.html':path==='/1-minute/'?'/1-minute/index.html':path);
    }
    if(publicSutro.has(path))return privateResponse(await asset(req,env,path));
    if(path==='/sutro/'||path==='/sutro/ai-tutor-config.js'||privateAssets.has(path)){
      const isApp=path==='/sutro/'||path==='/sutro/index.html';
      if(!await validSession(env,cookie(req))){
        return isApp?redirect('/sutro/login'):reply('Sign in required',401);
      }
      if(path==='/sutro/ai-tutor-config.js'){
        const config={enabled:true,origin:ORIGIN,ownerUid:env.OWNER_UID,appCheckSiteKey:env.APP_CHECK_SITE_KEY,model:'gemini-3.8-flash'};
        return reply('export const tutorConfig=Object.freeze('+JSON.stringify(config)+');',200,{'Content-Type':'application/javascript; charset=utf-8'});
      }
      return privateResponse(await asset(req,env,isApp?'/sutro/index.html':path),isApp);
    }
    return reply('Not found',404);
  }catch{return reply('Service unavailable',503)}
}
export default {fetch(request,env){return handle(request,env);}};
