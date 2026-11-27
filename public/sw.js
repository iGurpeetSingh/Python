const CACHE='nixora-v2';const CORE=['/','/index.html','/manifest.json','/icon.svg'];self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE)));});self.addEventListener('activate',e=>e.waitUntil(Promise.all([caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))),self.clients.claim()])));self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request).then(res=>{const copy=res.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));return res}).catch(()=>caches.match('/index.html'))))});
self.addEventListener('push',event=>{
  event.waitUntil((async()=>{
    let data={};
    try{data=event.data?event.data.json():{};}catch{data={body:event.data?event.data.text():'You have a new message.'};}
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    if(windows.some(client=>client.visibilityState==='visible'&&client.focused))return;
    const title=String(data.title||'Nixora').slice(0,80);
    await self.registration.showNotification(title,{
      body:String(data.body||'You have a new message.').slice(0,180),
      icon:data.icon||'/icon.svg',
      badge:data.badge||'/icon.svg',
      tag:String(data.tag||'nixora-message'),
      renotify:true,
      data:{url:data.url||'/'}
    });
  })());
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL(event.notification.data&&event.notification.data.url||'/',self.location.origin).href;
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const sameOrigin=windows.find(client=>new URL(client.url).origin===self.location.origin);
    if(sameOrigin){await sameOrigin.navigate(target);return sameOrigin.focus();}
    return self.clients.openWindow(target);
  })());
});
