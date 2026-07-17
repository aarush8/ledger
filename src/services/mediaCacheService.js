/**
 * caches media metadata in Firestore so we don't re-hit the API every time
 * also keeps an in-memory layer so navigating back and forth doesn't re-query firestore
 */

import {
    collection,
    doc,
    getDoc,
    setDoc,
    getDocs,
    deleteDoc,
    query,
    where,
    serverTimestamp
} from 'firebase/firestore';
import { db } from './firebaseConfig';
import { searchMedia, searchCharacter } from './mediaService';

const CACHE_COLLECTION = 'mediaCache';

// in-memory cache keyed by cacheId (e.g. "anime_frieren_beyond_journeys_end")
const memoryCache = new Map();
// also cached per-category for bulk loads
const memoryCategoryCache = new Map();
// Prevent duplicate Firestore/API work when multiple cards request the same item.
const pendingRequests = new Map();


export async function clearAllCache() {
    try {
        const cacheRef = collection(db, CACHE_COLLECTION);
        const snapshot = await getDocs(cacheRef);

        const deletePromises = snapshot.docs.map(doc => deleteDoc(doc.ref));
        await Promise.all(deletePromises);

        // Clear in-memory caches too
        memoryCache.clear();
        memoryCategoryCache.clear();

        console.log(`[MediaCache] Cleared ${snapshot.size} cached items`);
        return snapshot.size;
    } catch (error) {
        console.error('[MediaCache] Clear failed:', error);
        throw error;
    }
}

/**
 * Normalize title for cache key (lowercase, remove special chars)
 */
function normalizeTitle(title) {
    return title
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, '_')
        .slice(0, 50);
}

/**
 * Generate cache document ID
 */
function getCacheId(category, title) {
    return `${category.toLowerCase()}_${normalizeTitle(title)}`;
}

// How long to cache "not found" results before retrying (24 hours in ms)
const NOT_FOUND_TTL_MS = 24 * 60 * 60 * 1000;
const MEDIA_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function getCachedAtMs(value) {
    if (!value) return null;
    if (typeof value.toMillis === 'function') return value.toMillis();
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : null;
}

function isExpired(data) {
    // Force immediate expiration for characters that were previously not found
    // so the new TVmaze logic can fetch them.
    if (data.category === 'characters' && data.source === 'not_found') {
        return true;
    }

    const cachedAtMs = getCachedAtMs(data.cachedAt);
    return cachedAtMs !== null && Date.now() - cachedAtMs > (
        data.source === 'not_found' ? NOT_FOUND_TTL_MS : MEDIA_TTL_MS
    );
}

/**
 * Get cached media metadata from Firebase (with in-memory layer).
 * Returns null for "not_found" entries older than NOT_FOUND_TTL_MS so they get re-fetched.
 */
export async function getCachedMedia(category, title) {
    const cacheId = getCacheId(category, title);

    // Check memory first
    if (memoryCache.has(cacheId)) {
        const memData = memoryCache.get(cacheId);
        // Still need to check not_found TTL
        if (!isExpired(memData)) {
            return memData;
        }
        memoryCache.delete(cacheId);
    }

    try {
        const cacheRef = doc(db, CACHE_COLLECTION, cacheId);
        const cacheDoc = await getDoc(cacheRef);

        if (cacheDoc.exists()) {
            const data = cacheDoc.data();

            // Expire stale metadata so it can be refreshed from the source API.
            if (isExpired(data)) {
                memoryCache.delete(cacheId);
                return null;
            }

            // Store in memory for subsequent reads
            memoryCache.set(cacheId, { ...data, _cachedAtMs: Date.now() });
            return data;
        }

        return null;
    } catch (error) {
        console.error('[MediaCache] Get failed:', error);
        return null;
    }
}

/**
 * Store media metadata in Firebase cache (write-through to memory)
 */
export async function cacheMedia(category, title, metadata) {
    const cacheId = getCacheId(category, title);

    const cacheData = {
        ...metadata,
        category: category.toLowerCase(),
        originalTitle: title,
        cachedAt: serverTimestamp()
    };

    // Write to memory immediately (before Firestore round-trip)
    memoryCache.set(cacheId, { ...cacheData, _cachedAtMs: Date.now() });

    // Invalidate category cache so next getCachedByCategory re-fetches
    memoryCategoryCache.delete(category.toLowerCase());

    try {
        const cacheRef = doc(db, CACHE_COLLECTION, cacheId);
        await setDoc(cacheRef, cacheData);
        return cacheData;
    } catch (error) {
        console.error('[MediaCache] Store failed:', error);
        return null;
    }
}

