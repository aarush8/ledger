/**
 * Media Service - External API integrations for media metadata
 * Supports: Movies, Shows, Anime (TMDB), Games (IGDB), Books (OpenLibrary), Videos (YouTube)
 */

const TMDB_READ_TOKEN = import.meta.env.VITE_TMDB_READ_TOKEN;
const YOUTUBE_API_KEY = import.meta.env.VITE_YOUTUBE_API_KEY;
const IGDB_PROXY_URL = import.meta.env.VITE_IGDB_PROXY_URL;

// TMDB Genre ID to name mappings
const TMDB_MOVIE_GENRES = {
    28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime',
    99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History',
    27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi',
    10770: 'TV Movie', 53: 'Thriller', 10752: 'War', 37: 'Western'
};

const TMDB_TV_GENRES = {
    10759: 'Action', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary',
    18: 'Drama', 10751: 'Family', 10762: 'Kids', 9648: 'Mystery', 10763: 'News',
    10764: 'Reality', 10765: 'Sci-Fi', 10766: 'Soap', 10767: 'Talk', 10768: 'War',
    37: 'Western'
};

function getGenreNames(genreIds, isTV) {
    if (!genreIds || !Array.isArray(genreIds)) return [];
    const genreMap = isTV ? TMDB_TV_GENRES : TMDB_MOVIE_GENRES;
    return genreIds.slice(0, 3).map(id => genreMap[id]).filter(Boolean);
}


/**
 * Search TMDB for movies, shows, or anime
 */
async function searchTMDB(query, type = 'multi') {
    if (!TMDB_READ_TOKEN) {
        console.warn('[MediaService] TMDB token not configured');
        return null;
    }

    // Detect season pattern: e.g., "Invincible Season 2" or "Attack on Titan S4"
    let searchQuery = query;
    let seasonNumber = null;
    const seasonMatch = query.match(/(.*?)\s+(?:Season\s*|S\s*)(\d+)$/i);

    if (seasonMatch && (type === 'tv' || type === 'multi')) {
        searchQuery = seasonMatch[1].trim();
        seasonNumber = parseInt(seasonMatch[2], 10);
    }

    const endpoint = type === 'multi'
        ? 'search/multi'
        : type === 'movie'
            ? 'search/movie'
            : 'search/tv';

    const url = `https://api.themoviedb.org/3/${endpoint}?query=${encodeURIComponent(searchQuery)}&include_adult=false&language=en-US&page=1`;

    try {
        const response = await fetch(url, {
            headers: {
                'Authorization': `Bearer ${TMDB_READ_TOKEN}`,
                'Accept': 'application/json'
            }
        });

        if (!response.ok) return null;

        const data = await response.json();
        const result = data.results?.[0];

        if (!result) return null;

        const mediaType = result.media_type || type;
        const isTV = mediaType === 'tv';

        // Detect anime: Japanese origin + Animation genre (id 16)
        const isAnime = isTV
            && (result.origin_country || []).includes('JP')
            && (result.genre_ids || []).includes(16);

        let coverUrl = result.poster_path
            ? `https://image.tmdb.org/t/p/w300${result.poster_path}`
            : null;

        // Fetch season-specific poster if a season was requested
        if (isTV && seasonNumber) {
            try {
                const seasonUrl = `https://api.themoviedb.org/3/tv/${result.id}/season/${seasonNumber}?language=en-US`;
                const seasonRes = await fetch(seasonUrl, {
                    headers: { 'Authorization': `Bearer ${TMDB_READ_TOKEN}` }
                });
                if (seasonRes.ok) {
                    const seasonData = await seasonRes.json();
                    if (seasonData.poster_path) {
                        coverUrl = `https://image.tmdb.org/t/p/w300${seasonData.poster_path}`;
                    }
                }
            } catch {
                console.warn('[MediaService] Failed to fetch season poster for', result.name, 'season', seasonNumber);
            }
        }

        const baseTitle = isTV ? result.name : result.title;
        const finalTitle = (isTV && seasonNumber) ? `${baseTitle} S${seasonNumber}` : baseTitle;

        return {
            title: finalTitle,
            coverUrl,
            year: (isTV ? result.first_air_date : result.release_date)?.split('-')[0] || null,
            releaseDate: (isTV ? result.first_air_date : result.release_date) || null,
            rating: result.vote_average ? Math.round(result.vote_average * 10) / 10 : null,
            genres: getGenreNames(result.genre_ids, isTV),
            overview: result.overview || null,
            source: 'tmdb',
            mediaType: isAnime ? 'anime' : (isTV ? 'show' : 'movie'),
            externalId: result.id || null,
            tmdbSeasonNumber: seasonNumber || null,
        };
    } catch (error) {
        console.error('[MediaService] TMDB search failed:', error);
        return null;
    }
}

