/**
 * Cloudflare Worker — Push Notification Sender (Cron Triggers)
 *
 * Two daily schedules:
 *   9 AM ET (1 PM UTC) — tasks due today/tomorrow from all notes
 *   9 PM ET (1 AM UTC) — unchecked tasks remaining in the "Today" note
 *
 * Needs these secrets (set via wrangler secret put):
 * - FIREBASE_PROJECT_ID
 * - FIREBASE_CLIENT_EMAIL
 * - FIREBASE_PRIVATE_KEY
 */

// date parsing (mirrors logic in dateUtils.js)

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const DATE_WITH_PARENS_REGEX =
    /\(?\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b\)?|\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow)\b/gi;

function getCalculatedDateForRelativeString(relativeString, referenceDate) {
    const s = relativeString.toLowerCase();
    const nextDate = new Date(referenceDate);

    if (s === 'today') return nextDate;
    if (s === 'tomorrow') {
        nextDate.setDate(nextDate.getDate() + 1);
        return nextDate;
    }

    const targetDayIndex = WEEKDAYS.indexOf(s);
    if (targetDayIndex === -1) return nextDate;

    const currentDayIndex = referenceDate.getDay();
    let daysUntilNext = targetDayIndex - currentDayIndex;
    if (daysUntilNext < 0) daysUntilNext += 7;

    nextDate.setDate(referenceDate.getDate() + daysUntilNext);
    return nextDate;
}

