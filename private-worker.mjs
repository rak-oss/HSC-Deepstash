// All requests go through this worker; the asset binding is not directly public.
// Verify the Firebase ID token signature, then issue a short-lived signed cookie.
const PROJECT='hsc-deepstash';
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
export async function issueSession(env,now=Date.now(),capExp=Infinity){
  if(!configReady(env))throw Error('unconfigured');
  const t=Math.floor(now/1000),exp=Math.min(t+SESSION_SECONDS,capExp);
  if(!(exp>t))throw Error('expired-token');
  const data=b64url(enc.encode(JSON.stringify({v:1,project:PROJECT,owner:env.OWNER_UID,iat:t,exp,nonce:b64url(crypto.getRandomValues(new Uint8Array(12)))})));
  const signature=b64url(new Uint8Array(await crypto.subtle.sign('HMAC',await hmacKey(env),enc.encode(data))));
  return data+'.'+signature;
}
export async function validSession(env,value,now=Date.now(),loggedOutAt=0){
  try{
    if(!configReady(env)||typeof value!=='string'||value.length>1024)return false;
    const chunks=value.split('.');
    if(chunks.length!==2||chunks.some(x=>!/^[A-Za-z0-9_-]+$/.test(x)))return false;
    const [data,sig]=chunks;
    if(!await crypto.subtle.verify('HMAC',await hmacKey(env),unb64(sig),enc.encode(data)))return false;
    const p=JSON.parse(decoder.decode(unb64(data))), epoch=Math.floor(now/1000);
    // A session issued at or before this browser's logout marker is no longer valid.
    if(loggedOutAt&&!(Number.isInteger(p.iat)&&p.iat>loggedOutAt))return false;
    return p.v===1&&p.project===PROJECT&&p.owner===env.OWNER_UID&&Number.isInteger(p.exp)&&p.exp>epoch&&p.exp<=epoch+SESSION_SECONDS;
  }catch{return false}
}
function cookie(req,name=COOKIE){
  const values=(req.headers.get('cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='));
  return values.length===1?values[0].slice(name.length+1):'';
}
// Logout marker: tokens issued and sessions created at or before it are refused
// in this browser, so a late or replayed pre-logout request cannot sign back in.
const OUT='__Host-sutro-out';
const loggedOutAt=req=>{const v=cookie(req,OUT);return /^\d{9,11}$/.test(v)?Number(v):0};
const outHeader=(t,maxAge)=>OUT+'='+t+'; Max-Age='+maxAge+'; Path=/; HttpOnly; Secure; SameSite=Strict';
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
const publicSutro=new Set(['/sutro/sw.js','/sutro/manifest.webmanifest','/sutro/icons/icon-192.png','/sutro/icons/icon-512.png','/sutro/icons/icon-maskable-512.png','/sutro/icons/apple-touch-icon.png','/sutro/private-login.js','/sutro/session-recovery.js']);
const privateAssets=new Set(['/sutro/index.html','/sutro/cloud-sync.js','/sutro/sync-core.js','/sutro/firebase-init.js','/sutro/ai-tutor.js','/sutro/tutor-core.js']);
const publicAssets=new Set(['/study-chat.js','/index.html','/1-minute/index.html','/1-minute/sw.js','/1-minute/manifest.webmanifest','/1-minute/icons/icon-192.png','/1-minute/icons/icon-512.png','/1-minute/icons/icon-maskable-512.png','/1-minute/icons/apple-touch-icon.png']);
function asset(req,env,path){
  const url=new URL(req.url);url.pathname=path;url.search='';
  // Do not forward bearer credentials, cookies or client-provided routing headers.
  return env.ASSETS.fetch(new Request(url,{method:req.method==='HEAD'?'HEAD':'GET'}));
}
// Firebase publishes public signing keys. Verify RS256, issuer, audience,
// expiry, auth time, owner and provider. No user token is sent to a third party.
const JWKS='https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let keyCache={expires:0,keys:[]};
export async function verifyOwner(idToken,env,fetcher=fetch,now=Date.now()){
  return !!(await verifyOwnerToken(idToken,env,fetcher,now));
}
// Unverified exp read, only to tell the client to refresh an expired token (401).
export function tokenExpired(idToken,now=Date.now()){
  try{const p=JSON.parse(decoder.decode(unb64(String(idToken).split('.')[1])));return Number.isInteger(p.exp)&&p.exp<=Math.floor(now/1000)}catch{return false}
}
export async function verifyOwnerToken(idToken,env,fetcher=fetch,now=Date.now()){
  if(!configReady(env)||typeof idToken!=='string'||idToken.length<100||idToken.length>8192)return null;
  const chunks=idToken.split('.');
  if(chunks.length!==3||chunks.some(x=>!/^[-A-Za-z0-9_]+$/.test(x)))return null;
  let header,payload,signature;
  try{
    header=JSON.parse(decoder.decode(unb64(chunks[0])));
    payload=JSON.parse(decoder.decode(unb64(chunks[1])));
    signature=unb64(chunks[2]);
  }catch{return null}
  const t=Math.floor(now/1000);
  if(header?.alg!=='RS256'||typeof header.kid!=='string'||header.kid.length>120||
    payload?.iss!=='https://securetoken.google.com/'+PROJECT||payload.aud!==PROJECT||
    payload.sub!==env.OWNER_UID||payload.email_verified!==true||payload.firebase?.sign_in_provider!=='google.com'||
    !Number.isInteger(payload.exp)||payload.exp<=t||!Number.isInteger(payload.iat)||payload.iat>t+30||
    payload.exp-payload.iat>3660||!Number.isInteger(payload.auth_time)||payload.auth_time>t+30||
    payload.auth_time>payload.iat+30)return null;
  // Cache only for the provider's declared freshness period (max 1 hour).
  // Google rotates signing keys: an unknown kid forces one refresh, at most once a minute.
  const known=keyCache.keys.some(k=>k.kid===header.kid);
  if(keyCache.expires<=now||fetcher!==fetch||(!known&&now-(keyCache.fetched||0)>60000)){
    const r=await fetcher.call(globalThis,JWKS,{method:'GET',redirect:'error'});
    if(!r.ok)throw Error('key-status-'+r.status);
    const data=await r.json();
    if(!Array.isArray(data.keys)||data.keys.length===0)throw Error('invalid-public-keys');
    const ttl=Math.min(3600,Math.max(0,Number((r.headers.get('cache-control')||'').match(/max-age=(\d+)/)?.[1]||0)));
    keyCache={keys:data.keys,expires:now+ttl*1000,fetched:now};
  }
  const jwk=keyCache.keys.find(k=>k.kid===header.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig'));
  if(!jwk)return null;
  try{
    const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,signature,enc.encode(chunks[0]+'.'+chunks[1]))?payload:null;
  }catch{return null}
}
export async function handle(req,env,fetcher=fetch){
  let phase='route';
  try{
    const url=new URL(req.url),path=url.pathname;
    // Exact route allowlist prevents encoded-path or alternate-URL asset bypasses.
    if(url.origin!==ORIGIN)return reply('Not found',404);
    if(path==='/sutro')return redirect('/sutro/',301);
    if(path==='/1-minute')return redirect('/1-minute/',301);
    const method=req.method;
    if(path==='/sutro/session'||path==='/sutro/logout'){
      if(method!=='POST'||req.headers.get('origin')!==ORIGIN)return reply('Forbidden',403);
      if(path==='/sutro/logout'){
        const h=new Headers(noStore);h.append('Set-Cookie',cookieHeader('',0));h.append('Set-Cookie',outHeader(Math.floor(Date.now()/1000),SESSION_SECONDS));
        return new Response(null,{status:204,headers:h});
      }
      if(!configReady(env))return reply('not configured',503,{'X-Sutro-Error':'configuration'});
      phase='session-body';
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
      if(typeof token==='string'&&tokenExpired(token))return reply('Token expired',401);
      phase='auth-verify';
      const claims=await verifyOwnerToken(token,env,fetcher);
      if(!claims)return reply('Forbidden',403);
      // A token issued before this browser logged out must be refreshed (401).
      const out=loggedOutAt(req);
      if(out&&!(claims.iat>out))return reply('Token predates logout',401);
      phase='sign-session';
      // Cookie never outlives the Firebase ID token it was created from.
      const t=Math.floor(Date.now()/1000),life=Math.min(SESSION_SECONDS,claims.exp-t);
      const h=new Headers(noStore);h.append('Set-Cookie',cookieHeader(await issueSession(env,Date.now(),claims.exp),life));
      if(out)h.append('Set-Cookie',outHeader('',0));
      return new Response(null,{status:204,headers:h});
    }
    if(method!=='GET'&&method!=='HEAD')return reply('Method not allowed',405);
    if(path==='/sutro/session-status')return reply(null,await validSession(env,cookie(req),Date.now(),loggedOutAt(req))?204:401);
    if(path==='/sutro/login'||path==='/sutro/private-login.html'){
      return privateResponse(await asset(req,env,'/sutro/private-login.html'));
    }
    if(path==='/'||path==='/1-minute/'||publicAssets.has(path)){
      return asset(req,env,path==='/'?'/index.html':path==='/1-minute/'?'/1-minute/index.html':path);
    }
    if(publicSutro.has(path))return privateResponse(await asset(req,env,path));
    if(path==='/sutro/'||path==='/sutro/ai-tutor-config.js'||privateAssets.has(path)){
      const isApp=path==='/sutro/'||path==='/sutro/index.html';
      if(!await validSession(env,cookie(req),Date.now(),loggedOutAt(req))){
        if(isApp&&env.STUDY_FALLBACK==='on')return privateResponse(await asset(req,env,'/basic/index.html'));
        if(env.STUDY_FALLBACK==='on'&&path==='/sutro/cloud-sync.js')return privateResponse(await asset(req,env,'/basic/cloud-sync.js'));
        if(env.STUDY_FALLBACK==='on'&&path==='/sutro/sync-core.js')return privateResponse(await asset(req,env,path));
        return isApp?redirect('/sutro/login'):reply('Sign in required',401);
      }
      if(path==='/sutro/ai-tutor-config.js'){
        const config={enabled:true,origin:ORIGIN,ownerUid:env.OWNER_UID,appCheckSiteKey:env.APP_CHECK_SITE_KEY,model:'gemini-3.8-flash'};
        return reply('export const tutorConfig=Object.freeze('+JSON.stringify(config)+');',200,{'Content-Type':'application/javascript; charset=utf-8'});
      }
      return privateResponse(await asset(req,env,isApp?'/sutro/index.html':path),isApp);
    }
    return reply('Not found',404);
  }catch(e){
    if(phase==='auth-verify')phase=/^key-status-\d+$/.test(e.message)?e.message:'verify-'+(e instanceof TypeError?'network':e instanceof SyntaxError?'format':'keys');
    return reply('Service unavailable',503,{'X-Sutro-Error':phase})
  }
}
export default {fetch(request,env){return handle(request,env);}};

