import React, { useState, useEffect, useRef, useCallback } from 'react';
import { searchMediaMulti } from '../../services/mediaService';
import styles from './FuzzySearchDropdown.module.css';

const MEDIA_TYPE_LABELS = {
    movie: '🎬 Movie',
    show: '📺 Show',
    anime: '💮 Anime',
    game: '🎮 Game',
    book: '📚 Book',
    video: '▶️ Video',
};

// Placeholder for items without a cover
const PLACEHOLDER_THUMB = 'data:image/svg+xml,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="46" height="64" viewBox="0 0 46 64">
  <rect width="46" height="64" rx="4" fill="#3a3a4a"/>
  <text x="23" y="36" text-anchor="middle" fill="#888" font-family="sans-serif" font-size="18">?</text>
</svg>
`);

export default function FuzzySearchDropdown({ query, category, onSelect }) {
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const listRef = useRef(null);
    const abortRef = useRef(null);

    // Debounced search
    useEffect(() => {
        // Reset on new query
        setActiveIndex(-1);

        if (!query || query.length < 2) {
            setResults([]);
            setLoading(false);
            return;
        }

        setLoading(true);

        // Cancel previous in-flight request
        if (abortRef.current) {
            abortRef.current.abort();
        }
        const controller = new AbortController();
        abortRef.current = controller;

        const timer = setTimeout(async () => {
            try {
                // Use 'all' when no category is selected, otherwise use the selected category
                const searchCategory = category || 'all';
                const data = await searchMediaMulti(searchCategory, query, 6, controller.signal);
                if (!controller.signal.aborted) {
                    setResults(data);
                    setLoading(false);
                }
            } catch (error) {
                if (error.name === 'AbortError') return;
                if (!controller.signal.aborted) {
                    setResults([]);
                    setLoading(false);
                }
            }
        }, 300);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [query, category]);

    // Scroll active item into view
    useEffect(() => {
        if (activeIndex >= 0 && listRef.current) {
            const item = listRef.current.children[activeIndex];
            item?.scrollIntoView({ block: 'nearest' });
        }
    }, [activeIndex]);

    // Keyboard handler — called from parent's onKeyDown
    const handleKeyDown = useCallback((e) => {
        if (results.length === 0) return false;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex(prev => (prev + 1) % results.length);
            return true;
        }

        if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex(prev => (prev <= 0 ? results.length - 1 : prev - 1));
            return true;
        }

        if (e.key === 'Enter' && activeIndex >= 0) {
            e.preventDefault();
            // Pass the full result object so the parent gets title + mediaType + coverUrl etc.
            onSelect(results[activeIndex]);
            return true;
        }

        return false;
    }, [results, activeIndex, onSelect]);

    // Expose keyboard handler via ref-like pattern
    // We use a layout effect to attach it to a DOM data attribute the parent reads
    useEffect(() => {
        // Store handler on a well-known global so parent can call it
        window.__fuzzySearchKeyHandler = handleKeyDown;
        return () => { delete window.__fuzzySearchKeyHandler; };
    }, [handleKeyDown]);

    // Nothing to show
    if (!query || query.length < 2) return null;
    if (!loading && results.length === 0 && query.length >= 2) {
        return (
            <div className={styles.dropdown}>
                <div className={styles.empty}>No results found</div>
            </div>
        );
    }

    return (
        <div className={styles.dropdown}>
            {loading && results.length === 0 ? (
                <div className={styles.loadingRow}>
                    <div className={styles.spinner} />
                    <span>Searching…</span>
                </div>
            ) : (
                <ul ref={listRef} className={styles.list}>
                    {results.map((item, idx) => (
                        <li
                            key={`${item.title}-${idx}`}
                            className={`${styles.item} ${idx === activeIndex ? styles.itemActive : ''}`}
                            onMouseEnter={() => setActiveIndex(idx)}
                            onMouseDown={(e) => {
                                e.preventDefault(); // prevent input blur
                                // Pass the full result object
                                onSelect(item);
                            }}
                        >
                            <img
                                className={styles.thumb}
                                src={item.coverUrl || PLACEHOLDER_THUMB}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                onError={(e) => { e.target.src = PLACEHOLDER_THUMB; }}
                            />
                            <div className={styles.meta}>
                                <span className={styles.title}>{item.title}</span>
                                <span className={styles.sub}>
                                    {item.mediaType && <span className={styles.typeBadge}>{MEDIA_TYPE_LABELS[item.mediaType] || item.mediaType}</span>}
                                    {item.year && <span>{item.year}</span>}
                                    {item.author && <span> · {item.author}</span>}
                                    {item.channel && <span> · {item.channel}</span>}
                                    {item.rating && <span> · ⭐ {item.rating}</span>}
                                </span>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
