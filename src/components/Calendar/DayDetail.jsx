import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { getCategoryColor } from '../../services/calendarService';
import styles from './DayDetail.module.css';

const CATEGORY_EMOJI = {
    anime: '🎌',
    shows: '📺',
    show: '📺',
    movies: '🎬',
    movie: '🎬',
    games: '🎮',
    game: '🎮',
};

function getCategoryLabel(category, mediaType) {
    const cat = (category || mediaType || '').toLowerCase();
    switch (cat) {
        case 'anime': return 'Anime';
        case 'shows': case 'show': return 'TV Show';
        case 'movies': case 'movie': return 'Movie';
        case 'games': case 'game': return 'Game';
        default: return cat;
    }
}

function formatDetailDate(dateStr) {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

function PosterImage({ src, title, isPremiere }) {
    const [errored, setErrored] = React.useState(false);
    const emoji = CATEGORY_EMOJI[title] || '🎬';

    if (!src || errored) {
        return (
            <div className={`${styles.posterFallback} ${isPremiere ? styles.premiereGlow : ''}`}>
                {emoji}
            </div>
        );
    }

    return (
        <img
            src={src}
            alt={title}
            className={`${styles.poster} ${isPremiere ? styles.premiereGlow : ''}`}
            onError={() => setErrored(true)}
        />
    );
}

/**
 * DayDetail — bottom sheet / modal showing all events for a selected calendar day
 */
export default function DayDetail({ dateStr, events, onClose }) {
    const panelRef = useRef(null);

    // Close on Escape
    useEffect(() => {
        const handler = (e) => {
            if (e.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', handler);
        return () => document.removeEventListener('keydown', handler);
    }, [onClose]);

    // Close on backdrop click
    const handleOverlayClick = (e) => {
        if (e.target === e.currentTarget) onClose();
    };

    return (
        <div className={styles.overlay} onClick={handleOverlayClick} role="dialog" aria-modal="true">
            <div className={styles.panel} ref={panelRef}>
                <div className={styles.handle} />

                <div className={styles.header}>
                    <div>
                        <span className={styles.dateLabel}>{formatDetailDate(dateStr)}</span>
                        <span className={styles.eventCount}>
                            {events.length} {events.length === 1 ? 'release' : 'releases'}
                        </span>
                    </div>
                    <button
                        className={styles.closeBtn}
                        onClick={onClose}
                        aria-label="Close"
                    >
                        <X size={16} />
                    </button>
                </div>

                <div className={styles.eventList}>
                    {events.map((event, i) => {
                        const color = getCategoryColor(event.category, event.mediaType);
                        const catLabel = getCategoryLabel(event.category, event.mediaType);

                        return (
                            <div key={`${event.title}-${event.subtitle}-${i}`} className={styles.eventItem}>
                                <div className={styles.posterWrapper}>
                                    <PosterImage
                                        src={event.coverUrl}
                                        title={event.title}
                                        isPremiere={event.isPremiere}
                                    />
                                </div>

                                <div className={styles.eventInfo}>
                                    <div className={styles.eventTitle}>{event.title}</div>
                                    <div className={styles.eventSubtitle}>{event.subtitle}</div>

                                    <div className={styles.badges}>
                                        <span
                                            className={styles.categoryBadge}
                                            style={{ backgroundColor: color }}
                                        >
                                            {catLabel}
                                        </span>

                                        {event.isPremiere && (
                                            <span className={styles.premiereBadge}>
                                                ✦ Series Premiere
                                            </span>
                                        )}

                                        {!event.isPremiere && event.isSeasonPremiere && (
                                            <span className={styles.seasonPremiereBadge}>
                                                Season Premiere
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
