/**
 * Calendar Service - Fetches release schedules for media in Up Next / Watching
 * Supports: TV shows & anime (TMDB episode schedules), movies (release dates), games (release dates)
 *
 * Performance strategy:
 * 1. In-memory cache (module-level Maps) — survives month navigation, instant on revisit
 * 2. localStorage cache — survives page refreshes, 6hr TTL on TMDB data
 * 3. Concurrent fetching — batches of 5 items, parallel season fetches within each item
 * 4. Prefetching — adjacent months are loaded in the background after current month resolves
 */

const TMDB_READ_TOKEN = import.meta.env.VITE_TMDB_READ_TOKEN;

const SCHEDULE_CACHE_TTL = 6 * 60 * 60 * 1000; // 6 hours

// ─── In-memory caches (instant on revisit within same session) ───────────────
const memTVDetails = new Map();    // tmdbId → details object
const memSeasonEps = new Map();    // "tmdbId_seasonNum" → episodes array
const memTitleIds = new Map();     // normalizedTitle → tmdbId
const memBuiltEvents = new Map();  // "year_month_titlesHash" → sorted events array

/**
 * Get/set localStorage cache with TTL
 */
function lsGet(key) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const { data, ts } = JSON.parse(raw);
        if (Date.now() - ts > SCHEDULE_CACHE_TTL) {
            localStorage.removeItem(key);
            return null;
        }
        return data;
    } catch {
        return null;
    }
}

function lsSet(key, data) {
    try {
        localStorage.setItem(key, JSON.stringify({ data, ts: Date.now() }));
    } catch {
        // ignore storage quota errors
    }
}

/**
 * Normalize a title into a safe cache-key fragment
 */
function normalizeForKey(s) {
    return (s || '').toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 60);
}

// ─── TMDB API helpers (with dual-layer cache) ────────────────────────────────

/**
 * Resolve a TMDB ID by title. Tries tv-specific search first, then multi.
 * Results are cached in memory + localStorage.
 */
async function resolveTMDBId(title, isMovieCategory) {
    if (!TMDB_READ_TOKEN || !title) return null;

    const searchTitle = title.replace(/\s+S(eason)?\s*\d+$/i, '').trim();
    const memKey = `${isMovieCategory ? 'mv' : 'tv'}_${normalizeForKey(searchTitle)}`;

    // Memory hit
    if (memTitleIds.has(memKey)) return memTitleIds.get(memKey);

    // localStorage hit
    const lsKey = `cal_tmdbid_${memKey}`;
    const lsCached = lsGet(lsKey);
    if (lsCached !== null) {
        memTitleIds.set(memKey, lsCached);
        return lsCached;
    }

    const type = isMovieCategory ? 'movie' : 'tv';
    const headers = { 'Authorization': `Bearer ${TMDB_READ_TOKEN}`, 'Accept': 'application/json' };

    try {
        // Try type-specific search first
        const url = `https://api.themoviedb.org/3/search/${type}?query=${encodeURIComponent(searchTitle)}&include_adult=false&language=en-US&page=1`;
        const res = await fetch(url, { headers });
        if (res.ok) {
            const data = await res.json();
            const id = data.results?.[0]?.id || null;
            if (id) {
                memTitleIds.set(memKey, id);
                lsSet(lsKey, id);
                return id;
            }
        }

        // Fallback: multi search (better for anime with unusual titles)
        if (!isMovieCategory) {
            const multiUrl = `https://api.themoviedb.org/3/search/multi?query=${encodeURIComponent(searchTitle)}&include_adult=false&language=en-US&page=1`;
            const multiRes = await fetch(multiUrl, { headers });
            if (multiRes.ok) {
                const multiData = await multiRes.json();
                const tvResult = multiData.results?.find(r => r.media_type === 'tv');
                const id = tvResult?.id ?? multiData.results?.[0]?.id ?? null;
                if (id) {
                    memTitleIds.set(memKey, id);
                    lsSet(lsKey, id);
                    return id;
                }
            }
        }

        // Not found — cache the miss
        memTitleIds.set(memKey, null);
        lsSet(lsKey, null);
        return null;
    } catch (err) {
        console.warn('[CalendarService] resolveTMDBId failed:', title, err.message);
        return null;
    }
}

