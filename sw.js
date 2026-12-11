/* 오프라인에서도 열리게 해주는 일꾼 (service worker)
   - 앱 화면: 인터넷이 되면 최신으로, 안 되면 저장해둔 걸로
   - 지도·글꼴 같은 바깥 파일: 한 번 받아두고 계속 재사용
   - 지도 타일: 본 적 있는 곳은 비행기모드에서도 보여요 */

const V      = 'v4';
const SHELL  = 'shell-' + V;     // 앱 화면
const ASSET  = 'asset-' + V;     // 지도·글꼴 라이브러리
const TILE   = 'tile-' + V;      // 지도 그림 조각
const TILE_MAX = 500;            // 너무 많이 쌓이지 않게

const SHELL_FILES = [
  './', './index.html', './manifest.json',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await Promise.allSettled(SHELL_FILES.map(f => c.add(f)));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keep = [SHELL, ASSET, TILE];
    const names = await caches.keys();
    await Promise.all(names.filter(n => !keep.includes(n)).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

/* 오래된 지도 조각부터 버려요 */
async function trimTiles(){
  const c = await caches.open(TILE);
  const ks = await c.keys();
  if(ks.length > TILE_MAX){
    await Promise.all(ks.slice(0, ks.length - TILE_MAX).map(k => c.delete(k)));
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if(req.method !== 'GET') return;

  let url;
  try{ url = new URL(req.url); }catch(_){ return; }
  if(!/^https?:$/.test(url.protocol)) return;

  /* 기록을 올리고 받는 길은 손대지 않아요 (항상 진짜 인터넷으로) */
  if(url.hostname.endsWith('.supabase.co')) return;

  /* ① 지도 그림 조각 — 저장해둔 게 있으면 그걸 먼저 */
  if(url.hostname.endsWith('tile.openstreetmap.org')){
    e.respondWith((async () => {
      const c = await caches.open(TILE);
      const hit = await c.match(req);
      if(hit) return hit;
      try{
        const res = await fetch(req);
        if(res && res.status === 200){ c.put(req, res.clone()); trimTiles(); }
        return res;
      }catch(_){ return new Response('', {status: 504}); }
    })());
    return;
  }

  /* ② 지도·글꼴 라이브러리 — 한 번 받으면 계속 재사용 */
  if(/cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(url.hostname)){
    e.respondWith((async () => {
      const c = await caches.open(ASSET);
      const hit = await c.match(req);
      if(hit) return hit;
      try{
        const res = await fetch(req);
        if(res && (res.status === 200 || res.type === 'opaque')) c.put(req, res.clone());
        return res;
      }catch(_){
        return hit || new Response('', {status: 504});
      }
    })());
    return;
  }

  /* ③ 앱 화면 — 인터넷이 되면 최신으로, 안 되면 저장해둔 걸로 */
  if(url.origin === self.location.origin){
    e.respondWith((async () => {
      const c = await caches.open(SHELL);
      try{
        const res = await fetch(req);
        if(res && res.status === 200) c.put(req, res.clone());
        return res;
      }catch(_){
        const hit = await c.match(req) || await c.match('./index.html') || await c.match('./');
        return hit || new Response('인터넷에 연결되면 다시 열려요', {
          status: 503, headers: {'Content-Type':'text/plain;charset=utf-8'}
        });
      }
    })());
  }
});
