/* Offline support: app files load from the network first (so updates arrive right away)
   and fall back to the saved copy when offline. Fonts and icons come from the saved copy first. */
const CACHE="myyarnlist-v2.0-5";
const SHELL=["./","index.html","config.js","store.js","drive.js","brag.js","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{const r=e.request;if(r.method!=="GET")return;const u=new URL(r.url);
  const fontish=/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)||/\.png$/.test(u.pathname);
  if(u.origin!==location.origin&&!fontish)return;
  if(fontish){e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{const cp=res.clone();caches.open(CACHE).then(c=>c.put(r,cp));return res})));return}
  e.respondWith(fetch(r).then(res=>{if(res.ok){const cp=res.clone();caches.open(CACHE).then(c=>c.put(r,cp))}return res}).catch(()=>caches.match(r).then(m=>m||caches.match("index.html"))))});