/**
 * Fetch TV show details from TMDB including status and next episode
 */
async function fetchTVDetails(tmdbId) {
    if (!TMDB_READ_TOKEN || !tmdbId) return null;

    // Memory hit
    if (memTVDetails.has(tmdbId)) return memTVDetails.get(tmdbId);

    // localStorage hit
    const cacheKey = `cal_tv_${tmdbId}`;
    const cached = lsGet(cacheKey);
    if (cached) {
        memTVDetails.set(tmdbId, cached);
        return cached;
    }

    try {
        const url = `https://api.themoviedb.org/3/tv/${tmdbId}?language=en-US`;
        const res = await fetch(url, {
            headers: { 'Authorization': `Bearer ${TMDB_READ_TOKEN}`, 'Accept': 'application/json' }
        });
        if (!res.ok) return null;
        const data = await res.json();

        const result = {
            status: data.status,
            nextEpisode: data.next_episode_to_air,
            lastEpisode: data.last_episode_to_air,
            seasons: (data.seasons || []).filter(s => s.season_number > 0),
            numberOfSeasons: data.number_of_seasons,
        };

        memTVDetails.set(tmdbId, result);
        lsSet(cacheKey, result);
        return result;
    } catch (err) {
        console.warn('[CalendarService] fetchTVDetails failed for id', tmdbId, err.message);
        return null;
    }
}

/**
 * Fetch all episodes for a given TV season from TMDB
 */
async function fetchSeasonEpisodes(tmdbId, seasonNumber) {
    if (!TMDB_READ_TOKEN || !tmdbId || seasonNumber == null) return [];

    const memKey = `${tmdbId}_${seasonNumber}`;

    // Memory hit
    if (memSeasonEps.has(memKey)) return memSeasonEps.get(memKey);

    // localStorage hit
    const cacheKey = `cal_season_${tmdbId}_${seasonNumber}`;
    const cached = lsGet(cacheKey);
    if (cached) {
        memSeasonEps.set(memKey, cached);
        return cached;
    }

    try {
        const url = `https://api.themoviedb.org/3/tv/${tmdbId}/season/${seasonNumber}?language=en-US`;
        const res = await fetch(url, {
            headers: { 'Authorization': `Bearer ${TMDB_READ_TOKEN}`, 'Accept': 'application/json' }
        });
        if (!res.ok) return [];
        const data = await res.json();

        const episodes = (data.episodes || []).map(ep => ({
            episodeNumber: ep.episode_number,
            seasonNumber: ep.season_number,
            airDate: ep.air_date,
            name: ep.name,
        })).filter(ep => ep.airDate);

        memSeasonEps.set(memKey, episodes);
        lsSet(cacheKey, episodes);
        return episodes;
    } catch (err) {
        console.warn('[CalendarService] fetchSeasonEpisodes failed', tmdbId, seasonNumber, err.message);
        return [];
    }
}

// ─── Pure helpers ────────────────────────────────────────────────────────────

function isInMonth(dateStr, year, month) {
    if (!dateStr) return false;
    const [y, m] = dateStr.split('-').map(Number);
    return y === year && m - 1 === month;
}

function extractSeasonFromTitle(title) {
    if (!title) return null;
    const match = title.match(/\bS(eason)?\s*(\d+)\b/i);
    return match ? parseInt(match[2], 10) : null;
}

/**
 * Hash a sorted list of titles for use as a cache key.
 * Uses a fast, collision-resistant string hash.
 */
function hashTitles(titles) {
    const s = titles.sort().join('|');
    let h = 0;
    for (let i = 0; i < s.length; i++) {
        h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    }
    return h.toString(36);
}

// ─── Event building ─────────────────────────────────────────────────────────

