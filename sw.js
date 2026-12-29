const CACHE_NAME='finhub-shell-v1.11.6-r1';
const SHELL=[
  './','./index.html','./tools.json','./guides.json','./laws-data.json','./legal-lookup/index.html','./manifest.webmanifest',
  './config.js','./settings.html','./settings.js','./services/githubSync.js',
  './session.html','./session-manager.js','./mascot-mo.js',
  './data/lobby-config.json','./data/daily-tips.json','./data/daily-english.json',
  './legal-monitor/latest.json','./tools/tieng-anh-ke-toan/index.html','./tools/price-comparison/index.html','./tools/smile-price-upload/index.html',
  './assets/favicon.svg','./assets/app-icon.svg','./assets/finhub-social.svg','./assets/tool-covers.svg','./assets/finhub-cat-background.webp','./assets/finhub-cat-cutout.webp','./assets/finhub-meo-mo-transparent.webp'
];
const SHELL_PATHS=new Set(SHELL.map(path=>new URL(path,self.registration.scope).pathname));
function cacheKey(requestUrl){
  const url=new URL(requestUrl);
  url.search='';
  url.hash='';
  return url.href;
}
async function networkFirst(request,key){
  try{
    const response=await fetch(request);
    if(response.ok){
      const cache=await caches.open(CACHE_NAME);
      await cache.put(key,response.clone());
    }
    return response;
  }catch(error){
    const cached=await caches.match(key);
    if(cached)return cached;
    throw error;
  }
}
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate',event=>{
  event.waitUntil(
    caches.keys().then(keys=>Promise.all(
      keys.filter(key=>key.startsWith('finhub-shell-')&&key!==CACHE_NAME).map(key=>caches.delete(key))
    ))
  );
  self.clients.claim();
});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return;
  const key=cacheKey(request.url);
  if(request.mode==='navigate'){
    event.respondWith(networkFirst(request,key).catch(async()=>{
      const cached=await caches.match(key);
      if(cached)return cached;
      const lobbyPath=new URL('./index.html',self.registration.scope).pathname;
      if(url.pathname===lobbyPath)return (await caches.match(new URL('./index.html',self.registration.scope).href))||Response.error();
      return new Response('Trang này chưa được lưu ngoại tuyến. Hãy mở trang khi có kết nối mạng trước.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
    }));
    return;
  }
  if(SHELL_PATHS.has(url.pathname)){
    event.respondWith(networkFirst(request,key).catch(async()=>{
      const cached=await caches.match(key)||await caches.match(key,{ignoreSearch:true});
      return cached||Response.error();
    }));
  }
});
