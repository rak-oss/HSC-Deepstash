// অফলাইন চালানোর জন্য service worker।
// অ্যাপের কোড বদলালে CACHE এর সংস্করণ নম্বর বাড়াও, তাহলে ফোনে নতুন সংস্করণ আসবে।
const CACHE = 'sutro-v10';
// এই অ্যাপের সব ক্যাশের শুরুর অংশ (যেমন 'sutro-'), যাতে একই সাইটের অন্য অ্যাপের ক্যাশ না মোছে।
const PREFIX = CACHE.replace(/v\d+$/, '');
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'sync-core.js', 'cloud-sync.js', 'firebase-init.js', 'ai-tutor.js', 'ai-tutor-config.js', 'tutor-core.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // পাতা: আগে নেটওয়ার্ক (নতুন সংস্করণ পেতে), না পেলে ক্যাশ (অফলাইন)।
  if (req.mode === 'navigate') {
    const cached = () => caches.open(CACHE).then(c => c.match('index.html'));
    e.respondWith(fetch(req).then(r => {
      // সার্ভার ভুল দিলে (যেমন 503) ভালো কপিটা নষ্ট করব না, আগের কপিই দেখাব।
      if (!r.ok) return cached().then(hit => hit || r);
      const copy = r.clone(); caches.open(CACHE).then(c => c.put('index.html', copy)); return r;
    }).catch(() => cached()));
    return;
  }

  // নিজের ফাইল আর Google Fonts: আগে ক্যাশ, পেছনে নেটওয়ার্ক থেকে হালনাগাদ।
  if (url.origin === location.origin || FONT_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => {
      const net = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    })));
  }
});
