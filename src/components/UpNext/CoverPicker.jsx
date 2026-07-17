import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { searchMediaMulti } from '../../services/mediaService';
import { cacheMedia } from '../../services/mediaCacheService';
import styles from './CoverPicker.module.css';

/**
 * Modal that lets the user pick a different cover for a media item.
 *
 * Props:
 *   category    – e.g. 'anime', 'games'
 *   title       – the item title to search for
 *   onClose     – called when modal is dismissed
 *   onPicked    – called after the user picks a new cover (triggers refresh)
 */
export default function CoverPicker({ category, title, onClose, onPicked }) {
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);

        searchMediaMulti(category, title, 12)
            .then(data => {
                if (!cancelled) {
                    setResults(data);
                    setLoading(false);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setResults([]);
                    setLoading(false);
                }
            });

        return () => { cancelled = true; };
    }, [category, title]);

    const handlePick = async (item) => {
        try {
            // Overwrite the cached entry with the user's chosen result
            await cacheMedia(category, title, {
                title: item.title,
                coverUrl: item.coverUrl || null,
                year: item.year || null,
                rating: item.rating || null,
                genres: item.genres || [],
                overview: item.overview || null,
                source: item.source || 'manual-pick',
                mediaType: item.mediaType || category,
            });
            onPicked?.();
        } catch (e) {
            console.error('[CoverPicker] Cache update failed:', e);
        }
        onClose();
    };

    return createPortal(
        <div className={styles.overlay} onClick={onClose}>
            <div className={styles.modal} onClick={e => e.stopPropagation()}>
                <div className={styles.header}>
                    <h3>Pick cover for "{title}"</h3>
                    <button className={styles.closeBtn} onClick={onClose}>✕</button>
                </div>
                <div className={styles.body}>
                    {loading ? (
                        <div className={styles.loading}>
                            <div className={styles.spinner} />
                            <span>Searching…</span>
                        </div>
                    ) : results.length === 0 ? (
                        <div className={styles.empty}>No results found</div>
                    ) : (
                        <div className={styles.grid}>
                            {results.map((item, idx) => (
                                <div
                                    key={`${item.title}-${idx}`}
                                    className={styles.option}
                                    onClick={() => handlePick(item)}
                                >
                                    {item.coverUrl ? (
                                        <img
                                            className={styles.optionImg}
                                            src={item.coverUrl}
                                            alt={item.title}
                                            loading="lazy"
                                            decoding="async"
                                        />
                                    ) : (
                                        <div className={styles.optionImg} style={{
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                                            color: 'white', fontSize: '32px'
                                        }}>?</div>
                                    )}
                                    <div className={styles.optionInfo}>
                                        <div className={styles.optionTitle}>{item.title}</div>
                                        {item.year && <div className={styles.optionYear}>{item.year}</div>}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>,
        document.body
    );
}