/**
 * Search IGDB for games
 */
async function searchIGDB(query) {
    if (!IGDB_PROXY_URL) {
        console.warn('[MediaService] IGDB proxy URL not configured (VITE_IGDB_PROXY_URL). Deploy the Cloudflare Worker from cloudflare-worker/igdb-proxy.js and set this variable.');
        return null;
    }

    try {
        // Use the self-hosted Cloudflare Worker proxy (IGDB doesn't support browser CORS)
        // The worker now internally manages the Twitch OAuth token
        const proxyEndpoint = IGDB_PROXY_URL.replace(/\/$/, '') + '/games';

        const postOptions = (body) => ({
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain'
            },
            body
        });

        // First try an exact (case-insensitive) name match — much more accurate than fuzzy search
        const exactResponse = await fetch(proxyEndpoint, postOptions(
            `fields name,cover.image_id,first_release_date,rating,summary; where name ~ "${query}"* & version_parent = null; limit 1;`
        ));

        let result = null;

        if (exactResponse.ok) {
            const exactData = await exactResponse.json();
            result = exactData[0] || null;
        }

        // Fall back to fuzzy search if exact match found nothing
        if (!result) {
            const fuzzyResponse = await fetch(proxyEndpoint, postOptions(
                `search "${query}"; fields name,cover.image_id,first_release_date,rating,summary; where version_parent = null; limit 5;`
            ));

            if (!fuzzyResponse.ok) return null;

            const fuzzyData = await fuzzyResponse.json();

            // Pick the result whose name most closely matches the query (case-insensitive)
            const queryLower = query.toLowerCase();
            result = fuzzyData.find(g => g.name?.toLowerCase() === queryLower)
                || fuzzyData.find(g => g.name?.toLowerCase().startsWith(queryLower))
                || fuzzyData[0]
                || null;
        }

        if (!result) return null;

        return {
            title: result.name,
            coverUrl: result.cover?.image_id
                ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${result.cover.image_id}.jpg`
                : null,
            year: result.first_release_date
                ? new Date(result.first_release_date * 1000).getFullYear().toString()
                : null,
            releaseDate: result.first_release_date
                ? new Date(result.first_release_date * 1000).toISOString().split('T')[0]
                : null,
            rating: result.rating ? Math.round(result.rating) / 10 : null,
            overview: result.summary || null,
            source: 'igdb',
            mediaType: 'game',
            externalId: result.id || null,
        };
    } catch (error) {
        console.error('[MediaService] IGDB search failed:', error);
        return null;
    }
}

/**
 * Search OpenLibrary for books
 */
async function searchOpenLibrary(query) {
    try {
        const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=1`;
        const response = await fetch(url);

        if (!response.ok) return null;

        const data = await response.json();
        const result = data.docs?.[0];

        if (!result) return null;

        return {
            title: result.title,
            coverUrl: result.cover_i
                ? `https://covers.openlibrary.org/b/id/${result.cover_i}-M.jpg`
                : null,
            year: result.first_publish_year?.toString() || null,
            author: result.author_name?.[0] || null,
            overview: null,
            source: 'openlibrary',
            mediaType: 'book'
        };
    } catch (error) {
        console.error('[MediaService] OpenLibrary search failed:', error);
        return null;
    }
}

/**
 * Search YouTube for video thumbnails
 */
