import React, { useState, memo, Suspense, lazy, useRef, useEffect } from 'react';
import { Calendar, User, Tv } from 'lucide-react';
import styles from './MediaCard.module.css';

// Lazy-load the heavy CoverPicker since it's rarely used
const CoverPicker = lazy(() => import('./CoverPicker'));

// Placeholder image (data URI for a simple gradient)
const PLACEHOLDER_IMAGE = 'data:image/svg+xml,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300" viewBox="0 0 200 300">
  <defs>
    <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#667eea;stop-opacity:1" />
      <stop offset="100%" style="stop-color:#764ba2;stop-opacity:1" />
    </linearGradient>
  </defs>
  <rect width="200" height="300" fill="url(#grad)"/>
  <text x="100" y="150" text-anchor="middle" fill="white" font-family="sans-serif" font-size="48">?</text>
</svg>
`);

// Rating options: value → { emoji, label }
const RATING_OPTIONS = [
    { value: 2, emoji: '⭐', label: 'Favorite' },
    { value: 1, emoji: '😊', label: 'Loved it' },
    { value: 0, emoji: '😐', label: 'It was okay' },
    { value: -1, emoji: '😞', label: 'Didn\'t like it' },
];

const RATING_EMOJI_MAP = Object.fromEntries(RATING_OPTIONS.map(r => [r.value, r.emoji]));
const RATING_LABEL_MAP = Object.fromEntries(RATING_OPTIONS.map(r => [r.value, r.label]));

// Detect touch-only device (no hover support)
const isTouchDevice = typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches;

const MediaCard = memo(({
    item,
    category,
    hideMeta,
    onMarkCompleted, onMoveBack, onDelete, rating, onRate, episode, totalEpisodes, onUpdateEpisode, onStartWatching }) => {
    const [imageLoaded, setImageLoaded] = useState(false);
    const [imageError, setImageError] = useState(false);
    const [showCoverPicker, setShowCoverPicker] = useState(false);
    const [showRatingPicker, setShowRatingPicker] = useState(false);
    const [showActionMenu, setShowActionMenu] = useState(false);
    const actionMenuRef = useRef(null);
    // On touch devices: false = collapsed (only rating badge), true = show all buttons
    const [expanded, setExpanded] = useState(false);
    const ratingPickerRef = useRef(null);
    const cardRef = useRef(null);
    const openedAtRef = useRef(0);

    const coverUrl = item.coverUrl && !imageError ? item.coverUrl : PLACEHOLDER_IMAGE;

    // Episode editing state
    const [isEditingEpisode, setIsEditingEpisode] = useState(false);
    const [editEpValue, setEditEpValue] = useState("");
    const episodeInputRef = useRef(null);

    const startEditingEpisode = (e) => {
        e.stopPropagation();
        setIsEditingEpisode(true);
        setEditEpValue(String(episode || 0));
    };

    const handleEpisodeInputBlur = () => {
        setIsEditingEpisode(false);
        const parsed = parseInt(editEpValue, 10);
        if (!isNaN(parsed) && parsed !== (episode || 0)) {
            onUpdateEpisode(item.originalTitle || item.title || title, parsed);
        }
    };

    const handleEpisodeInputKeyDown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleEpisodeInputBlur();
        } else if (e.key === 'Escape') {
            setIsEditingEpisode(false);
        }
    };

    // Auto-focus the input
    useEffect(() => {
        if (isEditingEpisode && episodeInputRef.current) {
            episodeInputRef.current.focus();
            episodeInputRef.current.select();
        }
    }, [isEditingEpisode]);

    const title = item.title || item.originalTitle || 'Unknown';
    const year = item.year;
    const isVideo = category === 'videos';
    const isCompleted = !!onRate; // completed cards get rating capability

    // Close rating picker when clicking/touching outside
    useEffect(() => {
        if (!showRatingPicker) return;
        const handleClickOutside = (e) => {
            // Ignore clicks within 300ms of opening (prevents touch-event race)
            if (Date.now() - openedAtRef.current < 300) return;
            if (ratingPickerRef.current && !ratingPickerRef.current.contains(e.target)) {
                setShowRatingPicker(false);
            }
            if (actionMenuRef.current && !actionMenuRef.current.contains(e.target)) {
                setShowActionMenu(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, [showRatingPicker]);

    // Collapse card when tapping outside on touch devices
    useEffect(() => {
        if (!isTouchDevice || !expanded) return;
        const handleOutsideTap = (e) => {
            if (cardRef.current && !cardRef.current.contains(e.target)) {
                setExpanded(false);
                setShowRatingPicker(false);
                setShowActionMenu(false);
            }
        };
        document.addEventListener('touchstart', handleOutsideTap);
        return () => document.removeEventListener('touchstart', handleOutsideTap);
    }, [expanded]);

    const handleClick = () => {
        if (isCompleted && isTouchDevice) {
            // 3-state: collapsed → expanded → rating picker
            if (!expanded) {
                setExpanded(true);
                return;
            }
            // Already expanded → open rating picker
            setShowRatingPicker(prev => {
                if (!prev) openedAtRef.current = Date.now();
                return !prev;
            });
            return;
        }
        if (isCompleted) {
            // Desktop: just toggle rating picker directly
            setShowRatingPicker(prev => {
                if (!prev) openedAtRef.current = Date.now();
                return !prev;
            });
            return;
        }
        // For videos, open YouTube
        if (isVideo && item.videoId) {
            window.open(`https://www.youtube.com/watch?v=${item.videoId}`, '_blank');
            return;
        }

        if (onMarkCompleted || onStartWatching) {
            if (isTouchDevice && !expanded) {
                setExpanded(true);
                return;
            }
            setShowActionMenu(prev => {
                if (!prev) openedAtRef.current = Date.now();
                return !prev;
            });
        }
    };

    const handleMarkCompleted = (e) => {
        e.stopPropagation();
        if (onMarkCompleted) {
            onMarkCompleted(item.originalTitle || item.title || title);
        }
    };

    const handleStartWatching = (e) => {
        e.stopPropagation();
        if (onStartWatching) {
            onStartWatching(item.originalTitle || item.title || title);
        }
    };

    const handleEpisodeChange = (e, delta) => {
        e.stopPropagation();
        if (onUpdateEpisode) {
            const newEp = Math.max(0, (episode || 0) + delta);
            if (totalEpisodes && newEp > totalEpisodes) return;
            onUpdateEpisode(item.originalTitle || item.title || title, newEp);
        }
    };

    const handleMoveBack = (e) => {
        e.stopPropagation();
        if (onMoveBack) {
            onMoveBack(item.originalTitle || item.title || title);
        }
    };

    const handleDelete = (e) => {
        e.stopPropagation();
        if (onDelete) {
            onDelete(item.originalTitle || item.title || title);
        }
    };

    const handleRate = (e, ratingValue) => {
        e.stopPropagation();
        if (onRate) {
            const itemTitle = item.originalTitle || item.title || title;
            // Toggle off if same rating selected
            if (rating === ratingValue) {
                onRate(itemTitle, null);
            } else {
                onRate(itemTitle, ratingValue);
            }
        }
        setShowRatingPicker(false);
        setExpanded(false);
    };

    const currentRatingEmoji = rating !== null && rating !== undefined ? RATING_EMOJI_MAP[rating] : null;

    // On touch devices, action buttons are only visible when expanded
    const showActions = !isTouchDevice || expanded;

    return (
        <div
            ref={cardRef}
            className={`${styles.card} ${isVideo || isCompleted ? styles.clickable : ''} ${expanded ? styles.expanded : ''}`}
            onClick={handleClick}
            title={title}
        >
            <div className={styles.imageWrapper}>
                {!imageLoaded && (
                    <div className={styles.skeleton}></div>
                )}
                <img
                    src={coverUrl}
                    alt={title}
                    className={`${styles.image} ${imageLoaded ? styles.imageLoaded : ''}`}
                    onLoad={() => setImageLoaded(true)}
                    onError={() => {
                        setImageError(true);
                        setImageLoaded(true);
                    }}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                />
                {isVideo && (
                    <div className={styles.playOverlay}>
                        <span className={styles.playIcon}>▶</span>
                    </div>
                )}
                {showActions && item.rating && item.rating > 0 && (
                    <div className={styles.ratingBadge}>
                        ⭐ {item.rating}
                    </div>
                )}
                {showActions && onMoveBack && (
                    <button
                        className={styles.moveBackBtn}
                        onClick={handleMoveBack}
                        title="Move back to Up Next"
                    >
                        ↩
                    </button>
                )}
                {showActions && onDelete && (
                    <button
                        className={styles.deleteBtn}
                        onClick={handleDelete}
                        title="Remove from list"
                    >
                        ✕
                    </button>
                )}
                {showActions && (
                    <button
                        className={styles.changeCoverBtn}
                        onClick={(e) => { e.stopPropagation(); setShowCoverPicker(true); }}
                        title="Change cover"
                    >
                        ↻
                    </button>
                )}

                {/* User rating emoji badge — always visible */}
                {currentRatingEmoji && (
                    <div className={styles.userRatingBadge}>
                        {currentRatingEmoji}
                    </div>
                )}

                {/* Rating picker overlay */}
                {showRatingPicker && (
                    <div className={styles.ratingPicker} ref={ratingPickerRef} onClick={e => e.stopPropagation()}>
                        {RATING_OPTIONS.map(opt => (
                            <button
                                key={opt.value}
                                className={`${styles.ratingOption} ${rating === opt.value ? styles.ratingSelected : ''}`}
                                onClick={(e) => handleRate(e, opt.value)}
                                title={opt.label}
                            >
                                {opt.emoji}
                            </button>
                        ))}
                    </div>
                )}

                {/* Action Menu overlay */}
                {showActionMenu && (onMarkCompleted || onStartWatching) && (
                    <div className={styles.actionMenu} ref={actionMenuRef} onClick={e => e.stopPropagation()}>
                        {onStartWatching && (
                            <button
                                className={styles.actionMenuBtn}
                                onClick={(e) => { handleStartWatching(e); setShowActionMenu(false); }}
                            >
                                <span className={styles.actionMenuIcon}>▶</span>
                                Start {category === 'games' ? 'Playing' : category === 'books' ? 'Reading' : 'Watching'}
                            </button>
                        )}
                        {onMarkCompleted && !onStartWatching && (
                            <button
                                className={styles.actionMenuBtn}
                                onClick={(e) => { handleMarkCompleted(e); setShowActionMenu(false); }}
                            >
                                <span className={styles.actionMenuIcon}>✓</span>
                                Mark as Completed
                            </button>
                        )}
                    </div>
                )}
            </div>
            <div className={styles.info}>
                <h3 className={styles.title}>{title}</h3>
                {currentRatingEmoji && (
                    <div className={styles.ratingLabel}>
                        <span>{currentRatingEmoji}</span>
                        <span>{RATING_LABEL_MAP[rating]}</span>
                    </div>
                )}
                {onUpdateEpisode && (
                    <div className={styles.episodeCounter} onClick={e => e.stopPropagation()}>
                        <button
                            className={styles.episodeBtn}
                            onClick={(e) => handleEpisodeChange(e, -1)}
                            disabled={!episode || episode <= 0}
                            title="Previous episode"
                        >
                            −
                        </button>
                        <span className={styles.episodeDisplay}>
                            {isEditingEpisode ? (
                                <input
                                    ref={episodeInputRef}
                                    type="number"
                                    className={styles.episodeInput}
                                    value={editEpValue}
                                    onChange={(e) => setEditEpValue(e.target.value)}
                                    onBlur={handleEpisodeInputBlur}
                                    onKeyDown={handleEpisodeInputKeyDown}
                                    onClick={e => e.stopPropagation()}
                                />
                            ) : (
                                <span onClick={startEditingEpisode} style={{ cursor: 'text' }}>
                                    {episode || 0}
                                </span>
                            )}
                            {totalEpisodes ? `/${totalEpisodes}` : ''}
                        </span>
                        <button
                            className={styles.episodeBtn}
                            onClick={(e) => handleEpisodeChange(e, 1)}
                            disabled={totalEpisodes ? (episode || 0) >= totalEpisodes : false}
                            title="Next episode"
                        >
                            +
                        </button>
                    </div>
                )}
                {!hideMeta && (
                    <>
                        <div className={styles.metaRow}>
                            {year && <span className={styles.metaItem}><Calendar size={12} /> {year}</span>}
                            {item.author && <span className={styles.metaItem}><User size={12} /> {item.author}</span>}
                            {item.channel && <span className={styles.metaItem}><Tv size={12} /> {item.channel}</span>}
                        </div>
                        {item.genres && item.genres.length > 0 && (
                            <div className={styles.genres}>
                                {item.genres.map((genre, idx) => (
                                    <span key={idx} className={styles.genreTag}>{genre}</span>
                                ))}
                            </div>
                        )}
                    </>
                )}
            </div>

            {showCoverPicker && (
                <Suspense fallback={<div className={styles.coverPickerFallback}>Loading...</div>}>
                    <CoverPicker
                        category={category}
                        title={item.originalTitle || item.title || title}
                        onClose={() => setShowCoverPicker(false)}
                        onPicked={() => {
                            // Trigger refresh so the gallery reloads from cache
                            window.dispatchEvent(new CustomEvent('upnext-refresh'));
                            window.dispatchEvent(new CustomEvent('completed-refresh'));
                        }}
                    />
                </Suspense>
            )}
        </div>
    );
});

export default MediaCard;
