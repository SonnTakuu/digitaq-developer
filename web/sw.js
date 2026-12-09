self.addEventListener('push', event => {
  if (!event.data) return;
  const message = event.data.json();
  event.waitUntil(self.registration.showNotification(message.title || 'Developer', {
    body: message.body || '',
    tag: message.tag,
    icon: '/brand/icon.svg',
    data: { url: message.url || '/' },
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin);
  const href = target.origin === self.location.origin ? target.href : self.location.origin;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (tabs[0]) {
      const tab = await tabs[0].navigate(href);
      if (tab) return tab.focus();
    }
    return self.clients.openWindow(href);
  })());
});
