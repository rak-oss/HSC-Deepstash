// Copies exactly the public/private app files the Worker serves into dist/.
// Nothing else (tests, worker source, docs, git data) can be uploaded as an asset.
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'dist');
const FILES = [
  'index.html', 'study-chat.js',
  '1-minute/index.html', '1-minute/sw.js', '1-minute/manifest.webmanifest',
  '1-minute/icons/icon-192.png', '1-minute/icons/icon-512.png', '1-minute/icons/icon-maskable-512.png', '1-minute/icons/apple-touch-icon.png',
  'basic/index.html', 'basic/cloud-sync.js',
  'sutro/index.html', 'sutro/sw.js', 'sutro/manifest.webmanifest', 'sutro/private-login.html', 'sutro/private-login.js',
  'sutro/cloud-sync.js', 'sutro/sync-core.js', 'sutro/firebase-init.js', 'sutro/ai-tutor.js', 'sutro/ai-tutor-config.js',
  'sutro/tutor-core.js', 'sutro/session-recovery.js',
  'sutro/icons/icon-192.png', 'sutro/icons/icon-512.png', 'sutro/icons/icon-maskable-512.png', 'sutro/icons/apple-touch-icon.png'
];
fs.rmSync(OUT, { recursive: true, force: true });
for (const f of FILES) {
  const src = path.join(ROOT, f), dst = path.join(OUT, f);
  if (!fs.existsSync(src)) throw new Error('missing asset: ' + f);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}
console.log(`dist/: ${FILES.length} files`);
