self.addEventListener('push', event => {
    const voting = event.data.json().phase === 'Agenda';
    event.waitUntil(self.registration.showNotification('Extracomputer', {
        body: voting ? 'Your turn to vote' : 'Your Action turn',
        tag: 'turn',
        icon: '/ti4/img/icon.png',
    }));
});

self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(windows =>
        windows.find(client => new URL(client.url).pathname === '/player.html')?.focus()
            ?? self.clients.openWindow('/player.html')));
});
