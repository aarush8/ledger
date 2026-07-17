/**
 * Notification Service
 * Handles FCM token registration, permission requests, and token storage in Firestore.
 */

import { getMessaging, getToken, onMessage } from 'firebase/messaging';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { initializeApp, getApps } from 'firebase/app';
import { db, auth } from './firebaseConfig';

// VAPID key from Firebase Console → Project Settings → Cloud Messaging → Web Push certificates
const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY;

// Firestore collection for storing device tokens
const TOKENS_COLLECTION = 'fcmTokens';

/**
 * Check if the browser/device supports push notifications
 */
export function isNotificationSupported() {
    return (
        'Notification' in window &&
        'serviceWorker' in navigator &&
        'PushManager' in window
    );
}

// returns the current notification permission state
export function getNotificationPermission() {
    if (!isNotificationSupported()) return 'unsupported';
    return Notification.permission;
}

// registers the FCM service worker (it has to live at the root of the hosted site)
async function registerServiceWorker() {
    try {
        const registration = await navigator.serviceWorker.register(
            '/firebase-messaging-sw.js',
            { scope: '/fcm/' }
        );
        console.log('[NotificationService] SW registered:', registration.scope);
        return registration;
    } catch (error) {
        console.error('[NotificationService] SW registration failed:', error);
        throw error;
    }
}

// prompts the user for notification permission, registers the token in Firestore
// if silent=true, suppresses the error alert (used for auto-registration on app open)
export async function requestNotificationPermission({ silent = false } = {}) {
    if (!isNotificationSupported()) {
        if (!silent) alert('Push failed: Notifications not supported on this device/browser.');
        return null;
    }

    if (!VAPID_KEY) {
        if (!silent) alert('Push failed: VAPID_KEY is missing from environment variables.');
        return null;
    }

    try {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
            if (!silent) alert(`Push failed: Permission denied (status: ${permission})`);
            return null;
        }

        // Register the service worker
        const swRegistration = await registerServiceWorker();

        // Get the Firebase app instance
        const app = getApps()[0];
        const messaging = getMessaging(app);
        
        // Get FCM token
        const token = await getToken(messaging, {
            vapidKey: VAPID_KEY,
            serviceWorkerRegistration: swRegistration,
        });

        if (!token) {
            if (!silent) alert('Push failed: getToken returned null without throwing an error.');
            return null;
        }

        // Store token in Firestore under the user's UID
        await saveTokenToFirestore(token);

        // Listen for foreground messages
        onMessage(messaging, (payload) => {
            console.log('[NotificationService] Foreground message:', payload);
            // Show notification even when app is in foreground
            const { title, body } = payload.notification || {};
            if (title && Notification.permission === 'granted') {
                new Notification(title, {
                    body: body || '',
                    icon: '/android-chrome-192x192.png',
                });
            }
        });

        return token;
    } catch (error) {
        if (!silent) alert(`Push generation error: ${error.message || error}`);
        console.error('[NotificationService] Failed to get token:', error);
        return null;
    }
}

async function saveTokenToFirestore(token) {
    const user = auth.currentUser;
    if (!user) {
        alert('Firestore Write Failed: No authenticated user.');
        return;
    }

    try {
        const tokenDocRef = doc(db, TOKENS_COLLECTION, `${user.uid}_${hashToken(token)}`);
        await setDoc(tokenDocRef, {
            userId: user.uid,
            token,
            createdAt: new Date().toISOString(),
            userAgent: navigator.userAgent,
        });
        console.log('[NotificationService] Token saved to Firestore');
    } catch (error) {
        alert(`Firestore Write Error: ${error.message || error}`);
        console.error('[NotificationService] Failed to save token:', error);
    }
}

/**
 * Remove FCM token from Firestore (when user disables notifications)
 */
export async function removeTokenFromFirestore(token) {
    const user = auth.currentUser;
    if (!user) return;

    try {
        const tokenDocRef = doc(db, TOKENS_COLLECTION, `${user.uid}_${hashToken(token)}`);
        await deleteDoc(tokenDocRef);
        console.log('[NotificationService] Token removed from Firestore');
    } catch (error) {
        console.error('[NotificationService] Failed to remove token:', error);
    }
}

/**
 * Simple hash for token to use as document ID suffix
 */
function hashToken(token) {
    let hash = 0;
    for (let i = 0; i < token.length; i++) {
        const char = token.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash |= 0; // Convert to 32-bit integer
    }
    return Math.abs(hash).toString(36);
}