async function buildEventsForItem(item, year, month) {
    const events = [];
    const category = item.category?.toLowerCase() || '';
    const mediaType = item.mediaType?.toLowerCase() || '';
    const isTV = ['anime', 'show', 'shows'].includes(mediaType) || ['anime', 'shows'].includes(category);
    const isMovie = mediaType === 'movie' || category === 'movies';
    const isGame = mediaType === 'game' || category === 'games';

    const displayTitle = item.originalTitle || item.title || '';

    // --- TV Shows & Anime ---
    if (isTV) {
        let tmdbId = item.externalId || null;
        if (!tmdbId) {
            tmdbId = await resolveTMDBId(displayTitle, false);
        }
        if (!tmdbId) return events;

        const details = await fetchTVDetails(tmdbId);
        if (!details) return events;

        const { seasons } = details;

        const titleSeasonNumber = extractSeasonFromTitle(displayTitle);
        const storedSeason = item.tmdbSeasonNumber;
        const targetSeason = titleSeasonNumber || storedSeason || null;

        const seasonsToFetch = new Set();

        if (targetSeason) {
            seasonsToFetch.add(targetSeason);
        } else if (seasons) {
            for (const s of seasons) {
                if (!s.air_date) {
                    seasonsToFetch.add(s.season_number);
                    continue;
                }
                const [sy, sm] = s.air_date.split('-').map(Number);
                if (sy > year || (sy === year && (sm - 1) > month)) continue;
                if (year - sy > 2) continue;
                seasonsToFetch.add(s.season_number);
            }
        }

        if (seasonsToFetch.size === 0 && seasons && seasons.length > 0) {
            seasonsToFetch.add(seasons[seasons.length - 1].season_number);
        }

        // Fetch all seasons in parallel (instead of sequentially)
        const seasonNumbers = Array.from(seasonsToFetch);
        const allSeasonEpisodes = await Promise.all(
            seasonNumbers.map(sn => fetchSeasonEpisodes(tmdbId, sn))
        );

        for (let i = 0; i < seasonNumbers.length; i++) {
            const seasonToFetch = seasonNumbers[i];
            const episodes = allSeasonEpisodes[i];
            const monthEpisodes = episodes.filter(ep => isInMonth(ep.airDate, year, month));

            if (monthEpisodes.length > 0) {
                for (const ep of monthEpisodes) {
                    const isPremiere = ep.seasonNumber === 1 && ep.episodeNumber === 1;
                    const isSeasonPremiere = ep.episodeNumber === 1;
                    events.push({
                        date: ep.airDate,
                        title: displayTitle,
                        subtitle: `S${ep.seasonNumber} E${ep.episodeNumber}${ep.name ? ` · ${ep.name}` : ''}`,
                        category: category || mediaType,
                        coverUrl: item.coverUrl || null,
                        isPremiere,
                        isSeasonPremiere,
                        mediaType: mediaType || 'show',
                        externalId: tmdbId,
                    });
                }
            } else {
                const seasonMeta = seasons?.find(s => s.season_number === seasonToFetch);
                const premiereDate = seasonMeta?.air_date || null;

                if (premiereDate && isInMonth(premiereDate, year, month)) {
                    events.push({
                        date: premiereDate,
                        title: displayTitle,
                        subtitle: seasonToFetch === 1 ? 'Series Premiere' : `Season ${seasonToFetch} Premiere`,
                        category: category || mediaType,
                        coverUrl: item.coverUrl || null,
                        isPremiere: seasonToFetch === 1,
                        isSeasonPremiere: true,
                        mediaType: mediaType || 'show',
                        externalId: tmdbId,
                    });
                }
            }
        }
    }

    // --- Movies ---
    if (isMovie) {
        let releaseDate = item.releaseDate || null;

        if (!releaseDate && TMDB_READ_TOKEN) {
            const tmdbId = item.externalId || await resolveTMDBId(displayTitle, true);
            if (tmdbId) {
                const cacheKey = `cal_mv_${tmdbId}`;
                let rd = lsGet(cacheKey);
                if (!rd) {
                    try {
                        const res = await fetch(`https://api.themoviedb.org/3/movie/${tmdbId}?language=en-US`, {
                            headers: { 'Authorization': `Bearer ${TMDB_READ_TOKEN}`, 'Accept': 'application/json' }
                        });
                        if (res.ok) {
                            const d = await res.json();
                            rd = d.release_date || null;
                            lsSet(cacheKey, rd);
                        }
                    } catch { /* ignore */ }
                }
                releaseDate = rd;
            }
        }

        if (releaseDate && isInMonth(releaseDate, year, month)) {
            events.push({
                date: releaseDate,
                title: displayTitle,
                subtitle: 'In Theaters',
                category: category || 'movies',
                coverUrl: item.coverUrl || null,
                isPremiere: true,
                isSeasonPremiere: false,
                mediaType: 'movie',
                externalId: item.externalId || null,
            });
        }
    }

    // --- Games ---
    if (isGame) {
        const releaseDate = item.releaseDate || null;
        if (releaseDate && isInMonth(releaseDate, year, month)) {
            events.push({
                date: releaseDate,
                title: displayTitle,
                subtitle: 'Game Release',
                category: category || 'games',
                coverUrl: item.coverUrl || null,
                isPremiere: true,
                isSeasonPremiere: false,
                mediaType: 'game',
                externalId: item.externalId || null,
            });
        }
    }

    return events;
}

