import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNotes } from '../../context/NotesContext';
import { parseUpNextContent, fetchEditsForBacklog } from '../../services/mediaService';
import { Shuffle, Volume2, VolumeX } from 'lucide-react';
import styles from './EditsFeed.module.css';

// Relevant categories for edits (skip games, books, videos)
const EDIT_CATEGORIES = ['anime', 'movies', 'shows'];

export default function EditsFeed() {
    const { notes } = useNotes();
    const [edits, setEdits] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadingTitle, setLoadingTitle] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    const [globalMuted, setGlobalMuted] = useState(true);
    const scrollerRef = useRef(null);
    const slideRefs = useRef([]);
    const iframeRefs = useRef({});

    // Find the Up Next note
    const upNextNote = notes.find(n => n.noteType === 'upnext' && !n.isArchived && !n.isTrashed);

    // Parse backlog titles
    const backlogItems = useMemo(() => {
        if (!upNextNote?.content) return [];

        const parsed = parseUpNextContent(upNextNote.content);
        const items = [];

        for (const category of EDIT_CATEGORIES) {
            const titles = parsed[category] || [];
            for (const title of titles) {
                items.push({ title, category });
            }
        }

        return items;
    }, [upNextNote?.content]);

    // Fetch edits from YouTube
    const loadEdits = useCallback(async () => {
        if (backlogItems.length === 0) {
            setLoading(false);
            return;
        }

        setLoading(true);

        const titles = backlogItems.map(i => i.title);
        setLoadingTitle(titles[Math.floor(Math.random() * titles.length)]);

        try {
            const results = await fetchEditsForBacklog(backlogItems);
            setEdits(results);
            setActiveIndex(0);
        } catch (error) {
            console.error('[EditsFeed] Failed to fetch edits:', error);
            setEdits([]);
        } finally {
            setLoading(false);
        }
    }, [backlogItems]);

    // Load on mount and when backlog changes
    useEffect(() => {
        loadEdits();
    }, [loadEdits]);

    // Intersection Observer for tracking active slide & autoplay
    useEffect(() => {
        if (edits.length === 0) return;

        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) {
                        const index = Number(entry.target.dataset.index);
                        if (!isNaN(index)) {
                            setActiveIndex(index);
                        }
                    }
                }
            },
            {
                root: scrollerRef.current,
                threshold: 0.6,
            }
        );

        slideRefs.current.forEach(el => {
            if (el) observer.observe(el);
        });

        return () => observer.disconnect();
    }, [edits]);

    // Handle global mute state persistence across iframes
    useEffect(() => {
        const isMobile = window.innerWidth <= 768;

        // Mobile browsers block programmatic unmuting without direct user interaction.
        // If we scroll on mobile, the new video is forced muted by the browser.
        // We must reset our React state to match reality, so the button works on first tap.
        if (isMobile) {
            setGlobalMuted(true);
            return;
        }

        // On desktop, we can programmatically maintain the unmute state across videos
        if (!globalMuted) {
            const iframe = iframeRefs.current[activeIndex];
            if (iframe && iframe.contentWindow) {
                // Short delay to allow YouTube player to initialize before sending command
                setTimeout(() => {
                    iframe.contentWindow.postMessage(
                        JSON.stringify({ event: 'command', func: 'unMute', args: [] }),
                        '*'
                    );
                    iframe.contentWindow.postMessage(
                        JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }),
                        '*'
                    );
                }, 400);
            }
        }
    }, [activeIndex]); // intentional omission of globalMuted to prevent loops

    // Toggle mute
    const toggleMute = useCallback(() => {
        setGlobalMuted(prev => {
            const newMuted = !prev;
            const iframe = iframeRefs.current[activeIndex];
            if (iframe && iframe.contentWindow) {
                iframe.contentWindow.postMessage(
                    JSON.stringify({ event: 'command', func: newMuted ? 'mute' : 'unMute', args: [] }),
                    '*'
                );
                if (!newMuted) {
                    iframe.contentWindow.postMessage(
                        JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }),
                        '*'
                    );
                }
            }
            return newMuted;
        });
    }, [activeIndex]);

    // Shuffle handler — clears cache and fetches fresh results
    const handleShuffle = useCallback(() => {
        try { localStorage.removeItem('memos_edits_cache'); } catch (e) { /* ignore */ }
        if (scrollerRef.current) {
            scrollerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
        }
        loadEdits();
    }, [loadEdits]);

    // Loading state
    if (loading) {
        return (
            <div className={styles.loadingState}>
                <div className={styles.loadingSpinner} />
                <div className={styles.loadingText}>Finding edits…</div>
                {loadingTitle && (
                    <div className={styles.loadingSubtext}>
                        Searching for "{loadingTitle}" and more
                    </div>
                )}
            </div>
        );
    }

    // Empty state
    if (!upNextNote || backlogItems.length === 0) {
        return (
            <div className={styles.emptyState}>
                <div className={styles.emptyIcon}>🎬</div>
                <h2>No Media in Backlog</h2>
                <p>
                    Add anime, movies, or shows to your Up Next note to discover edits here.
                </p>
            </div>
        );
    }

    if (edits.length === 0) {
        return (
            <div className={styles.emptyState}>
                <div className={styles.emptyIcon}>📭</div>
                <h2>No Edits Found</h2>
                <p>
                    Couldn't find any YouTube edits for your backlog. Try adding more titles or check back later.
                </p>
            </div>
        );
    }

    return (
        <div className={styles.feedContainer}>
            {/* Top controls */}
            <div className={styles.controlsBar}>
                <button
                    className={styles.controlBtn}
                    onClick={toggleMute}
                    aria-label={globalMuted ? 'Unmute' : 'Mute'}
                >
                    {globalMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                </button>
                <button
                    className={styles.controlBtn}
                    onClick={handleShuffle}
                    aria-label="Shuffle feed"
                >
                    <Shuffle size={16} />
                </button>
            </div>

            {/* Vertical scroll-snap feed */}
            <div className={styles.feedScroller} ref={scrollerRef}>
                {edits.map((edit, index) => {
                    const isNearActive = Math.abs(index - activeIndex) <= 1;
                    const isActive = index === activeIndex;

                    return (
                        <div
                            key={`${edit.videoId}-${index}`}
                            className={styles.slide}
                            data-index={index}
                            ref={el => (slideRefs.current[index] = el)}
                        >
                            {/* Video iframe — muted by default for mobile, unmuted via API */}
                            <div className={styles.videoWrapper}>
                                {isNearActive ? (
                                    <iframe
                                        ref={el => (iframeRefs.current[index] = el)}
                                        src={`https://www.youtube.com/embed/${edit.videoId}?autoplay=${isActive ? 1 : 0}&mute=1&loop=1&playlist=${edit.videoId}&playsinline=1&rel=0&modestbranding=1&controls=0&enablejsapi=1`}
                                        allow="autoplay; encrypted-media; picture-in-picture"
                                        allowFullScreen
                                        loading={isActive ? 'eager' : 'lazy'}
                                        referrerPolicy="strict-origin-when-cross-origin"
                                        title={edit.title}
                                    />
                                ) : (
                                    <div
                                        className={styles.thumbnail}
                                        style={{
                                            backgroundImage: edit.thumbnail
                                                ? `url(${edit.thumbnail})`
                                                : 'none',
                                        }}
                                    />
                                )}
                            </div>

                            {/* Bottom info — tap to open in YouTube */}
                            <div
                                className={styles.infoOverlay}
                                onClick={() => window.open(`https://www.youtube.com/watch?v=${edit.videoId}`, '_blank', 'noopener')}
                            >
                                <div className={styles.showTitle}>{edit.showTitle}</div>
                                <div className={styles.videoTitle}>{edit.title}</div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