async function searchYouTube(query) {
    if (!YOUTUBE_API_KEY) {
        console.warn('[MediaService] YouTube API key not configured');
        return null;
    }

    try {
        const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${encodeURIComponent(query)}&type=video&maxResults=1&key=${YOUTUBE_API_KEY}`;
        const response = await fetch(url);

        if (!response.ok) return null;

        const data = await response.json();
        const result = data.items?.[0];

        if (!result) return null;

        return {
            title: result.snippet.title,
            coverUrl: result.snippet.thumbnails?.high?.url
                || result.snippet.thumbnails?.medium?.url
                || result.snippet.thumbnails?.default?.url,
            year: result.snippet.publishedAt?.split('-')[0] || null,
            channel: result.snippet.channelTitle || null,
            videoId: result.id.videoId,
            overview: result.snippet.description || null,
            source: 'youtube',
            mediaType: 'video'
        };
    } catch (error) {
        console.error('[MediaService] YouTube search failed:', error);
        return null;
    }
}

/**
 * Parse Up Next note content into categorized items
 */
export function parseUpNextContent(content) {
    if (!content) return {};

    const lines = content.split('\n');
    const categories = {};
    let currentCategory = null;

    for (const line of lines) {
        const trimmed = line.trim();

        // Check for category header (line without bullet/dash)
        if (trimmed && !trimmed.startsWith('-') && !trimmed.startsWith('*') && !trimmed.startsWith('•')) {
            // Normalize category names
            const normalized = trimmed.toLowerCase();
            if (normalized.includes('anime')) currentCategory = 'anime';
            else if (normalized.includes('game')) currentCategory = 'games';
            else if (normalized.includes('movie')) currentCategory = 'movies';
            else if (normalized.includes('show')) currentCategory = 'shows';
            else if (normalized.includes('book')) currentCategory = 'books';
            else if (normalized.includes('video')) currentCategory = 'videos';
            else currentCategory = trimmed.replace(/^#{1,6}\s+/, '').trim();

            if (!categories[currentCategory]) {
                categories[currentCategory] = [];
            }
        } else if (currentCategory && trimmed.match(/^[-*•]\s+/)) {
            // Extract item text (remove bullet and any checkbox syntax)
            const itemText = trimmed
                .replace(/^[-*•]\s+/, '')
                .replace(/^\[[ xX]\]\s*/, '')
                .replace(/\s*\([^)]*\)\s*/g, ' ')  // Remove parenthetical text like (watching)
                .trim();

            if (itemText) {
                categories[currentCategory].push(itemText);
            }
        }
    }

    return categories;
}

/**
 * Search TMDB and return multiple results
 */
async function searchTMDBMulti(query, type = 'multi', limit = 6, signal) {
    if (!TMDB_READ_TOKEN) return [];

    let searchQuery = query;
    let seasonNumber = null;
    const seasonMatch = query.match(/(.*?)\s+(?:Season\s*|S\s*)(\d+)$/i);

    if (seasonMatch && (type === 'tv' || type === 'multi')) {
        searchQuery = seasonMatch[1].trim();
        seasonNumber = parseInt(seasonMatch[2], 10);
    }

    const endpoint = type === 'multi'
        ? 'search/multi'
        : type === 'movie'
            ? 'search/movie'
            : 'search/tv';

    const url = `https://api.themoviedb.org/3/${endpoint}?query=${encodeURIComponent(searchQuery)}&include_adult=false&language=en-US&page=1`;

    try {
        const response = await fetch(url, {
            headers: {
                'Authorization': `Bearer ${TMDB_READ_TOKEN}`,
                'Accept': 'application/json'
            },
            signal
        });

        if (!response.ok) return [];

        const data = await response.json();
        const results = (data.results || []).slice(0, limit);

        const validResults = results.filter(r => (r.media_type || type) !== 'person');

        const mappedResults = await Promise.all(validResults.map(async result => {
            const mediaType = result.media_type || type;
            const isTV = mediaType === 'tv';

            // Detect anime: Japanese origin + Animation genre (id 16)
            const isAnime = isTV
                && (result.origin_country || []).includes('JP')
                && (result.genre_ids || []).includes(16);

            let coverUrl = result.poster_path
                ? `https://image.tmdb.org/t/p/w300${result.poster_path}`
                : null;

            if (isTV && seasonNumber) {
                try {
                    const seasonUrl = `https://api.themoviedb.org/3/tv/${result.id}/season/${seasonNumber}?language=en-US`;
                    const seasonRes = await fetch(seasonUrl, {
                        headers: { 'Authorization': `Bearer ${TMDB_READ_TOKEN}` },
                        signal
                    });
                    if (seasonRes.ok) {
                        const seasonData = await seasonRes.json();
                        if (seasonData.poster_path) {
                            coverUrl = `https://image.tmdb.org/t/p/w300${seasonData.poster_path}`;
                        }
                    }
                } catch {
                    console.warn('[MediaService] Failed to fetch season poster for', result.name, 'season', seasonNumber);
                }
            }

            const baseTitle = isTV ? result.name : result.title;
            const finalTitle = (isTV && seasonNumber) ? `${baseTitle} S${seasonNumber}` : baseTitle;

            return {
                title: finalTitle,
                coverUrl,
                year: (isTV ? result.first_air_date : result.release_date)?.split('-')[0] || null,
                releaseDate: (isTV ? result.first_air_date : result.release_date) || null,
                rating: result.vote_average ? Math.round(result.vote_average * 10) / 10 : null,
                genres: getGenreNames(result.genre_ids, isTV),
                source: 'tmdb',
                mediaType: isAnime ? 'anime' : (isTV ? 'show' : 'movie'),
                externalId: result.id || null,
                tmdbSeasonNumber: seasonNumber || null,
            };
        }));

        return mappedResults;
    } catch (error) {
        console.error('[MediaService] TMDB multi search failed:', error);
        return [];
    }
}

/**
 * Search IGDB and return multiple results
 */
async function searchIGDBMulti(query, limit = 6, signal) {
    if (!IGDB_PROXY_URL) return [];

    try {
        const proxyEndpoint = IGDB_PROXY_URL.replace(/\/$/, '') + '/games';

        const response = await fetch(proxyEndpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain'
            },
            body: `search "${query}"; fields name,cover.image_id,first_release_date,rating,summary; where version_parent = null; limit ${limit};`,
            signal
        });

        if (!response.ok) return [];

        const data = await response.json();
        return (data || []).map(result => ({
            title: result.name,
            coverUrl: result.cover?.image_id
                ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${result.cover.image_id}.jpg`
                : null,
            year: result.first_release_date
                ? new Date(result.first_release_date * 1000).getFullYear().toString()
                : null,
            rating: result.rating ? Math.round(result.rating) / 10 : null,
            source: 'igdb',
            mediaType: 'game'
        }));
    } catch (error) {
        console.error('[MediaService] IGDB multi search failed:', error);
        return [];
    }
}

/**
 * Search OpenLibrary and return multiple results
 */
async function searchOpenLibraryMulti(query, limit = 6, signal) {
    try {
        const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=${limit}`;
        const response = await fetch(url, { signal });

        if (!response.ok) return [];

        const data = await response.json();
        return (data.docs || []).slice(0, limit).map(result => ({
            title: result.title,
            coverUrl: result.cover_i
                ? `https://covers.openlibrary.org/b/id/${result.cover_i}-M.jpg`
                : null,
            year: result.first_publish_year?.toString() || null,
            author: result.author_name?.[0] || null,
            source: 'openlibrary',
            mediaType: 'book'
        }));
    } catch (error) {
        console.error('[MediaService] OpenLibrary multi search failed:', error);
        return [];
    }
}

/**
 * Search YouTube and return multiple results
 */
async function searchYouTubeMulti(query, limit = 6, signal) {
    if (!YOUTUBE_API_KEY) return [];

    try {
        const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${encodeURIComponent(query)}&type=video&maxResults=${limit}&key=${YOUTUBE_API_KEY}`;
        const response = await fetch(url, { signal });

        if (!response.ok) return [];

        const data = await response.json();
        return (data.items || []).map(result => ({
            title: result.snippet.title,
            coverUrl: result.snippet.thumbnails?.default?.url || null,
            year: result.snippet.publishedAt?.split('-')[0] || null,
            channel: result.snippet.channelTitle || null,
            videoId: result.id.videoId,
            source: 'youtube',
            mediaType: 'video'
        }));
    } catch (error) {
        console.error('[MediaService] YouTube multi search failed:', error);
        return [];
    }
}

/**
 * Search for multiple media results by category (for fuzzy search dropdown)
 */
export async function searchMediaMulti(category, query, limit = 6, signal) {
    const normalizedCategory = category ? category.toLowerCase() : 'all';

    switch (normalizedCategory) {
        case 'anime': {
            const results = await searchTMDBMulti(query, 'tv', Math.max(limit * 2, 8), signal);
            return results.filter(r => r.mediaType === 'anime').slice(0, limit);
        }
        case 'movies':
        case 'movie':
            return searchTMDBMulti(query, 'movie', limit, signal);
        case 'shows':
        case 'show': {
            const results = await searchTMDBMulti(query, 'tv', Math.max(limit * 2, 8), signal);
            return results.filter(r => r.mediaType === 'show').slice(0, limit);
        }
        case 'games':
        case 'game':
            return searchIGDBMulti(query, limit, signal);
        case 'books':
        case 'book':
            return searchOpenLibraryMulti(query, limit, signal);
        case 'videos':
        case 'video':
            return searchYouTubeMulti(query, limit, signal);
        default: {
            // For "All" or unknown, fetch only from TMDB (movies/shows/anime) and IGDB (games)
            const [tmdb, games] = await Promise.all([
                searchTMDBMulti(query, 'multi', 4, signal), // Movies/Shows/Anime
                searchIGDBMulti(query, 2, signal),          // Games
            ]);

            // Interleave results to show a diverse mix
            const mixed = [];
            const maxLen = Math.max(tmdb.length, games.length);
            for (let i = 0; i < maxLen; i++) {
                if (tmdb[i]) mixed.push(tmdb[i]);
                if (games[i]) mixed.push(games[i]);
            }
            return mixed.slice(0, limit);
        }
    }
}

/**
 * Search for media by category
 */
export async function searchMedia(category, title) {
    const normalizedCategory = category ? category.toLowerCase() : 'all';

    switch (normalizedCategory) {
        case 'anime':
            // Search TMDB for anime (Japanese animation) - search TV first, then multi
            // Don't append 'anime' as it causes wrong matches (e.g., Monster → Monster Strike)
            return await searchTMDB(title, 'tv') || await searchTMDB(title, 'multi');
        case 'movies':
        case 'movie':
            return searchTMDB(title, 'movie');
        case 'shows':
        case 'show':
            return searchTMDB(title, 'tv');
        case 'games':
        case 'game':
            return searchIGDB(title);
        case 'books':
        case 'book':
            return searchOpenLibrary(title);
        case 'videos':
        case 'video':
            return searchYouTube(title);
        default: {
            // Try multi-search on TMDB first as it's the most common
            const tmdbRes = await searchTMDB(title, 'multi');
            if (tmdbRes) return tmdbRes;

            // Fallback to other sources sequentially if not found (to avoid unnecessary API calls)
            return await searchIGDB(title)
                || await searchOpenLibrary(title)
                || await searchYouTube(title);
        }
    }
}

// looks up total episode count for a show/anime via TMDB
// searches by title, then grabs the detail endpoint
export async function fetchTotalEpisodes(title) {
    if (!TMDB_READ_TOKEN) return null;

    try {
        // Step 1: search for the show
        const searchUrl = `https://api.themoviedb.org/3/search/tv?query=${encodeURIComponent(title)}&include_adult=false&language=en-US&page=1`;
        const searchRes = await fetch(searchUrl, {
            headers: {
                'Authorization': `Bearer ${TMDB_READ_TOKEN}`,
                'Accept': 'application/json'
            }
        });
        if (!searchRes.ok) return null;
        const searchData = await searchRes.json();
        const firstResult = searchData.results?.[0];
        if (!firstResult) return null;

        // Step 2: get detail with episode count
        const detailUrl = `https://api.themoviedb.org/3/tv/${firstResult.id}?language=en-US`;
        const detailRes = await fetch(detailUrl, {
            headers: {
                'Authorization': `Bearer ${TMDB_READ_TOKEN}`,
                'Accept': 'application/json'
            }
        });
        if (!detailRes.ok) return null;
        const detail = await detailRes.json();

        return detail.number_of_episodes || null;
    } catch (error) {
        console.error('[MediaService] fetchTotalEpisodes failed:', error);
        return null;
    }
}

/**
 * Piped API instances (free YouTube proxy, no API key / quota needed).
 * Multiple instances for failover.
 */
const PIPED_INSTANCES = [
    'https://api.piped.private.coffee',
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.adminforge.de',
    'https://pipedapi.nosebs.ru',
];

/**
 * Search YouTube for fan-made edits/clips of a given media title.
 * Uses the Piped API (no API key, no quota limits).
 * Fetches 2 pages of results (~40 videos) for a larger pool,
 * then picks the most-viewed non-Shorts videos under 2 minutes.
 */
export async function searchYouTubeEdits(title, maxResults = 4) {
    // A broad query asking YouTube to find any of these edit types for the title
    const query = `${title} edit OR amv OR "fan edit"`;

    // Try each Piped instance until one works
    for (const instance of PIPED_INSTANCES) {
        try {
            // Fetch page 1
            const url = `${instance}/search?q=${encodeURIComponent(query)}&filter=videos`;
            const response = await fetch(url, { signal: AbortSignal.timeout(8000) });

            if (!response.ok) {
                console.warn(`[MediaService] Piped instance ${instance} returned ${response.status}, trying next...`);
                continue;
            }

            const data = await response.json();
            let allItems = data.items || [];

            // Fetch page 2 for a larger pool (best-effort, skip if we only need 1)
            if (data.nextpage && maxResults > 1) {
                try {
                    const page2Url = `${instance}/nextpage/search?q=${encodeURIComponent(query)}&filter=videos&nextpage=${encodeURIComponent(data.nextpage)}`;
                    const page2Res = await fetch(page2Url, { signal: AbortSignal.timeout(6000) });
                    if (page2Res.ok) {
                        const page2Data = await page2Res.json();
                        allItems = allItems.concat(page2Data.items || []);
                    }
                } catch (e) {
                    // Page 2 failed, continue with page 1 results
                }
            }

            if (allItems.length === 0) return [];

            // Edit-related keywords that must appear in the title
            const EDIT_KEYWORDS = /\b(edit|amv|edits|fan\s*edit|tribute|montage|mix)\b/i;

            // 5-year age limit
            const FIVE_YEARS_AGO = Date.now() - (5 * 365.25 * 24 * 60 * 60 * 1000);

            // Filter: streams, not Shorts, title contains edit keywords, uploaded within 5 years
            const streams = allItems.filter(item => {
                if (item.type !== 'stream' || item.isShort) return false;
                if (!EDIT_KEYWORDS.test(item.title || '')) return false;
                if (item.uploaded && item.uploaded < FIVE_YEARS_AGO) return false;
                return true;
            });

            // Prefer videos > 30s and ≤ 120s (2 min)
            let filtered = streams.filter(item =>
                item.duration > 30 && item.duration <= 120
            );

            // Fallback: widen to ≤ 4 minutes
            if (filtered.length === 0) {
                filtered = streams.filter(item =>
                    item.duration > 30 && item.duration <= 240
                );
            }

            // Fallback: any duration with edit keywords
            if (filtered.length === 0) {
                filtered = streams;
            }

            // Last resort: drop keyword filter but keep age limit
            if (filtered.length === 0) {
                filtered = allItems.filter(item =>
                    item.type === 'stream' &&
                    !item.isShort &&
                    (!item.uploaded || item.uploaded >= FIVE_YEARS_AGO)
                );
            }

            // Sort by views — most popular = highest quality edits
            filtered.sort((a, b) => (b.views || 0) - (a.views || 0));

            // Map to our format
            return filtered.slice(0, maxResults).map(item => {
                const videoId = item.url?.replace('/watch?v=', '') || '';
                return {
                    videoId,
                    title: item.title,
                    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                    channelTitle: item.uploaderName || '',
                    publishedAt: item.uploaded ? new Date(item.uploaded).toISOString() : null,
                    showTitle: title,
                    durationSeconds: item.duration || null,
                    views: item.views || 0,
                };
            });
        } catch (error) {
            console.warn(`[MediaService] Piped instance ${instance} failed:`, error.message);
            continue;
        }
    }

    // All instances failed
    console.error('[MediaService] All Piped instances failed for query:', query);
    return [];
}

/**
 * Fetch edits for an entire backlog of titles.
 * Returns 1 edit per title, shuffled into a randomized feed.
 * Caches results in localStorage for 6 hours.
 * 
 * @param {{ title: string, category: string }[]} items - Array of { title, category }
 */
const EDITS_CACHE_KEY = 'memos_edits_cache';
const EDITS_CACHE_TTL = 6 * 60 * 60 * 1000; // 6 hours

export async function fetchEditsForBacklog(items) {
    if (!items || items.length === 0) return [];

    // Check cache first
    try {
        const cached = localStorage.getItem(EDITS_CACHE_KEY);
        if (cached) {
            const { edits, timestamp, backlogHash } = JSON.parse(cached);
            const currentHash = items.map(i => i.title).sort().join('|');
            if (backlogHash === currentHash && Date.now() - timestamp < EDITS_CACHE_TTL && edits.length > 0) {
                console.log(`[MediaService] Using cached edits (${edits.length} items, ${Math.round((Date.now() - timestamp) / 60000)}m old)`);
                // Re-shuffle cached results for a fresh order
                const shuffled = [...edits];
                for (let i = shuffled.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
                }
                return shuffled;
            }
        }
    } catch (e) {
        // Cache read failed, continue to fetch
    }

    // Shuffle the items and pick max 8 to prevent extremely long loading times on large backlogs
    const shuffledItems = [...items].sort(() => 0.5 - Math.random()).slice(0, 8);

    console.log(`[MediaService] Fetching 1 edit each for up to 8 titles out of ${items.length}...`);

    // Fetch 1 edit per title — sequential with small delays
    const allEdits = [];
    for (let i = 0; i < shuffledItems.length; i++) {
        const { title, category } = shuffledItems[i];
        try {
            const edits = await searchYouTubeEdits(title, 1);
            if (edits.length > 0) {
                allEdits.push({ ...edits[0], category });
            }
        } catch (err) {
            console.warn(`[MediaService] Failed to fetch edit for "${title}":`, err.message);
        }
        // Small delay between requests
        if (i < shuffledItems.length - 1) {
            await new Promise(resolve => setTimeout(resolve, 200));
        }
    }

    // Fisher-Yates shuffle for a fully randomized feed
    for (let i = allEdits.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [allEdits[i], allEdits[j]] = [allEdits[j], allEdits[i]];
    }

    // Cache results
    try {
        const backlogHash = items.map(i => i.title).sort().join('|');
        localStorage.setItem(EDITS_CACHE_KEY, JSON.stringify({
            edits: allEdits,
            timestamp: Date.now(),
            backlogHash,
        }));
    } catch (e) {
        // Cache write failed, not critical
    }

    return allEdits;
}

/**
 * Search Jikan (MyAnimeList) for anime/manga characters
 */
async function searchJikanCharacter(query, signal) {
    try {
        const url = `https://api.jikan.moe/v4/characters?q=${encodeURIComponent(query)}&limit=6&order_by=favorites&sort=desc`;
        const response = await fetch(url, { signal, });
        if (!response.ok) return [];
        const data = await response.json();
        return (data.data || []).map(char => ({
            title: char.name,
            originalTitle: char.name,
            coverUrl: char.images?.jpg?.image_url || null,
            hdImageUrl: char.images?.jpg?.large_image_url || char.images?.webp?.large_image_url || char.images?.jpg?.image_url || null,
            source: 'jikan',
            mediaType: 'character',
            fromMedia: char.anime?.[0]?.anime?.title || char.manga?.[0]?.manga?.title || null,
            nicknames: char.nicknames || [],
        }));
    } catch (error) {
        if (error.name === 'AbortError') return [];
        console.warn('[MediaService] Jikan character search failed:', error.message);
        return [];
    }
}

/**
 * Search AniList GraphQL for anime/manga characters
 */
async function searchAniListCharacter(query, signal) {
    try {
        const gql = `
            query ($search: String) {
              Page(perPage: 6) {
                characters(search: $search) {
                  name { full native }
                  image { large medium }
                  media(perPage: 1) { nodes { title { romaji english } } }
                }
              }
            }
        `;
        const response = await fetch('https://graphql.anilist.co', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ query: gql, variables: { search: query } }),
            signal,
        });
        if (!response.ok) return [];
        const data = await response.json();
        const chars = data?.data?.Page?.characters || [];
        return chars.map(char => ({
            title: char.name?.full || char.name?.native || 'Unknown',
            originalTitle: char.name?.full || char.name?.native || 'Unknown',
            coverUrl: char.image?.medium || char.image?.large || null,
            hdImageUrl: char.image?.large || char.image?.medium || null,
            source: 'anilist',
            mediaType: 'character',
            fromMedia: char.media?.nodes?.[0]?.title?.english || char.media?.nodes?.[0]?.title?.romaji || null,
        }));
    } catch (error) {
        if (error.name === 'AbortError') return [];
        console.warn('[MediaService] AniList character search failed:', error.message);
        return [];
    }
}