/**
 * Main entry point: build all calendar events for a given month.
 * Uses in-memory cache for instant revisits.
 */
export async function buildCalendarEvents(mediaItems, year, month) {
    if (!mediaItems || mediaItems.length === 0) return [];

    // Check in-memory event cache for instant month revisits
    const titles = mediaItems.map(i => i.originalTitle || i.title || '');
    const cacheKey = `${year}_${month}_${hashTitles(titles)}`;
    if (memBuiltEvents.has(cacheKey)) {
        return memBuiltEvents.get(cacheKey);
    }

    // Filter to only categories with meaningful schedules
    const relevant = mediaItems.filter(item => {
        const mt = item.mediaType?.toLowerCase() || '';
        const cat = item.category?.toLowerCase() || '';
        return ['anime', 'show', 'movie', 'game'].includes(mt)
            || ['anime', 'shows', 'movies', 'games'].includes(cat);
    });

    // Build events with concurrency of 5 (TMDB rate limit is 40 req/10s)
    const CONCURRENCY = 5;
    const allEvents = [];

    for (let i = 0; i < relevant.length; i += CONCURRENCY) {
        const batch = relevant.slice(i, i + CONCURRENCY);
        const batchResults = await Promise.all(
            batch.map(item => buildEventsForItem(item, year, month).catch(err => {
                console.warn('[CalendarService] buildEventsForItem failed:', item.title, err.message);
                return [];
            }))
        );
        for (const evts of batchResults) {
            allEvents.push(...evts);
        }
    }

    allEvents.sort((a, b) => {
        const dateCompare = (a.date || '').localeCompare(b.date || '');
        if (dateCompare !== 0) return dateCompare;
        return (a.title || '').localeCompare(b.title || '');
    });

    // Cache in memory
    memBuiltEvents.set(cacheKey, allEvents);
    return allEvents;
}

/**
 * Prefetch events for a month in the background.
 * Silently populates caches so the month loads instantly when navigated to.
 */
export async function prefetchMonth(mediaItems, year, month) {
    try {
        await buildCalendarEvents(mediaItems, year, month);
    } catch {
        // silent prefetch — ignore errors
    }
}

/**
 * Group events by date string (YYYY-MM-DD) for easy calendar rendering
 */
export function groupEventsByDate(events) {
    const grouped = {};
    for (const event of events) {
        if (!event.date) continue;
        if (!grouped[event.date]) grouped[event.date] = [];
        grouped[event.date].push(event);
    }
    return grouped;
}

/**
 * Get category color for calendar display
 */
export function getCategoryColor(category, mediaType) {
    const cat = (category || mediaType || '').toLowerCase();
    switch (cat) {
        case 'anime': return '#9b59b6';
        case 'shows': case 'show': return '#3498db';
        case 'movies': case 'movie': return '#e74c3c';
        case 'games': case 'game': return '#2ecc71';
        default: return '#7C5CBF';
    }
}
