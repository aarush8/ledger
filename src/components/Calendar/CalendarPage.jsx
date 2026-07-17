import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useNotes } from '../../context/NotesContext';
import { parseUpNextContent } from '../../services/mediaService';
import { getCachedByCategory } from '../../services/mediaCacheService';
import { buildCalendarEvents, prefetchMonth, groupEventsByDate, getCategoryColor } from '../../services/calendarService';
import DayDetail from './DayDetail';
import styles from './CalendarPage.module.css';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
];

const LEGEND_ITEMS = [
    { category: 'anime', label: 'Anime', color: '#9b59b6' },
    { category: 'shows', label: 'Shows', color: '#3498db' },
    { category: 'movies', label: 'Movies', color: '#e74c3c' },
    { category: 'games', label: 'Games', color: '#2ecc71' },
];

function getDaysInMonth(year, month) {
    return new Date(year, month + 1, 0).getDate();
}

function getFirstDayOfMonth(year, month) {
    return new Date(year, month, 1).getDay();
}

function toDateStr(year, month, day) {
    const m = String(month + 1).padStart(2, '0');
    const d = String(day).padStart(2, '0');
    return `${year}-${m}-${d}`;
}

function isToday(year, month, day) {
    const now = new Date();
    return now.getFullYear() === year && now.getMonth() === month && now.getDate() === day;
}

/**
 * Parse both upnext and watching notes into a flat list of media titles+categories
 */
function parseMediaFromNotes(notes) {
    const result = [];
    const noteTypes = ['upnext', 'watching'];

    for (const noteType of noteTypes) {
        const note = notes.find(n => n.noteType === noteType && !n.isArchived && !n.isTrashed);
        if (!note?.content) continue;

        const parsed = parseUpNextContent(note.content);
        for (const [category, titles] of Object.entries(parsed)) {
            for (const title of titles) {
                result.push({ category, title });
            }
        }
    }

    return result;
}

/**
 * Load cached metadata for all media items
 */
async function loadCachedItems(mediaList) {
    const byCategory = {};
    for (const { category, title } of mediaList) {
        if (!byCategory[category]) byCategory[category] = [];
        byCategory[category].push(title);
    }

    const allItems = [];

    await Promise.all(
        Object.entries(byCategory).map(async ([category, titles]) => {
            try {
                const cached = await getCachedByCategory(category);
                for (const title of titles) {
                    const item = cached[title];
                    if (item) {
                        allItems.push({ ...item, category, originalTitle: title });
                    } else {
                        allItems.push({ title, originalTitle: title, category });
                    }
                }
            } catch {
                // Skip on error
            }
        })
    );

    return allItems;
}

/**
 * Get adjacent month coordinates
 */
function getAdjacentMonth(y, m, delta) {
    let newMonth = m + delta;
    let newYear = y;
    if (newMonth < 0) { newMonth = 11; newYear--; }
    if (newMonth > 11) { newMonth = 0; newYear++; }
    return [newYear, newMonth];
}

