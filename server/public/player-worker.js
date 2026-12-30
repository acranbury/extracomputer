self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));

self.addEventListener('push', event => {
    const {phase, upNext} = event.data.json();
    const voting = phase === 'Agenda';
    const body = upNext ? (voting ? 'You’re next to vote' : 'You’re up next in Action')
        : (voting ? 'Your turn to vote' : 'Your Action turn');
    event.waitUntil(self.registration.showNotification('Extracomputer', {
        body,
        // Replace the reminder and still alert when the actual turn begins.
        renotify: true,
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