/**
 * Search TVmaze for fictional TV/show characters by name.
 *
 * Strategy: split the character name into individual words and search TVmaze
 * for shows matching each word, then scan each show's cast for characters
 * whose name contains the full query. This surfaces characters like
 * "Patrick Jane" (The Mentalist) and "Kimball Cho" (The Mentalist) correctly.
 *
 * TVmaze's /singlesearch/shows?embed=cast returns character objects that have
 * their own `image.original` fields — actual character portrait art, not just
 * actor headshots.
 */
async function searchTVmazeShowCast(query, signal) {
    const queryLower = query.toLowerCase().trim();
    // Generate search seeds: try full query, then each individual word (skip short words)
    const words = queryLower.split(/\s+/).filter(w => w.length >= 3);
    const seeds = [...new Set([queryLower, ...words])].slice(0, 4);

    try {
        // Search for shows using each seed in parallel
        const showSearches = await Promise.all(seeds.map(async (seed) => {
            try {
                const url = `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(seed)}`;
                const res = await fetch(url, { signal });
                if (!res.ok) return [];
                const data = await res.json();
                return (data || []).slice(0, 3).map(item => item.show);
            } catch { return []; }
        }));

        // Deduplicate shows by ID
        const seenShows = new Set();
        const uniqueShows = [];
        for (const batch of showSearches) {
            for (const show of batch) {
                if (show?.id && !seenShows.has(show.id)) {
                    seenShows.add(show.id);
                    uniqueShows.push(show);
                }
            }
        }

        if (uniqueShows.length === 0) return [];

        // Fetch cast for each show (with character images embedded)
        const castResults = await Promise.all(uniqueShows.slice(0, 6).map(async (show) => {
            try {
                const url = `https://api.tvmaze.com/shows/${show.id}?embed=cast`;
                const res = await fetch(url, { signal });
                if (!res.ok) return [];
                const data = await res.json();
                const cast = data?._embedded?.cast || [];
                const matches = [];
                for (const entry of cast) {
                    const charName = entry.character?.name || '';
                    if (charName.toLowerCase().includes(queryLower) ||
                        queryLower.includes(charName.toLowerCase().split(' ')[0])) {
                        // Prefer the character's own portrait, fall back to actor headshot
                        const charImg = entry.character?.image;
                        const personImg = entry.person?.image;
                        const hdUrl = charImg?.original || personImg?.original || charImg?.medium || personImg?.medium || null;
                        const thumbUrl = charImg?.medium || personImg?.medium || null;
                        matches.push({
                            title: charName,
                            originalTitle: charName,
                            coverUrl: thumbUrl,
                            hdImageUrl: hdUrl,
                            source: 'tvmaze_cast',
                            mediaType: 'character',
                            fromMedia: show.name || null,
                        });
                    }
                }
                return matches;
            } catch { return []; }
        }));

        // Flatten and deduplicate by character name
        const seen = new Set();
        const flat = [];
        for (const batch of castResults) {
            for (const r of batch) {
                const key = r.title.toLowerCase();
                if (!seen.has(key)) { seen.add(key); flat.push(r); }
            }
        }
        return flat.slice(0, 6);
    } catch (error) {
        if (error.name === 'AbortError') return [];
        console.warn('[MediaService] TVmaze cast search failed:', error.message);
        return [];
    }
}


