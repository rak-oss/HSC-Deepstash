// Offline study remains available on the owner's device. Never cache AI
// scripts/config or the login page, and never serve offline cache on a 401/403.
const CACHE='sutro-v13';
const PREFIX='sutro-';
const OFFLINE_ASSETS=['/sutro/manifest.webmanifest','/sutro/icons/icon-192.png','/sutro/icons/icon-512.png','/sutro/icons/icon-maskable-512.png','/sutro/icons/apple-touch-icon.png'];
const allowed=new Set(OFFLINE_ASSETS);
self.addEventListener('install',e=>{
  e.waitUntil((async()=>{
    const c=await caches.open(CACHE);
    await Promise.allSettled(OFFLINE_ASSETS.map(async p=>{const r=await fetch(p,{cache:'no-store'});if(r.ok)await c.put(p,r)}));
    // Only a truly authenticated study page, never a login redirect, is cached.
    try{const r=await fetch('/sutro/',{cache:'no-store'});if(r.ok&&r.headers.get('X-Sutro-Private-App')==='1')await c.put('/sutro/index.html',r)}catch{}
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    const c=await caches.open(CACHE);
    if(await c.match('/sutro/index.html')){
      await Promise.all((await caches.keys()).filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)));
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin)return;
  if(r.mode==='navigate'&&(u.pathname==='/sutro/'||u.pathname==='/sutro/index.html')){
    e.respondWith((async()=>{
      try{
        const net=await fetch(r,{cache:'no-store'});
        if(net.ok&&net.headers.get('X-Sutro-Private-App')==='1'){
          const c=await caches.open(CACHE);
          await c.put('/sutro/index.html',net.clone());
          await Promise.all((await caches.keys()).filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)));
        }
        return net;
      }catch{
        const c=await caches.open(CACHE);
        const old=await c.match('/sutro/index.html');
        if(old)return old;
        // Preserve pre-AI offline study if the update happened before sign-in.
        for(const k of (await caches.keys()).filter(k=>k.startsWith(PREFIX)&&k!==CACHE)){
          const previous=await (await caches.open(k)).match('/sutro/index.html');
          if(previous&&previous.ok)return previous;
        }
        return new Response('Offline. Connect to the Internet to sign in.',{status:503});
      }
    })());
  }else if(allowed.has(u.pathname)){
    e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(r)||fetch(r)})());
  }
});
