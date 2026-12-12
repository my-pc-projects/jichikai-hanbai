// オフライン用キャッシュ。ファイルを直したら CACHE の数字を1つ上げる。
// 保存済みの画面をすぐに出し（電波が弱くても待たない）、電波があれば裏で新しい版を取っておく。
// 新しい版は、次に開いたときから使われる。
const CACHE='hanbai-v4';
const ASSETS=['./','./index.html','./style.css','./app.js','./xlsx.js','./qr.js','./manifest.json','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(a=>new Request(a,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('hanbai-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
  const url=e.request.url.split('#')[0].split('?')[0];
  const known=ASSETS.some(a=>new URL(a,self.registration.scope).href===url);
  if(!known&&e.request.mode!=='navigate')return;
  e.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    const hit=await cache.match(url)||(e.request.mode==='navigate'?await cache.match('./index.html'):null);
    // 裏で新しい版を取りに行く（失敗しても何もしない）
    const update=fetch(e.request,{cache:'no-cache'}).then(res=>{if(res.ok&&known)cache.put(url,res.clone());return res;}).catch(()=>null);
    if(hit){e.waitUntil(update);return hit;}
    const res=await update;if(res)return res;
    return new Response('<meta charset="utf-8"><p style="font:18px sans-serif;padding:20px">電波がつながらず、アプリを開けませんでした。電波のある所で一度開いておくと、次からは電波がなくても使えます。</p>',{headers:{'Content-Type':'text/html; charset=utf-8'}});
  })());
});