/**
 * Get all cached items for a category (with in-memory layer)
 */
export async function getCachedByCategory(category) {
    const catKey = category.toLowerCase();

    // Return from memory if already loaded
    if (memoryCategoryCache.has(catKey)) {
        return memoryCategoryCache.get(catKey);
    }

    try {
        const cacheRef = collection(db, CACHE_COLLECTION);
        const q = query(cacheRef, where('category', '==', catKey));
        const snapshot = await getDocs(q);

        const items = {};
        snapshot.forEach(doc => {
            const data = doc.data();
            items[data.originalTitle] = data;

            // Also populate individual memory cache
            const id = getCacheId(catKey, data.originalTitle);
            if (!memoryCache.has(id)) {
                memoryCache.set(id, { ...data, _cachedAtMs: Date.now() });
            }
        });

        // Cache the category result
        memoryCategoryCache.set(catKey, items);
        return items;
    } catch (error) {
        console.error('[MediaCache] Get by category failed:', error);
        return {};
    }
}

/**
 * Get or fetch media - cache-first pattern
 * Returns cached data if available, otherwise fetches from API and caches
 */
export async function getOrFetchMedia(category, title) {
    // 1. Check ultra-fast in-memory cache first
    const id = getCacheId(category, title);
    if (memoryCache.has(id) && !isExpired(memoryCache.get(id))) {
        return memoryCache.get(id);
    }

    if (pendingRequests.has(id)) return pendingRequests.get(id);

    const request = (async () => {
        // 2. Check Firestore persistent cache
        const cached = await getCachedMedia(category, title);
        if (cached) return cached;

        // Fetch from API — use dedicated character search for the characters category
        const metadata = category === 'characters'
            ? await searchCharacter(title)
            : await searchMedia(category, title);

        if (metadata) {
            await cacheMedia(category, title, metadata);
            return {
                ...metadata,
                category: category.toLowerCase(),
                originalTitle: title
            };
        }

        const placeholder = {
            title: title,
            coverUrl: null,
            source: 'not_found',
            mediaType: category.toLowerCase()
        };
        await cacheMedia(category, title, placeholder);

        return {
            ...placeholder,
            category: category.toLowerCase(),
            originalTitle: title
        };
    })();

    pendingRequests.set(id, request);
    try {
        return await request;
    } finally {
        pendingRequests.delete(id);
    }
}

/**
 * Bulk fetch media for all items in parsed content
 * Processes all categories and items in parallel for speed
 */
export async function fetchAllMedia(parsedContent) {
    const categoryEntries = Object.entries(parsedContent);

    // Process all categories in parallel
    const categoryResults = await Promise.all(
        categoryEntries.map(async ([category, items]) => {
            // Get cached items for this category
            let cachedItems = {};
            try {
                cachedItems = await getCachedByCategory(category);
            } catch {
                console.warn(`[MediaCache] Cache lookup failed for ${category}`);
            }

            // Process all items in parallel with timeout
            const fetchPromises = items.map(async (title) => {
                try {
                    if (cachedItems[title]) {
                        return cachedItems[title];
                    }

                    // 8 second timeout
                    const timeoutPromise = new Promise((_, reject) =>
                        setTimeout(() => reject(new Error('Timeout')), 8000)
                    );
                    return await Promise.race([getOrFetchMedia(category, title), timeoutPromise]);
                } catch (error) {
                    console.warn(`[MediaCache] Failed: ${title}`, error.message);
                    return { title, originalTitle: title, coverUrl: null, source: 'error', mediaType: category.toLowerCase(), category: category.toLowerCase() };
                }
            });

            return [category, await Promise.all(fetchPromises)];
        })
    );

    return Object.fromEntries(categoryResults);
}

export const mediaCacheService = {
    getCachedMedia,
    cacheMedia,
    getOrFetchMedia,
    fetchAllMedia,
    getCachedByCategory
};
