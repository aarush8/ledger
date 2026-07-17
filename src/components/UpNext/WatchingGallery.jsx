import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNotes } from '../../context/NotesContext';
import { parseUpNextContent } from '../../services/mediaService';
import { getOrFetchMedia, getCachedByCategory } from '../../services/mediaCacheService';
import { Tv, BookOpen, Gamepad2, Search, X } from 'lucide-react';
import MediaCard from './MediaCard';
import PickForMe from './PickForMe';
import { addGalleryMetadata, compareByDateAdded, filterItemsBySearch, findDuplicates, getGalleryItemKey, sortItems } from './galleryUtils';
import DuplicateBadge from './DuplicateBadge';
import styles from './UpNextGallery.module.css';

// Only these categories are supported for Watching
const WATCHING_CATEGORIES = ['anime', 'shows', 'books', 'games'];

const CATEGORY_CONFIG = {
    anime: { icon: <Tv size={20} />, label: 'Anime' },
    shows: { icon: <Tv size={20} />, label: 'Shows' },
    books: { icon: <BookOpen size={20} />, label: 'Books' },
    games: { icon: <Gamepad2 size={20} />, label: 'Games' },
};

const CATEGORY_ORDER = ['anime', 'shows', 'books', 'games'];

export default function WatchingGallery() {
    const {
        notes, moveWatchingToCompleted, removeFromNote,
        mediaProgress, setMediaProgress,
        mediaOrder, setMediaOrder
    } = useNotes();

    const [categoryData, setCategoryData] = useState({});
    const [categoryLoading, setCategoryLoading] = useState({});
    const [parsedContent, setParsedContent] = useState({});
    const [activeFilter, setActiveFilter] = useState('all');
    const [sortBy, setSortBy] = useState('date');
    const [searchQuery, setSearchQuery] = useState('');
    const [refreshKey, setRefreshKey] = useState(0);
    const [showDupesOnly, setShowDupesOnly] = useState(false);
    
    // Drag and Drop state
    const [draggedItem, setDraggedItem] = useState(null);
    const [dragOverItem, setDragOverItem] = useState(null);

    // DND Handlers
    const handleDragStart = (e, item, category) => {
        if (sortBy !== 'custom') return;
        setDraggedItem({ item, category });
        e.dataTransfer.effectAllowed = 'move';
        const target = e.currentTarget;
        setTimeout(() => {
            target.classList.add(styles.dragging);
        }, 0);
    };

    const handleDragOver = (e, item, category) => {
        if (sortBy !== 'custom' || !draggedItem || draggedItem.category !== category) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dragOverItem !== item) {
            setDragOverItem(item);
        }
    };

    const handleDrop = async (e, targetItem, category) => {
        e.preventDefault();
        if (sortBy !== 'custom' || !draggedItem || draggedItem.category !== category) return;
        
        if (draggedItem.item === targetItem) {
            setDraggedItem(null);
            setDragOverItem(null);
            return;
        }

        let currentItems = [...(categoryData[category] || [])];
        const orderArr = mediaOrder[category] || [];
        const orderMap = new Map(orderArr.map((title, i) => [title.toLowerCase(), i]));
        
        currentItems.sort((a, b) => {
            const aTitle = (a.originalTitle || a.title || '').toLowerCase();
            const bTitle = (b.originalTitle || b.title || '').toLowerCase();
            const aIndex = orderMap.has(aTitle) ? orderMap.get(aTitle) : 999999;
            const bIndex = orderMap.has(bTitle) ? orderMap.get(bTitle) : 999999;
            return aIndex - bIndex || compareByDateAdded(a, b);
        });

        const titles = currentItems.map(i => i.originalTitle || i.title);
        const draggedTitle = draggedItem.item.originalTitle || draggedItem.item.title;
        const targetTitle = targetItem.originalTitle || targetItem.title;

        const fromIndex = titles.indexOf(draggedTitle);
        const toIndex = titles.indexOf(targetTitle);

        if (fromIndex >= 0 && toIndex >= 0) {
            titles.splice(fromIndex, 1);
            titles.splice(toIndex, 0, draggedTitle);
            try {
                await setMediaOrder(category, titles);
            } catch (err) {
                console.error("Failed to save media order", err);
            }
        }

        setDraggedItem(null);
        setDragOverItem(null);
    };

    const handleDragEnd = (e) => {
        if (sortBy !== 'custom') return;
        setDraggedItem(null);
        setDragOverItem(null);
        e.currentTarget.classList.remove(styles.dragging);
    };

    // Find the Watching note
    const watchingNote = notes.find(n => n.noteType === 'watching' && !n.isArchived && !n.isTrashed);

    // Load a single category
    const loadCategory = useCallback(async (category, items) => {
        setCategoryLoading(prev => ({ ...prev, [category]: true }));

        try {
            let cachedItems = {};
            try {
                cachedItems = await getCachedByCategory(category);
            } catch {
                console.warn(`[WatchingGallery] Cache lookup failed for ${category}`);
            }

            const results = await Promise.all(
                items.map(async (entry) => {
                    const title = typeof entry === 'string' ? entry : entry.title;
                    const sortIndex = typeof entry === 'string' ? 0 : entry.sortIndex;
                    const categoryItemIndex = typeof entry === 'string' ? sortIndex : entry.categoryItemIndex;
                    const categoryRank = typeof entry === 'string' ? 0 : entry.categoryRank;
                    try {
                        let result;
                        if (cachedItems[title]) {
                            result = cachedItems[title];
                        } else {
                            const timeoutPromise = new Promise((_, reject) =>
                                setTimeout(() => reject(new Error('Timeout')), 8000)
                            );
                            result = await Promise.race([getOrFetchMedia(category, title), timeoutPromise]);
                        }
                        return addGalleryMetadata(result, category, title, sortIndex, categoryItemIndex, categoryRank);
                    } catch (error) {
                        console.warn(`[WatchingGallery] Failed: ${title}`, error.message);
                        return addGalleryMetadata({
                            title,
                            originalTitle: title,
                            coverUrl: null,
                            source: 'error',
                            mediaType: category.toLowerCase(),
                            category: category.toLowerCase()
                        }, category, title, sortIndex, categoryItemIndex, categoryRank);
                    }
                })
            );

            setCategoryData(prev => ({ ...prev, [category]: results }));
        } catch (err) {
            console.error(`[WatchingGallery] Error loading ${category}:`, err);
            setCategoryData(prev => ({ ...prev, [category]: [] }));
        } finally {
            setCategoryLoading(prev => ({ ...prev, [category]: false }));
        }
    }, []);

    // Listen for refresh events
    useEffect(() => {
        const handleRefresh = () => setRefreshKey(k => k + 1);
        window.addEventListener('watching-refresh', handleRefresh);
        window.addEventListener('upnext-refresh', handleRefresh);
        return () => {
            window.removeEventListener('watching-refresh', handleRefresh);
            window.removeEventListener('upnext-refresh', handleRefresh);
        };
    }, []);

    // Parse content and start loading
    useEffect(() => {
        if (!watchingNote?.content) {
            setParsedContent({});
            setCategoryData({});
            return;
        }

        const parsed = parseUpNextContent(watchingNote.content);

        // Filter to only watching-supported categories
        const filtered = {};
        for (const cat of WATCHING_CATEGORIES) {
            if (parsed[cat] && parsed[cat].length > 0) {
                filtered[cat] = parsed[cat];
            }
        }

        setParsedContent(filtered);

        const loadingState = {};
        for (const category of Object.keys(filtered)) {
            loadingState[category] = true;
        }
        setCategoryLoading(loadingState);
        // Prune categories that no longer exist in the note
        setCategoryData(prev => {
            const pruned = {};
            for (const key of Object.keys(prev)) {
                if (filtered[key]) pruned[key] = prev[key];
            }
            return pruned;
        });

        let sortIndex = 0;
        for (const [category, items] of Object.entries(filtered)) {
            const configuredRank = CATEGORY_ORDER.indexOf(category);
            const categoryRank = configuredRank >= 0 ? configuredRank : CATEGORY_ORDER.length;
            const indexedItems = items.map((title, categoryItemIndex) => ({
                title,
                sortIndex: sortIndex++,
                categoryItemIndex,
                categoryRank,
            }));
            if (items.length > 0) {
                loadCategory(category, indexedItems);
            } else {
                setCategoryLoading(prev => ({ ...prev, [category]: false }));
                setCategoryData(prev => ({ ...prev, [category]: [] }));
            }
        }
    }, [watchingNote?.content, loadCategory, refreshKey]);

    const availableCategories = useMemo(() => {
        return CATEGORY_ORDER.filter(cat => parsedContent[cat]?.length > 0);
    }, [parsedContent]);

    const displayCategories = useMemo(() => {
        return activeFilter === 'all'
            ? availableCategories
            : availableCategories.filter(cat => cat === activeFilter);
    }, [activeFilter, availableCategories]);

    const filteredItems = useMemo(() => {
        const items = [];
        for (const cat of displayCategories) {
            const catItems = categoryData[cat] || [];
            items.push(...catItems);
        }
        return filterItemsBySearch(items, searchQuery);
    }, [displayCategories, categoryData, searchQuery]);

    const sortedFilteredItems = useMemo(() => {
        return sortItems(filteredItems, sortBy);
    }, [filteredItems, sortBy]);

    // Duplicate detection — runs on the final visible items
    const duplicateInfo = useMemo(() => findDuplicates(sortedFilteredItems), [sortedFilteredItems]);

    // Items to display — filtered to duplicates only when active
    const displayItems = useMemo(() => {
        if (!showDupesOnly || duplicateInfo.count === 0) return sortedFilteredItems;
        return sortedFilteredItems.filter(item => {
            const key = (item.originalTitle || item.title || '').toLowerCase();
            return duplicateInfo.duplicateTitles.has(key);
        });
    }, [sortedFilteredItems, showDupesOnly, duplicateInfo]);

    // Auto-clear when duplicates disappear
    useEffect(() => {
        if (showDupesOnly && duplicateInfo.count === 0) setShowDupesOnly(false);
    }, [showDupesOnly, duplicateInfo.count]);

    if (!watchingNote) {
        return (
            <div className={styles.empty}>
                <div className={styles.emptyIcon}>📺</div>
                <h2>No Watching Note</h2>
                <p>Move items from Up Next using the "Start Watching" button to track what you're currently watching.</p>
            </div>
        );
    }

    if (availableCategories.length === 0 && Object.keys(categoryLoading).every(k => !categoryLoading[k])) {
        return (
            <div className={styles.empty}>
                <div className={styles.emptyIcon}>📭</div>
                <h2>Nothing Here Yet</h2>
                <p>Move anime, shows, books, or games from Up Next to start tracking.</p>
            </div>
        );
    }

    return (
        <div className={styles.container}>
            {/* Toolbar (Filters & Sort) */}
            {availableCategories.length > 0 && (
                <div className={styles.toolbarStack}>
                    <div className={styles.toolbar}>
                        {availableCategories.length > 1 && (
                            <div className={styles.filterBar}>
                                <button
                                    className={`${styles.filterChip} ${activeFilter === 'all' ? styles.filterActive : ''}`}
                                    onClick={() => setActiveFilter('all')}
                                >
                                    All
                                </button>
                                {availableCategories.map(cat => {
                                    const config = CATEGORY_CONFIG[cat] || { icon: '📌', label: cat };
                                    return (
                                        <button
                                            key={cat}
                                            className={`${styles.filterChip} ${activeFilter === cat ? styles.filterActive : ''}`}
                                            onClick={() => setActiveFilter(cat)}
                                        >
                                            <span>{config.icon}</span>
                                            <span>{config.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                        <div className={styles.sortToggle}>
                            <button onClick={() => setSortBy(prev => {
                                if (prev === 'date') return 'alpha';
                                if (prev === 'alpha') return 'custom';
                                return 'date';
                            })}>
                                <span className={styles.sortIcon}>{sortBy === 'date' ? '🕒' : sortBy === 'alpha' ? '🔤' : '🖐️'}</span>
                                <span className={styles.sortLabel}>{sortBy === 'date' ? 'Date Added' : sortBy === 'alpha' ? 'Alphabetical' : 'Custom'}</span>
                            </button>
                        </div>
                    </div>
                    <div className={styles.searchBox}>
                        <Search size={18} />
                        <input
                            type="search"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search gallery"
                            aria-label="Search Watching gallery"
                        />
                        <DuplicateBadge
                            count={duplicateInfo.count}
                            active={showDupesOnly}
                            onClick={() => setShowDupesOnly(prev => !prev)}
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                className={styles.clearSearch}
                                onClick={() => setSearchQuery('')}
                                aria-label="Clear search"
                            >
                                <X size={16} />
                            </button>
                        )}
                    </div>
                </div>
            )}

            {/* Pick For Me randomizer */}
            {filteredItems.length > 1 && (
                <div className={styles.pickForMeRow}>
                    <PickForMe allItems={filteredItems} />
                </div>
            )}

            {/* Global "Latest" flattened view OR Categorized view */}
            {activeFilter === 'all' && sortBy !== 'custom' ? (
                <section className={styles.category}>
                    <h2 className={styles.categoryHeader}>
                        <span className={styles.categoryIcon}>{sortBy === 'date' ? '🕒' : '🔤'}</span>
                        {sortBy === 'date' ? 'Recently Added' : 'Alphabetical'}
                        <span className={styles.categoryCount}>
                            {displayItems.length}
                        </span>
                    </h2>
                    {displayItems.length > 0 ? (
                        <div className={styles.grid}>
                            {displayItems.map((item) => {
                                const category = item.category || 'other';
                                const itemTitle = item.originalTitle || item.title;
                                const progressKey = `${category}::${itemTitle}`;
                                const progress = mediaProgress[progressKey];
                                const hasEpisodeTracking = category === 'anime' || category === 'shows';
                                
                                return (
                                    <MediaCard
                                        key={getGalleryItemKey(category, item)}
                                        item={item}
                                        category={category}
                                        hideMeta={true}
                                        onMarkCompleted={(title) => moveWatchingToCompleted(category, title)}
                                        onDelete={(title) => removeFromNote('watching', category, title)}
                                        {...(hasEpisodeTracking ? {
                                            episode: progress?.episode ?? 0,
                                            totalEpisodes: progress?.totalEpisodes ?? null,
                                            onUpdateEpisode: (title, ep) => setMediaProgress(category, title, ep),
                                        } : {})}
                                    />
                                );
                            })}
                        </div>
                    ) : (
                        <p className={styles.emptyCategory}>No items found.</p>
                    )}
                </section>
            ) : (
                displayCategories.map(category => {
                    const config = CATEGORY_CONFIG[category] || { icon: '📌', label: category };
                    let items = filterItemsBySearch(categoryData[category] || [], searchQuery);
                    const isLoading = categoryLoading[category];
                    if (sortBy === 'custom') {
                        const orderArr = mediaOrder[category] || [];
                        const orderMap = new Map(orderArr.map((title, i) => [title.toLowerCase(), i]));
                        items.sort((a, b) => {
                            const aTitle = (a.originalTitle || a.title || '').toLowerCase();
                            const bTitle = (b.originalTitle || b.title || '').toLowerCase();
                            const aIndex = orderMap.has(aTitle) ? orderMap.get(aTitle) : 999999;
                            const bIndex = orderMap.has(bTitle) ? orderMap.get(bTitle) : 999999;
                            return aIndex - bIndex || compareByDateAdded(a, b);
                        });
                    } else {
                        items = sortItems(items, sortBy);
                    }
                    if (showDupesOnly && duplicateInfo.count > 0) {
                        items = items.filter(item => {
                            const key = (item.originalTitle || item.title || '').toLowerCase();
                            return duplicateInfo.duplicateTitles.has(key);
                        });
                    }
                    const itemCount = items.length;
                    const hasEpisodeTracking = category === 'anime' || category === 'shows';

                    return (
                        <section key={category} className={styles.category}>
                            <h2 className={styles.categoryHeader}>
                                <span className={styles.categoryIcon}>{config.icon}</span>
                                {config.label}
                                <span className={styles.categoryCount}>
                                    {isLoading ? '...' : itemCount}
                                </span>
                            </h2>

                            {items.length > 0 ? (
                                <div className={`${styles.grid} ${sortBy === 'custom' ? styles.customSortGrid : ''}`}>
                                    {items.map((item) => {
                                        const itemTitle = item.originalTitle || item.title;
                                        const progressKey = `${category}::${itemTitle}`;
                                        const progress = mediaProgress[progressKey];
                                        
                                        const cardElement = (
                                            <MediaCard
                                                item={item}
                                                category={category}
                                                hideMeta={true}
                                                onMarkCompleted={(title) => moveWatchingToCompleted(category, title)}
                                                onDelete={(title) => removeFromNote('watching', category, title)}
                                                {...(hasEpisodeTracking ? {
                                                    episode: progress?.episode ?? 0,
                                                    totalEpisodes: progress?.totalEpisodes ?? null,
                                                    onUpdateEpisode: (title, ep) => setMediaProgress(category, title, ep),
                                                } : {})}
                                            />
                                        );

                                        return (
                                            <div
                                                key={getGalleryItemKey(category, item)}
                                                className={`${styles.dragWrapper} ${sortBy === 'custom' && dragOverItem === item ? styles.dragOver : ''}`}
                                                draggable={sortBy === 'custom'}
                                                onDragStart={(e) => handleDragStart(e, item, category)}
                                                onDragOver={(e) => handleDragOver(e, item, category)}
                                                onDrop={(e) => handleDrop(e, item, category)}
                                                onDragEnd={handleDragEnd}
                                            >
                                                {sortBy === 'custom' && (
                                                    <div className={styles.dragHandle}>
                                                        ≡
                                                    </div>
                                                )}
                                                {cardElement}
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : isLoading ? (
                                <div className={styles.categoryLoading}>
                                    <div className={styles.spinner}></div>
                                    <span>Loading {config.label.toLowerCase()}...</span>
                                </div>
                            ) : (
                                <p className={styles.emptyCategory}>No {config.label.toLowerCase()} here yet.</p>
                            )}
                        </section>
                    );
                })
            )}
        </div>
    );
}