export default function CalendarPage() {
    const { notes } = useNotes();
    const today = useMemo(() => new Date(), []);

    const [year, setYear] = useState(today.getFullYear());
    const [month, setMonth] = useState(today.getMonth());
    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedDate, setSelectedDate] = useState(null);

    // Cached media items ref — survives month switches without re-querying Firestore
    const cachedItemsRef = useRef(null);
    const mediaListKeyRef = useRef('');

    const mediaList = useMemo(() => parseMediaFromNotes(notes), [notes]);

    // Derive a stable key from the media list for change detection
    const mediaListKey = useMemo(
        () => mediaList.map(m => `${m.category}:${m.title}`).sort().join('|'),
        [mediaList]
    );

    // Load events whenever month/year changes or media list changes
    useEffect(() => {
        let cancelled = false;

        async function load() {
            // Only re-query Firestore if the media list actually changed
            const needsRefresh = mediaListKey !== mediaListKeyRef.current;
            if (needsRefresh || !cachedItemsRef.current) {
                setLoading(true);
                const items = await loadCachedItems(mediaList);
                if (cancelled) return;
                cachedItemsRef.current = items;
                mediaListKeyRef.current = mediaListKey;
            }

            const items = cachedItemsRef.current;
            // Build events (instant if in-memory cache hits in calendarService)
            const built = await buildCalendarEvents(items, year, month);
            if (cancelled) return;
            setEvents(built);
            setLoading(false);

            // Prefetch adjacent months in the background
            const [prevY, prevM] = getAdjacentMonth(year, month, -1);
            const [nextY, nextM] = getAdjacentMonth(year, month, 1);
            prefetchMonth(items, prevY, prevM);
            prefetchMonth(items, nextY, nextM);
        }

        load().catch(err => {
            console.error('[CalendarPage] Failed to build events:', err);
            if (!cancelled) { setEvents([]); setLoading(false); }
        });
        return () => { cancelled = true; };
    }, [year, month, mediaList, mediaListKey]);

    // Group events by date string
    const eventsByDate = useMemo(() => groupEventsByDate(events), [events]);

    const goToPrevMonth = useCallback(() => {
        setSelectedDate(null);
        setMonth(m => {
            if (m === 0) { setYear(y => y - 1); return 11; }
            return m - 1;
        });
    }, []);

    const goToNextMonth = useCallback(() => {
        setSelectedDate(null);
        setMonth(m => {
            if (m === 11) { setYear(y => y + 1); return 0; }
            return m + 1;
        });
    }, []);

    const goToToday = useCallback(() => {
        setSelectedDate(null);
        setYear(today.getFullYear());
        setMonth(today.getMonth());
    }, [today]);

    const handleDayClick = useCallback((dateStr, dayEvents) => {
        if (dayEvents.length === 0) return;
        setSelectedDate(prev => prev === dateStr ? null : dateStr);
    }, []);

    const closeDetail = useCallback(() => setSelectedDate(null), []);

    // Build calendar grid cells
    const daysInMonth = getDaysInMonth(year, month);
    const firstDay = getFirstDayOfMonth(year, month);

    const prevMonthYear = month === 0 ? year - 1 : year;
    const prevMonthMonth = month === 0 ? 11 : month - 1;
    const daysInPrevMonth = getDaysInMonth(prevMonthYear, prevMonthMonth);

    const cells = [];

    for (let i = firstDay - 1; i >= 0; i--) {
        const d = daysInPrevMonth - i;
        cells.push({ day: d, month: prevMonthMonth, year: prevMonthYear, isOtherMonth: true });
    }

    for (let d = 1; d <= daysInMonth; d++) {
        cells.push({ day: d, month, year, isOtherMonth: false });
    }

    const totalCells = Math.ceil(cells.length / 7) * 7;
    const nextMonthYear = month === 11 ? year + 1 : year;
    const nextMonthMonth = month === 11 ? 0 : month + 1;
    let nextDay = 1;
    while (cells.length < totalCells) {
        cells.push({ day: nextDay++, month: nextMonthMonth, year: nextMonthYear, isOtherMonth: true });
    }

    const hasAnyEvents = events.length > 0;

    return (
        <div className={styles.page}>
            {/* ── Header ── */}
            <div className={styles.header}>
                <div className={styles.monthNav}>
                    <button className={styles.navBtn} onClick={goToPrevMonth} aria-label="Previous month" id="cal-prev-month">
                        <ChevronLeft size={18} />
                    </button>
                    <h1 className={styles.monthTitle}>
                        {MONTH_NAMES[month]} {year}
                    </h1>
                    <button className={styles.navBtn} onClick={goToNextMonth} aria-label="Next month" id="cal-next-month">
                        <ChevronRight size={18} />
                    </button>
                </div>

                <div className={styles.headerRight}>
                    <button className={styles.todayBtn} onClick={goToToday} id="cal-today-btn">
                        Today
                    </button>
                    <div className={styles.legend}>
                        {LEGEND_ITEMS.map(item => (
                            <div key={item.category} className={styles.legendItem}>
                                <span className={styles.legendDot} style={{ backgroundColor: item.color }} />
                                {item.label}
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* ── Weekday labels ── */}
            <div className={styles.weekdays} role="row">
                {WEEKDAYS.map(wd => (
                    <div key={wd} className={styles.weekday} role="columnheader">{wd}</div>
                ))}
            </div>

            {/* ── Calendar grid ── */}
            {loading ? (
                <div className={styles.loadingState}>
                    <div className={styles.spinner} />
                    <div className={styles.loadingText}>Fetching release schedules…</div>
                </div>
            ) : (
                <>
                    {!hasAnyEvents && (
                        <div className={styles.emptyState}>
                            <div className={styles.emptyIcon}>📅</div>
                            <div className={styles.emptyTitle}>No releases this month</div>
                            <div className={styles.emptySubtitle}>
                                Add anime, shows, movies, or games to your Up Next or Watching list — their upcoming releases will appear here.
                            </div>
                        </div>
                    )}

                    {hasAnyEvents && (
                        <div className={styles.grid} role="grid">
                            {cells.map((cell, i) => {
                                const dateStr = toDateStr(cell.year, cell.month, cell.day);
                                const dayEvents = (!cell.isOtherMonth && eventsByDate[dateStr]) || [];
                                const isSelected = selectedDate === dateStr;
                                const todayCell = isToday(cell.year, cell.month, cell.day);

                                const MAX_VISIBLE = 3;
                                const visibleEvents = dayEvents.slice(0, MAX_VISIBLE);
                                const hiddenCount = dayEvents.length - MAX_VISIBLE;

                                return (
                                    <div
                                        key={`cell-${i}`}
                                        id={`cal-day-${dateStr}`}
                                        className={[
                                            styles.dayCell,
                                            cell.isOtherMonth ? styles.otherMonth : '',
                                            todayCell ? styles.today : '',
                                            dayEvents.length > 0 ? styles.hasEvents : '',
                                            isSelected ? styles.selected : '',
                                        ].filter(Boolean).join(' ')}
                                        onClick={() => !cell.isOtherMonth && handleDayClick(dateStr, dayEvents)}
                                        role="gridcell"
                                        aria-label={`${MONTH_NAMES[cell.month]} ${cell.day}, ${cell.year}${dayEvents.length > 0 ? `, ${dayEvents.length} releases` : ''}`}
                                    >
                                        <div className={styles.dayNumber}>{cell.day}</div>

                                        {dayEvents.length > 0 && (
                                            <div className={styles.eventsList}>
                                                {visibleEvents.map((ev, j) => {
                                                    const color = getCategoryColor(ev.category, ev.mediaType);
                                                    return (
                                                        <div
                                                            key={`ev-${j}`}
                                                            className={[
                                                                styles.eventChip,
                                                                ev.isPremiere ? styles.premiereChip : '',
                                                            ].filter(Boolean).join(' ')}
                                                            style={{ backgroundColor: `${color}22` }}
                                                            title={`${ev.title} — ${ev.subtitle}`}
                                                        >
                                                            <span
                                                                className={styles.eventChipDot}
                                                                style={{ backgroundColor: color }}
                                                            />
                                                            <span className={styles.eventChipTitle}>
                                                                {ev.title}
                                                            </span>
                                                        </div>
                                                    );
                                                })}

                                                {hiddenCount > 0 && (
                                                    <div className={styles.moreCount}>
                                                        +{hiddenCount} more
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </>
            )}

            {/* ── Day Detail Modal ── */}
            {selectedDate && eventsByDate[selectedDate] && (
                <DayDetail
                    dateStr={selectedDate}
                    events={eventsByDate[selectedDate]}
                    onClose={closeDetail}
                />
            )}
        </div>
    );
}
