/* eslint-disable no-undef */
// FCM service worker for background push notifications
// needs to be at the root of the hosted site so the scope matches

// Import Firebase scripts (compat versions for service worker context)
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

// Firebase config — these values are public (safe to embed)
firebase.initializeApp({
    apiKey: 'YOUR_API_KEY_HERE',
    authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
    projectId: 'YOUR_PROJECT_ID',
    storageBucket: 'YOUR_PROJECT_ID.firebasestorage.app',
    messagingSenderId: 'YOUR_MESSAGING_SENDER_ID',
    appId: 'YOUR_APP_ID',
});

const messaging = firebase.messaging();

// Force immediate installation and activation to prevent iOS from hanging the promise
self.addEventListener('install', (event) => {
    console.log('[SW] Installing new service worker...');
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    console.log('[SW] Activating new service worker...');
    event.waitUntil(self.clients.claim());
});

// Firebase handles standard notification payloads automatically in the background.
// (Removing the manual onBackgroundMessage handler prevents duplicate notifications).

// Open the app when notification is clicked
self.addEventListener('notificationclick', (event) => {
    console.log('[SW] Notification click:', event);
    event.notification.close();

    const urlToOpen = event.notification.data?.url || self.registration.scope;

    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            // If the app is already open, focus it
            for (const client of clientList) {
                if (client.url.includes(self.registration.scope) && 'focus' in client) {
                    return client.focus();
                }
            }
            // Otherwise open a new window
            return clients.openWindow(urlToOpen);
        })
    );
});
