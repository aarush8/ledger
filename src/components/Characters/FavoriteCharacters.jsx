import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNotes } from '../../context/NotesContext';
import { searchCharactersMulti } from '../../services/mediaService';
import { getOrFetchMedia, getCachedByCategory } from '../../services/mediaCacheService';
import CharacterCard from './CharacterCard';
import { Search, X, Plus, Heart, GripVertical } from 'lucide-react';
import styles from './FavoriteCharacters.module.css';

const CATEGORY = 'characters';

// Parse character names from a markdown bullet-list note
function parseCharacterNames(content) {
    if (!content) return [];
    return content
        .split('\n')
        .map(l => l.replace(/^[-*•]\s*/, '').trim())
        .filter(Boolean);
}

export default function FavoriteCharacters() {
    const { notes, addCharacter, removeCharacter, reorderCharacters, mediaOrder } = useNotes();

    // Find the characters note
    const charNote = notes.find(n => n.noteType === CATEGORY && !n.isArchived && !n.isTrashed);
    const rawNames = useMemo(() => parseCharacterNames(charNote?.content), [charNote?.content]);

    // Apply saved order, or fall through to note order
    const orderedNames = useMemo(() => {
        const savedOrder = mediaOrder?.[CATEGORY];
        if (!savedOrder || savedOrder.length === 0) return rawNames;
        // Merge: saved order first, then any new names not yet in the saved list
        const inOrder = savedOrder.filter(n => rawNames.includes(n));
        const extra = rawNames.filter(n => !savedOrder.includes(n));
        return [...inOrder, ...extra];
    }, [rawNames, mediaOrder]);

    // Fetched card data keyed by name
    const [cardData, setCardData] = useState({});
    const [loading, setLoading] = useState(true);

    // Search state
    const [query, setQuery] = useState('');
    const [suggestions, setSuggestions] = useState([]);
    const [searchLoading, setSearchLoading] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const searchRef = useRef(null);
    const abortRef = useRef(null);
    const searchInputRef = useRef(null);

    // Drag state
    const [dragIndex, setDragIndex] = useState(null);
    const [dropIndex, setDropIndex] = useState(null);
    const [localOrder, setLocalOrder] = useState(orderedNames);
    const dragNodeRef = useRef(null);
    const dragOverNodeRef = useRef(null);

    // Sync localOrder when orderedNames changes externally
    useEffect(() => {
        setLocalOrder(orderedNames);
    }, [orderedNames]);

    // Fetch card data for all characters
    useEffect(() => {
        if (orderedNames.length === 0) { setLoading(false); return; }
        let cancelled = false;
        setLoading(true);

        (async () => {
            // Bulk cache fetch first
            let cached = {};
            try { cached = await getCachedByCategory(CATEGORY); } catch { /**/ }

            const results = await Promise.all(
                orderedNames.map(async (name) => {
                    try {
                        const data = cached[name] || await getOrFetchMedia(CATEGORY, name);
                        return [name, data];
                    } catch {
                        return [name, { title: name, coverUrl: null, source: 'error', mediaType: 'character' }];
                    }
                })
            );
            if (!cancelled) {
                setCardData(Object.fromEntries(results));
                setLoading(false);
            }
        })();

        return () => { cancelled = true; };
    }, [orderedNames.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

    // Character search with debounce
    useEffect(() => {
        if (!query.trim()) { setSuggestions([]); setSearchLoading(false); return; }
        if (abortRef.current) abortRef.current.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setSearchLoading(true);

        const timer = setTimeout(async () => {
            try {
                const results = await searchCharactersMulti(query, 8, controller.signal);
                if (!controller.signal.aborted) {
                    setSuggestions(results);
                    setSearchLoading(false);
                }
            } catch (e) {
                if (e.name !== 'AbortError') setSearchLoading(false);
            }
        }, 300);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [query]);

    // Close dropdown on outside click
    useEffect(() => {
        const handler = (e) => {
            if (searchRef.current && !searchRef.current.contains(e.target)) {
                setSearchOpen(false);
            }
        };
        document.addEventListener('mousedown', handler);
        document.addEventListener('touchstart', handler);
        return () => {
            document.removeEventListener('mousedown', handler);
            document.removeEventListener('touchstart', handler);
        };
    }, []);

    const handleSelectSuggestion = useCallback(async (suggestion) => {
        setQuery('');
        setSuggestions([]);
        setSearchOpen(false);
        // Pre-populate cache with the rich data we already have
        try {
            const { cacheMedia } = await import('../../services/mediaCacheService');
            await cacheMedia(CATEGORY, suggestion.title, {
                ...suggestion,
                category: CATEGORY,
                originalTitle: suggestion.title,
            });
            // Also update local card data immediately
            setCardData(prev => ({ ...prev, [suggestion.title]: { ...suggestion, originalTitle: suggestion.title } }));
        } catch { /**/ }
        await addCharacter(suggestion.title);
    }, [addCharacter]);

    const handleRemove = useCallback(async (name) => {
        await removeCharacter(name);
        setCardData(prev => { const next = { ...prev }; delete next[name]; return next; });
    }, [removeCharacter]);

    // ── Pointer-based drag and drop ──────────────────────────────────────────
    const gridRef = useRef(null);
    const pointerDragState = useRef(null);

    const handleDragStart = useCallback((e, index) => {
        if (e.target.closest('button')) return; // Ignore clicks on the remove button
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragIndex(index);
        setDropIndex(index);
        pointerDragState.current = { startX: e.clientX, startY: e.clientY, index };
    }, []);

    const handleDragMove = useCallback((e) => {
        if (dragIndex === null || !gridRef.current) return;
        // Find which card we're hovering over
        const cards = Array.from(gridRef.current.querySelectorAll('[data-card-index]'));
        const target = cards.find(card => {
            const rect = card.getBoundingClientRect();
            return e.clientX >= rect.left && e.clientX <= rect.right &&
                   e.clientY >= rect.top && e.clientY <= rect.bottom;
        });
        if (target) {
            const idx = parseInt(target.dataset.cardIndex, 10);
            if (!isNaN(idx)) setDropIndex(idx);
        }
    }, [dragIndex]);

    const handleDragEnd = useCallback(() => {
        if (dragIndex !== null && dropIndex !== null && dragIndex !== dropIndex) {
            const next = [...localOrder];
            const [moved] = next.splice(dragIndex, 1);
            next.splice(dropIndex, 0, moved);
            setLocalOrder(next);
            reorderCharacters(next);
        }
        setDragIndex(null);
        setDropIndex(null);
    }, [dragIndex, dropIndex, localOrder, reorderCharacters]);

    const isEmpty = localOrder.length === 0;

    return (
        <div className={styles.page}>
            {/* Header */}
            <div className={styles.header}>
                <div className={styles.titleRow}>
                    <Heart className={styles.titleIcon} size={22} />
                    <h1 className={styles.title}>Favorite Characters</h1>
                </div>
                <p className={styles.subtitle}>
                    {localOrder.length > 0
                        ? `${localOrder.length} character${localOrder.length !== 1 ? 's' : ''} · drag to reorder`
                        : 'Search to add your favorite characters from any media'}
                </p>
            </div>

            {/* Search bar */}
            <div className={styles.searchArea} ref={searchRef}>
                <div className={styles.searchBox}>
                    <Search size={16} className={styles.searchIcon} />
                    <input
                        ref={searchInputRef}
                        className={styles.searchInput}
                        type="text"
                        placeholder="Search characters — anime, games, movies, TV…"
                        value={query}
                        onChange={e => { setQuery(e.target.value); setSearchOpen(true); }}
                        onFocus={() => setSearchOpen(true)}
                    />
                    {query && (
                        <button className={styles.clearBtn} onClick={() => { setQuery(''); setSuggestions([]); searchInputRef.current?.focus(); }}>
                            <X size={14} />
                        </button>
                    )}
                </div>

                {/* Suggestions dropdown */}
                {searchOpen && (query || searchLoading) && (
                    <div className={styles.dropdown}>
                        {searchLoading && suggestions.length === 0 && (
                            <div className={styles.dropdownMsg}>Searching…</div>
                        )}
                        {!searchLoading && query && suggestions.length === 0 && (
                            <div className={styles.dropdownMsg}>No characters found</div>
                        )}
                        {suggestions.map((s, i) => (
                            <button
                                key={i}
                                className={styles.suggestion}
                                onMouseDown={() => handleSelectSuggestion(s)}
                            >
                                {s.coverUrl || s.hdImageUrl ? (
                                    <img
                                        src={s.hdImageUrl || s.coverUrl}
                                        alt={s.title}
                                        className={styles.suggestionImg}
                                    />
                                ) : (
                                    <div className={styles.suggestionImgPlaceholder} />
                                )}
                                <div className={styles.suggestionText}>
                                    <span className={styles.suggestionName}>{s.title}</span>
                                    {s.fromMedia && (
                                        <span className={styles.suggestionMedia}>{s.fromMedia}</span>
                                    )}
                                </div>
                                <Plus size={14} className={styles.suggestionAdd} />
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {/* Empty state */}
            {isEmpty && !loading && (
                <div className={styles.emptyState}>
                    <div className={styles.emptyIcon}>✦</div>
                    <p className={styles.emptyTitle}>No characters yet</p>
                    <p className={styles.emptySubtitle}>Search above to add your favorites from anime, games, movies, TV, books, and beyond.</p>
                </div>
            )}

            {/* Card grid */}
            {!isEmpty && (
                <div className={styles.grid} ref={gridRef}>
                    {localOrder.map((name, index) => {
                        const data = cardData[name];
                        const imageUrl = data?.hdImageUrl || data?.coverUrl || null;
                        return (
                            <div
                                key={name}
                                data-card-index={index}
                                className={`${styles.cardWrapper} ${dropIndex === index && dragIndex !== null && dragIndex !== index ? styles.dropTarget : ''}`}
                                onPointerDown={(e) => handleDragStart(e, index)}
                                onPointerMove={handleDragMove}
                                onPointerUp={handleDragEnd}
                                onPointerCancel={handleDragEnd}
                            >
                                <CharacterCard
                                    name={name}
                                    imageUrl={imageUrl}
                                    fromMedia={data?.fromMedia || null}
                                    source={data?.source || null}
                                    isDragging={dragIndex === index}
                                    onRemove={handleRemove}
                                />
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Loading skeletons */}
            {loading && localOrder.length > 0 && (
                <div className={styles.grid}>
                    {localOrder.map((name) => (
                        <div key={name} className={styles.skeletonCard}>
                            <div className={styles.skeletonImg} />
                            <div className={styles.skeletonName} />
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