/**
 * Search DuckDuckGo Instant Answers API for character information.
 * This is an excellent fallback for famous characters (e.g. Kimball Cho)
 * that aren't easily searchable via TVmaze/TMDB without knowing the show name.
 */
async function searchDuckDuckGoCharacter(query, signal) {
    try {
        const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json`;
        const res = await fetch(url, { signal });
        if (!res.ok) return [];
        const data = await res.json();
        
        if (data.Heading && data.Image) {
            const imgUrl = data.Image.startsWith('http') ? data.Image : `https://duckduckgo.com${data.Image}`;
            return [{
                title: data.Heading,
                originalTitle: data.Heading,
                coverUrl: imgUrl,
                hdImageUrl: imgUrl,
                source: 'web',
                mediaType: 'character',
                fromMedia: data.AbstractSource || null,
            }];
        }
        return [];
    } catch (error) {
        if (error.name === 'AbortError') return [];
        console.warn('[MediaService] DDG character search failed:', error.message);
        return [];
    }
}

/**
 * Search for characters across all sources — anime (Jikan+AniList),
 * live-action TV/movies (TMDB cast lookup + TVmaze), and real people (TMDB person).
 * All sources run in parallel; results are deduplicated by name.
 */
export async function searchCharactersMulti(query, limit = 8, signal) {
    const [jikanResults, anilistResults, tvmazeCastResults, ddgResults] = await Promise.all([
        searchJikanCharacter(query, signal),
        searchAniListCharacter(query, signal),
        searchTVmazeShowCast(query, signal),
        searchDuckDuckGoCharacter(query, signal),
    ]);

    // Priority: anime sources first (Jikan > AniList), then live-action cast, then web
    const seen = new Set();
    const merged = [];
    for (const result of [...jikanResults, ...anilistResults, ...tvmazeCastResults, ...ddgResults]) {
        const key = result.title.toLowerCase().trim();
        if (!seen.has(key)) {
            seen.add(key);
            merged.push(result);
        }
    }
    return merged.slice(0, limit);
}

/**
 * Search for a single best-match character (for cache-based loading)
 */
export async function searchCharacter(query) {
    const results = await searchCharactersMulti(query, 1);
    return results[0] || null;
}


export const mediaService = {
    searchMedia,
    searchMediaMulti,
    parseUpNextContent,
    searchTMDB,
    searchIGDB,
    searchOpenLibrary,
    searchYouTube,
    fetchTotalEpisodes,
    searchYouTubeEdits,
    fetchEditsForBacklog,
    searchCharactersMulti,
    searchCharacter,
};
