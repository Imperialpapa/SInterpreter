// 한 번 열면 인터넷 없이도 열리게 하는 서비스 워커. 아래 두 값은 빌드할 때 채운다 (vite.config.ts의 offline)
const VERSION = '__VERSION__', FILES = ['__FILES__'];
const APP = `sueoro-app-${VERSION}`, MODELS = 'sueoro-models-1', HOME = new URL('./', self.location.href);

/** 이름이 그대로인 파일(첫 화면, 아이콘)은 브라우저가 기억해 둔 것을 믿지 않고 바뀌었는지 묻는다. GitHub Pages는 10분 동안 옛것을 쓰게 한다 */
const fresh = (url) => new Request(url, { cache: 'no-cache' });
self.addEventListener('install', (e) => e.waitUntil(caches.open(APP).then((c) => c.addAll(FILES.map((f) => (f.startsWith('assets/') ? f : fresh(f))))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // 같은 주소를 나누어 쓰는 다른 앱의 것은 건드리지 않는다. 바로 앞 판은 남겨서, 새 판이 나올 때 열려 있던 화면도 끝까지 돌아가게 한다
  const old = (await caches.keys()).filter((k) => k.startsWith('sueoro-app-') && k !== APP); for (const k of old.slice(0, -1)) await caches.delete(k);
  await self.clients.claim();
})()));

/** 음성을 여러 코어로 인식하려면 이 헤더가 있어야 한다. 헤더를 정할 수 없는 곳(GitHub Pages)에서도 되도록 여기서 붙인다 */
function isolate(r) {
  if (!r || r.status === 0) return r ?? Response.error();
  const headers = new Headers(r.headers); headers.set('Cross-Origin-Opener-Policy', 'same-origin'); headers.set('Cross-Origin-Embedder-Policy', 'require-corp'); headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
}
const stored = async (request) => (await (await caches.open(APP)).match(request, { ignoreVary: true })) ?? caches.match(request, { ignoreVary: true });
/** 새로 나온 앱을 먼저 찾고, 느리거나 끊겨 있으면 모아 둔 것을 연다 */
async function page(request) {
  try { const r = await Promise.race([fetch(fresh(request.url)), new Promise((_, no) => setTimeout(no, 4000))]); if (r.ok) return isolate(r); } catch { /* 인터넷이 없다 */ }
  return isolate(await stored(new URL('index.html', HOME)));
}
/** 이름에 내용이 적힌 파일과 손동작 인식기는 바뀌지 않으므로 한 번 받은 것을 계속 쓴다 */
async function file(e, request, path) {
  const kept = await stored(request); if (kept) return isolate(kept);
  const r = await fetch(request);
  if (r.ok && /\/(assets|models)\//.test(path)) { const copy = r.clone(); e.waitUntil(caches.open(/\/models\/|\.wasm$/.test(path) ? MODELS : APP).then((c) => c.put(request, copy)).catch(() => undefined)); }
  return isolate(r);
}
self.addEventListener('fetch', (e) => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== HOME.origin || !url.pathname.startsWith(HOME.pathname) || request.headers.has('range')) return;
  if (/\/models\/whisper/.test(url.pathname)) return; // 음성 인식기는 transformers.js가 스스로 모아 둔다
  e.respondWith(request.mode === 'navigate' ? page(request) : file(e, request, url.pathname));
});
