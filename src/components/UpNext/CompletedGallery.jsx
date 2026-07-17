import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNotes } from '../../context/NotesContext';
import { parseUpNextContent } from '../../services/mediaService';
import { getOrFetchMedia, getCachedByCategory } from '../../services/mediaCacheService';
import { Film, Tv, Gamepad2, BookOpen, PlaySquare, Search, X } from 'lucide-react';
import MediaCard from './MediaCard';
import { addGalleryMetadata, filterItemsBySearch, findDuplicates, getGalleryItemKey, sortItems } from './galleryUtils';
import DuplicateBadge from './DuplicateBadge';
import styles from './UpNextGallery.module.css';

// Category icons and display names
const CATEGORY_CONFIG = {
    anime: { icon: <Tv size={20} />, label: 'Anime' },
    games: { icon: <Gamepad2 size={20} />, label: 'Games' },
    movies: { icon: <Film size={20} />, label: 'Movies' },
    shows: { icon: <Tv size={20} />, label: 'Shows' },
    books: { icon: <BookOpen size={20} />, label: 'Books' },
    videos: { icon: <PlaySquare size={20} />, label: 'Videos' }
};

// Category display order
const CATEGORY_ORDER = ['anime', 'movies', 'shows', 'games', 'books', 'videos'];

export default function CompletedGallery() {
    const { notes, moveBackToUpNext, removeFromNote, mediaRatings, setMediaRating } = useNotes();
    const [categoryData, setCategoryData] = useState({});
    const [categoryLoading, setCategoryLoading] = useState({});
    const [parsedContent, setParsedContent] = useState({});
    const [activeFilter, setActiveFilter] = useState('all');
    const [ratingFilter, setRatingFilter] = useState('all');
    const [sortBy, setSortBy] = useState('date');
    const [searchQuery, setSearchQuery] = useState('');
    const [refreshKey, setRefreshKey] = useState(0);
    const [showDupesOnly, setShowDupesOnly] = useState(false);

    // Find the Completed note
    const completedNote = notes.find(n => n.noteType === 'completed' && !n.isArchived && !n.isTrashed);

    // Load a single category
    const loadCategory = useCallback(async (category, items) => {
        setCategoryLoading(prev => ({ ...prev, [category]: true }));

        try {
            let cachedItems = {};
            try {
                cachedItems = await getCachedByCategory(category);
            } catch {
                console.warn(`[CompletedGallery] Cache lookup failed for ${category}`);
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
                        console.warn(`[CompletedGallery] Failed: ${title}`, error.message);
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
            console.error(`[CompletedGallery] Error loading ${category}:`, err);
            setCategoryData(prev => ({ ...prev, [category]: [] }));
        } finally {
            setCategoryLoading(prev => ({ ...prev, [category]: false }));
        }
    }, []);

    // Listen for refresh event
    useEffect(() => {
        const handleRefresh = () => {
            // Keep existing data on screen while fetching
            setRefreshKey(k => k + 1);
        };
        window.addEventListener('completed-refresh', handleRefresh);
        return () => window.removeEventListener('completed-refresh', handleRefresh);
    }, []);

    // Parse content and start loading
    useEffect(() => {
        if (!completedNote?.content) {
            setParsedContent({});
            setCategoryData({});
            return;
        }

        const parsed = parseUpNextContent(completedNote.content);
        setParsedContent(parsed);

        const loadingState = {};
        for (const category of Object.keys(parsed)) {
            loadingState[category] = true;
        }
        setCategoryLoading(loadingState);
        // Prune categories that no longer exist in the note
        setCategoryData(prev => {
            const pruned = {};
            for (const key of Object.keys(prev)) {
                if (parsed[key]) pruned[key] = prev[key];
            }
            return pruned;
        });

        let sortIndex = 0;
        for (const [category, items] of Object.entries(parsed)) {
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
    }, [completedNote?.content, loadCategory, refreshKey]);

    // Memoize available categories
    const availableCategories = useMemo(() => {
        const categories = CATEGORY_ORDER.filter(cat => parsedContent[cat]?.length > 0);
        for (const cat of Object.keys(parsedContent)) {
            if (!categories.includes(cat) && parsedContent[cat]?.length > 0) {
                categories.push(cat);
            }
        }
        return categories;
    }, [parsedContent]);

    // Memoize display categories based on active filter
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

    const visibleFilteredItems = useMemo(() => {
        if (ratingFilter === 'all') return filteredItems;

        return filteredItems.filter(item => {
            const category = item.category || 'other';
            const itemTitle = item.originalTitle || item.title;
            const rating = mediaRatings[`${category}::${itemTitle}`];
            const isUnrated = rating === undefined || rating === null;

            if (ratingFilter === 'unrated') return isUnrated;
            return rating === ratingFilter;
        });
    }, [filteredItems, mediaRatings, ratingFilter]);

    const sortedFilteredItems = useMemo(() => {
        return sortItems(visibleFilteredItems, sortBy);
    }, [visibleFilteredItems, sortBy]);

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

    if (!completedNote) {
        return (
            <div className={styles.empty}>
                <div className={styles.emptyIcon}>✅</div>
                <h2>No Completed Items</h2>
                <p>Move items from your Up Next list to see them here.</p>
            </div>
        );
    }

    const availableRatings = [
        { value: 'all', label: 'All Ratings' },
        { value: 2, label: '⭐ Favorites' },
        { value: 1, label: '😊 Loved it' },
        { value: 0, label: '😐 Okay' },
        { value: -1, label: '😞 Didn\'t like it' },
        { value: 'unrated', label: 'Unrated' },
    ];

    if (availableCategories.length === 0 && Object.keys(categoryLoading).every(k => !categoryLoading[k])) {
        return (
            <div className={styles.empty}>
                <div className={styles.emptyIcon}>📭</div>
                <h2>Nothing Here Yet</h2>
                <p>Move items from your Up Next list to see them here.</p>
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
                            <button onClick={() => setSortBy(prev => prev === 'date' ? 'alpha' : 'date')}>
                                <span className={styles.sortIcon}>{sortBy === 'date' ? '🕒' : '🔤'}</span>
                                <span className={styles.sortLabel}>{sortBy === 'date' ? 'Date Added' : 'Alphabetical'}</span>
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
                            aria-label="Search Completed gallery"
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
                    
                    <div className={styles.ratingFilterBar}>
                        {availableRatings.map(rating => (
                            <button
                                key={rating.value}
                                className={`${styles.filterChip} ${ratingFilter === rating.value ? styles.filterActive : ''}`}
                                onClick={() => setRatingFilter(rating.value)}
                            >
                                {rating.label}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Global "Latest" flattened view OR Categorized view */}
            {activeFilter === 'all' ? (
                <section className={styles.category}>
                    <h2 className={styles.categoryHeader}>
                        <span className={styles.categoryIcon}>{sortBy === 'date' ? '🕒' : '🔤'}</span>
                        {sortBy === 'date' ? 'Recently Completed' : 'Alphabetical'}
                        <span className={styles.categoryCount}>
                            {displayItems.length}
                        </span>
                    </h2>
                    {displayItems.length > 0 ? (
                        <div className={styles.grid}>
                            {displayItems.map((item) => {
                                const category = item.category || 'other';
                                const itemTitle = item.originalTitle || item.title;
                                const ratingKey = `${category}::${itemTitle}`;

                                return (
                                    <MediaCard
                                        key={getGalleryItemKey(category, item)}
                                        item={item}
                                        category={category}
                                        onMoveBack={(title) => moveBackToUpNext(category, title)}
                                        onDelete={(title) => removeFromNote('completed', category, title)}
                                        rating={mediaRatings[ratingKey] ?? null}
                                        onRate={(title, ratingValue) => setMediaRating(category, title, ratingValue)}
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
                    
                    // Filter items by rating
                    if (ratingFilter !== 'all') {
                        items = items.filter(item => {
                            const ratingKey = `${category}::${item.originalTitle || item.title}`;
                            const rating = mediaRatings[ratingKey];
                            if (ratingFilter === 'unrated') {
                                return rating === undefined || rating === null;
                            }
                            return rating === ratingFilter;
                        });
                    }

                    const isLoading = categoryLoading[category];
                    items = sortItems(items, sortBy);
                    if (showDupesOnly && duplicateInfo.count > 0) {
                        items = items.filter(item => {
                            const key = (item.originalTitle || item.title || '').toLowerCase();
                            return duplicateInfo.duplicateTitles.has(key);
                        });
                    }
                    const itemCount = items.length;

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
                                <div className={styles.grid}>
                                    {items.map((item) => {
                                        const ratingKey = `${category}::${item.originalTitle || item.title}`;
                                        return (
                                            <MediaCard
                                                key={getGalleryItemKey(category, item)}
                                                item={item}
                                                category={category}
                                                onMoveBack={(title) => moveBackToUpNext(category, title)}
                                                onDelete={(title) => removeFromNote('completed', category, title)}
                                                rating={mediaRatings[ratingKey] ?? null}
                                                onRate={(title, ratingValue) => setMediaRating(category, title, ratingValue)}
                                            />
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
