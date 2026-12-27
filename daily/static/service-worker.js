// 旧版网站装过离线缓存。这个文件只负责把它卸载掉。
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(Promise.all([
  self.registration.unregister(),
  caches.keys().then((keys) => Promise.all(keys.filter((k) => /^bmt-reader-/.test(k)).map((k) => caches.delete(k)))),
])));
