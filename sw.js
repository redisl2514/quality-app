// 오프라인 실행용 캐시 (HTTPS 주소에서만 동작)
// 앱 파일을 수정하면 CACHE 버전을 올려야 휴대폰에 새 버전이 반영됩니다.
const CACHE = "packing-check-v25";
const ASSETS = [
  "./", "index.html", "style.css", "app.js", "db.js", "template.js", "export.js",
  "vendor/exceljs.min.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/logo.png", "equip-photo.xlsx", "issue.xlsx", "template.xlsx",
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(ASSETS.map((u) => new Request(u, { cache: "reload" })));
    await c.add("template.xlsx").catch(() => {}); // 기본 양식은 없어도 됨
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    self.clients.claim();
  })());
});

// 화면(html)과 앱 정보(manifest)는 인터넷이 되면 항상 최신으로, 안 되면 저장본으로.
// 나머지 파일은 저장본 우선 (버전이 바뀌면 통째로 새로 받음).
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const fresh = req.mode === "navigate" || req.url.endsWith(".webmanifest");
  if (fresh) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: "no-cache" });
        if (res.ok) {
          (await caches.open(CACHE)).put(req.mode === "navigate" ? "./" : req, res.clone());
          return res;
        }
        // 로그인 만료(401)면 Netlify 로그인으로 보냄. 저장본을 쓰면 다시 로그인할 길이 없어 업데이트를 못 받음
        if (res.status === 401 && req.mode === "navigate") return res;
        // 그 밖의 실패는 저장본으로 실행
        return (await caches.match(req, { ignoreSearch: true })) || (await caches.match("./")) || res;
      } catch {
        return (await caches.match(req, { ignoreSearch: true })) || caches.match("./");
      }
    })());
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((r) => r || fetch(req)));
});
