self.addEventListener("push",event=>{
  if(!event.data)return;
  const message=event.data.json();
  const options={
    body:message.body||"Kasir baru saja menyelesaikan transaksi.",
    icon:"/brand-logo.png",
    badge:"/brand-logo.png",
    tag:message.tag||"sale-notification",
    data:{url:message.url||"/"}
  };
  event.waitUntil(self.registration.showNotification(message.title||"Transaksi kasir baru",options));
});

self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.url||"/",self.location.origin).href;
  event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(async clients=>{
    const client=clients.find(windowClient=>new URL(windowClient.url).origin===self.location.origin);
    if(client){
      await client.focus();
      if("navigate" in client&&client.url!==target)await client.navigate(target);
      return;
    }
    await self.clients.openWindow(target);
  }));
});