function diffDays(dateObj, now) {
    const target = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

/**
 * Clean a task line for display in a notification
 */
function cleanTaskText(taskText) {
    if (!taskText || typeof taskText !== 'string') return '';
    return taskText
        .replace(/\(([ABC])\)\s*/gi, '')   // remove priority markers
        .replace(/\(?\d{1,2}\/\d{1,2}(?:\/\d{4})?\)?/g, '') // remove dates
        .replace(/\b(today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

/**
 * Extract unchecked tasks with dates resolving to today or tomorrow.
 * Returns { today: string[], tomorrow: string[] }
 */
function extractDueSoonTasks(content, now) {
    if (!content) return { today: [], tomorrow: [] };
    const todayTasks = [];
    const tomorrowTasks = [];
    const lines = content.split('\n');
    const checkboxRegex = /^\s*-\s*\[ \]\s*(.+)$/;

    for (const line of lines) {
        const match = line.match(checkboxRegex);
        if (!match) continue;

        const taskText = match[1].trim();
        const dateRegex = new RegExp(DATE_WITH_PARENS_REGEX.source, 'gi');
        let dateMatch;
        let bucket = null; // 'today' or 'tomorrow'

        while ((dateMatch = dateRegex.exec(taskText)) !== null) {
            let dateObj;
            if (dateMatch[4]) {
                dateObj = getCalculatedDateForRelativeString(dateMatch[4], now);
            } else {
                const m = parseInt(dateMatch[1], 10);
                const d = parseInt(dateMatch[2], 10);
                const y = dateMatch[3] ? parseInt(dateMatch[3], 10) : now.getFullYear();
                dateObj = new Date(y, m - 1, d);
                if (dateObj.getMonth() !== m - 1 || dateObj.getDate() !== d) continue;
            }
            const diff = diffDays(dateObj, now);
            if (diff === 0) { bucket = 'today'; break; }
            if (diff === 1 && !bucket) { bucket = 'tomorrow'; }
        }

        if (bucket) {
            const clean = cleanTaskText(taskText);
            if (clean) {
                if (bucket === 'today') todayTasks.push(clean);
                else tomorrowTasks.push(clean);
            }
        }
    }

    return { today: todayTasks, tomorrow: tomorrowTasks };
}

/**
 * Extract ALL unchecked tasks from content (for the Today note 9 PM reminder).
 */
function extractAllUncheckedTasks(content) {
    if (!content) return [];
    const tasks = [];
    const lines = content.split('\n');
    const checkboxRegex = /^\s*-\s*\[ \]\s*(.+)$/;

    for (const line of lines) {
        const match = line.match(checkboxRegex);
        if (!match) continue;
        const clean = cleanTaskText(match[1].trim());
        if (clean) tasks.push(clean);
    }

    return tasks;
}

// firebase auth via service account JWT

async function createJWT(env) {
    const now = Math.floor(Date.now() / 1000);
    const header = { alg: 'RS256', typ: 'JWT' };
    const payload = {
        iss: env.FIREBASE_CLIENT_EMAIL,
        scope: 'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
    };

    const encodedHeader = base64url(JSON.stringify(header));
    const encodedPayload = base64url(JSON.stringify(payload));
    const signingInput = `${encodedHeader}.${encodedPayload}`;

    // Import the private key
    const privateKey = await importPrivateKey(env.FIREBASE_PRIVATE_KEY);

    // Sign
    const signature = await crypto.subtle.sign(
        { name: 'RSASSA-PKCS1-v1_5' },
        privateKey,
        new TextEncoder().encode(signingInput)
    );

    const encodedSignature = base64url(signature);
    return `${signingInput}.${encodedSignature}`;
}

function base64url(input) {
    let str;
    if (typeof input === 'string') {
        str = btoa(input);
    } else {
        str = btoa(String.fromCharCode(...new Uint8Array(input)));
    }
    return str.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function importPrivateKey(pem) {
    if (!pem || typeof pem !== 'string') {
        throw new Error('FIREBASE_PRIVATE_KEY is missing or invalid in environment bindings.');
    }
    const pemContents = pem
        .replace(/-----BEGIN PRIVATE KEY-----/g, '')
        .replace(/-----END PRIVATE KEY-----/g, '')
        .replace(/\s/g, '');

    const binaryDer = Uint8Array.from(atob(pemContents), (c) => c.charCodeAt(0));

    return crypto.subtle.importKey(
        'pkcs8',
        binaryDer,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['sign']
    );
}

async function getAccessToken(env) {
    const jwt = await createJWT(env);

    const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion: jwt,
        }).toString(),
    });

    if (!response.ok) {
        const text = await response.text();
        throw new Error(`OAuth token error: ${response.status} ${text}`);
    }

    const data = await response.json();
    return data.access_token;
}

// firestore REST API helpers

async function firestoreQuery(accessToken, projectId, collectionId, filters) {
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`;

    const structuredQuery = {
        from: [{ collectionId }],
    };

    if (filters && filters.length > 0) {
        structuredQuery.where = {
            compositeFilter: {
                op: 'AND',
                filters: filters.map(({ field, op, value }) => ({
                    fieldFilter: {
                        field: { fieldPath: field },
                        op,
                        value,
                    },
                })),
            },
        };
    }

    const response = await fetch(url, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ structuredQuery }),
    });

    if (!response.ok) {
        const text = await response.text();
        throw new Error(`Firestore query error: ${response.status} ${text}`);
    }

    const results = await response.json();
    // Filter out empty results (Firestore returns [{readTime}] when no matches)
    return results.filter((r) => r.document);
}

function extractStringField(doc, fieldName) {
    return doc.fields?.[fieldName]?.stringValue || '';
}

function extractBoolField(doc, fieldName) {
    return doc.fields?.[fieldName]?.booleanValue || false;
}

// send a single FCM push notification

async function sendFCMNotification(accessToken, projectId, token, title, body, tag) {
    const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;

    const message = {
        message: {
            token,
            notification: { title, body },
            webpush: {
                notification: {
                    icon: '/android-chrome-192x192.png',
                    badge: '/favicon-32x32.png',
                    tag: tag || 'ledger-reminder',
                    renotify: true,
                },
                fcm_options: {
                    link: 'https://your-domain.com/',
                },
            },
        },
    };

    const response = await fetch(url, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(message),
    });

    if (!response.ok) {
        const text = await response.text();
        console.error(`FCM send error for token ${token.substring(0, 20)}...: ${response.status} ${text}`);
        return false;
    }

    return true;
}

// sends the notification to all registered devices for a given user

async function sendToUser(accessToken, projectId, userId, title, body, tag) {
    const tokenResults = await firestoreQuery(accessToken, projectId, 'fcmTokens', [
        { field: 'userId', op: 'EQUAL', value: { stringValue: userId } },
    ]);

    if (tokenResults.length === 0) {
        console.log(`[PushWorker] No FCM tokens for user ${userId}`);
        return;
    }

    for (const tokenResult of tokenResults) {
        const fcmToken = extractStringField(tokenResult.document, 'token');
        if (!fcmToken) continue;
        const ok = await sendFCMNotification(accessToken, projectId, fcmToken, title, body, tag);
        console.log(`[PushWorker] ${tag} → ${userId}: ${ok ? 'OK' : 'FAILED'}`);
    }
}

function formatTaskList(tasks) {
    if (tasks.length <= 3) return tasks.join('\n');
    return `${tasks.slice(0, 3).join('\n')}\n+${tasks.length - 3} more`;
}

// morning handler: scan all task notes for items due today/tomorrow

async function handleMorning(accessToken, projectId, noteResults) {
    console.log(`[PushWorker] handleMorning: processing ${noteResults.length} notes`);
    const now = new Date();
    const userBuckets = {}; // userId -> { today: [], tomorrow: [] }

    let taskNotesFound = 0;
    for (const result of noteResults) {
        const doc = result.document;
        const userId = extractStringField(doc, 'userId');
        const noteType = extractStringField(doc, 'noteType');
        const content = extractStringField(doc, 'content');

        // Only scan Task List notes (noteType === 'task')
        if (!userId || noteType !== 'task' || !content) continue;
        taskNotesFound++;
        console.log(`[PushWorker] task note content:\n${content}`);

        const { today, tomorrow } = extractDueSoonTasks(content, now);
        console.log(`[PushWorker] extracted today: ${today.length}, tomorrow: ${tomorrow.length}`);
        if (today.length === 0 && tomorrow.length === 0) continue;

        if (!userBuckets[userId]) userBuckets[userId] = { today: [], tomorrow: [] };
        userBuckets[userId].today.push(...today);
        userBuckets[userId].tomorrow.push(...tomorrow);
    }
    console.log(`[PushWorker] handleMorning: found ${taskNotesFound} task notes`);

    const userCount = Object.keys(userBuckets).length;
    console.log(`[PushWorker] handleMorning: sending notifications to ${userCount} users`);

    for (const [userId, { today, tomorrow }] of Object.entries(userBuckets)) {
        // Collect up to 3 tasks to display, prioritizing today
        const displayTasks = [];
        displayTasks.push(...today);
        displayTasks.push(...tomorrow);

        const totalItems = displayTasks.length;
        if (totalItems === 0) continue;

        let title = '';
        if (today.length > 0 && tomorrow.length > 0) {
            title = `☀️ ${totalItems} tasks today & tomorrow`;
        } else if (today.length > 0) {
            title = `☀️ ${today.length} task${today.length === 1 ? '' : 's'} due today`;
        } else {
            title = `☀️ ${tomorrow.length} task${tomorrow.length === 1 ? '' : 's'} due tomorrow`;
        }

        const body = formatTaskList(displayTasks);
        await sendToUser(accessToken, projectId, userId, title, body, 'ledger-morning');
    }
}

// evening handler: check the "Today" note for anything unchecked

async function handleEvening(accessToken, projectId, noteResults) {
    console.log(`[PushWorker] handleEvening: processing ${noteResults.length} notes`);
    const userTasks = {}; // userId -> tasks[]

    let todayNotesFound = 0;
    for (const result of noteResults) {
        const doc = result.document;
        const userId = extractStringField(doc, 'userId');
        const noteType = extractStringField(doc, 'noteType');
        const content = extractStringField(doc, 'content');

        if (!userId || noteType !== 'today' || !content) continue;
        todayNotesFound++;

        const tasks = extractAllUncheckedTasks(content);
        if (tasks.length > 0) {
            if (!userTasks[userId]) userTasks[userId] = [];
            userTasks[userId].push(...tasks);
        }
    }
    console.log(`[PushWorker] handleEvening: found ${todayNotesFound} today notes`);

    const userCount = Object.keys(userTasks).length;
    console.log(`[PushWorker] handleEvening: sending notifications to ${userCount} users`);

    for (const [userId, tasks] of Object.entries(userTasks)) {
        const title = `🌙 ${tasks.length} task${tasks.length === 1 ? '' : 's'} left today`;
        const body = formatTaskList(tasks);
        await sendToUser(accessToken, projectId, userId, title, body, 'ledger-evening');
    }
}

// main entry point

export default {
    async scheduled(event, env, ctx) {
        const now = new Date();
        const utcHour = now.getUTCHours();
        const isMorning = utcHour >= 12 && utcHour <= 14; // 1 PM UTC = 9 AM ET
        const mode = isMorning ? 'morning' : 'evening';

        console.log(`[PushWorker] Cron triggered: ${mode} at ${now.toISOString()}`);

        try {
            const accessToken = await getAccessToken(env);
            const projectId = env.FIREBASE_PROJECT_ID;

            const noteResults = await firestoreQuery(accessToken, projectId, 'notes', [
                { field: 'isArchived', op: 'EQUAL', value: { booleanValue: false } },
                { field: 'isTrashed', op: 'EQUAL', value: { booleanValue: false } },
            ]);

            if (isMorning) {
                await handleMorning(accessToken, projectId, noteResults);
            } else {
                await handleEvening(accessToken, projectId, noteResults);
            }

            console.log(`[PushWorker] ${mode} done`);
        } catch (error) {
            console.error(`[PushWorker] ${mode} error:`, error);
        }
    },

    // Manual trigger via HTTP — use ?mode=morning or ?mode=evening
    // Requires X-Worker-Secret header matching the WORKER_SECRET environment variable.
    async fetch(request, env, ctx) {
        // Reject unauthenticated requests to prevent notification spam
        const secret = request.headers.get('X-Worker-Secret');
        if (!env.WORKER_SECRET || secret !== env.WORKER_SECRET) {
            return new Response('Unauthorized', { status: 401 });
        }

        if (request.method === 'POST') {
            const url = new URL(request.url);
            const mode = url.searchParams.get('mode') || 'morning';
            
            // Collect logs
            const logs = [];
            const originalLog = console.log;
            const originalError = console.error;
            console.log = (...args) => {
                logs.push(`[LOG] ${args.join(' ')}`);
                originalLog(...args);
            };
            console.error = (...args) => {
                logs.push(`[ERR] ${args.join(' ')}`);
                originalError(...args);
            };

            try {
                const accessToken = await getAccessToken(env);
                const projectId = env.FIREBASE_PROJECT_ID;
                const noteResults = await firestoreQuery(accessToken, projectId, 'notes', [
                    { field: 'isArchived', op: 'EQUAL', value: { booleanValue: false } },
                    { field: 'isTrashed', op: 'EQUAL', value: { booleanValue: false } },
                ]);

                if (mode === 'evening') {
                    await handleEvening(accessToken, projectId, noteResults);
                } else {
                    await handleMorning(accessToken, projectId, noteResults);
                }

                // Restore logs
                console.log = originalLog;
                console.error = originalError;

                return new Response(JSON.stringify({ ok: true, mode, logs }), {
                    headers: { 'Content-Type': 'application/json' },
                });
            } catch (e) {
                // Restore logs
                console.log = originalLog;
                console.error = originalError;

                return new Response(JSON.stringify({ ok: false, error: e.message, stack: e.stack, logs }), {
                    status: 500, headers: { 'Content-Type': 'application/json' },
                });
            }
        }

        return new Response('Push Worker — POST to trigger (add ?mode=morning or ?mode=evening)', { status: 200 });
    },
};
