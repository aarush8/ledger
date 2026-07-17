import React, { useCallback, useRef, useState } from 'react';
import { LogOut, MoreVertical, Book, Archive, Trash2, Trash, ListVideo, CheckCircle2, Download, Upload, Bell, BellRing, BellOff, List, Eye, ChevronsRight, ChevronsLeft, Clapperboard, CalendarDays, Heart } from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';

import { useAuth } from '../../context/AuthContext';
import { useNotes } from '../../context/NotesContext';
import SyncIndicator from './SyncIndicator';
import styles from './IconBar.module.css';

// Prefetch route chunks on hover so navigation feels instant
const prefetchUpNext = () => import('../../components/UpNext/UpNextGallery');
const prefetchWatching = () => import('../../components/UpNext/WatchingGallery');
const prefetchCompleted = () => import('../../components/UpNext/CompletedGallery');
const prefetchEdits = () => import('../../components/EditsFeed/EditsFeed');
const prefetchCalendar = () => import('../../components/Calendar/CalendarPage');
const prefetchCharacters = () => import('../../components/Characters/FavoriteCharacters');

export default function IconBar() {
    const { logout } = useAuth();
    const { notes, addNote, notificationStatus, enableNotifications } = useNotes();
    const navigate = useNavigate();
    const [enablingNotifs, setEnablingNotifs] = useState(false);
    const [moreOpen, setMoreOpen] = useState(false);
    const [desktopMoreOpen, setDesktopMoreOpen] = useState(false);
    const [sidebarExpanded, setSidebarExpanded] = useState(false);

    // Update CSS variable for sidebar width
    React.useEffect(() => {
        document.documentElement.style.setProperty('--sidebar-width', sidebarExpanded ? '200px' : '64px');
        return () => {
            document.documentElement.style.setProperty('--sidebar-width', '64px');
        };
    }, [sidebarExpanded]);

    const handleEnableNotifications = useCallback(async () => {
        if (enablingNotifs) return;
        setEnablingNotifs(true);
        try {
            await enableNotifications();
        } finally {
            setEnablingNotifs(false);
        }
    }, [enableNotifications, enablingNotifs]);
    const fileInputRef = useRef(null);

    const handleLogout = () => {
        logout();
        navigate('/login');
    };

    const handleBackup = useCallback(() => {
        if (!notes || notes.length === 0) return;

        const backup = {
            exportedAt: new Date().toISOString(),
            noteCount: notes.length,
            notes: notes.map(n => ({
                id: n.id,
                title: n.title,
                content: n.content,
                noteType: n.noteType || null,
                color: n.color,
                labels: n.labels,
                isPinned: n.isPinned,
                isArchived: n.isArchived,
                isTrashed: n.isTrashed,
                createdAt: n.createdAt,
                updatedAt: n.updatedAt,
            }))
        };

        const json = JSON.stringify(backup, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const date = new Date().toISOString().slice(0, 10);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ledger-backup-${date}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, [notes]);

    const handleRestore = useCallback((e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                const data = JSON.parse(event.target.result);

                if (!data.notes || !Array.isArray(data.notes)) {
                    alert('Invalid backup file: no notes array found.');
                    return;
                }

                const count = data.notes.length;
                const exportDate = data.exportedAt
                    ? new Date(data.exportedAt).toLocaleDateString()
                    : 'unknown date';

                if (!window.confirm(
                    `Restore ${count} note(s) from backup (${exportDate})?\n\nThis will ADD notes alongside your existing ones — nothing will be deleted.`
                )) {
                    return;
                }

                let imported = 0;
                for (const note of data.notes) {
                    try {
                        await addNote({
                            content: note.content || '',
                            labels: note.labels || [],
                            isPinned: note.isPinned || false,
                            isArchived: note.isArchived || false,
                            isTrashed: note.isTrashed || false,
                            noteType: note.noteType || null,
                            color: note.color || 'default',
                        });
                        imported++;
                    } catch (err) {
                        console.error('Failed to import note:', err);
                    }
                }

                alert(`Successfully imported ${imported} of ${count} note(s).`);
            } catch (err) {
                alert('Failed to read backup file. Make sure it\'s a valid JSON export.');
                console.error('Restore error:', err);
            }
        };

        reader.readAsText(file);
        e.target.value = '';
    }, [addNote]);

    const notifIcon = notificationStatus === 'granted'
        ? <BellRing />
        : notificationStatus === 'denied'
            ? <BellOff />
            : <Bell />;

    const notifLabel = notificationStatus === 'granted'
        ? 'Notifications on'
        : notificationStatus === 'denied'
            ? 'Notifications blocked'
            : 'Enable notifications';

    return (
        <nav className={`${styles.iconBar} ${sidebarExpanded ? styles.expanded : ''}`}>
            {/* Hidden file input for restore */}
            <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                style={{ display: 'none' }}
                onChange={handleRestore}
            />

            <div className={styles.top}>
                <button
                    className={styles.iconBtn}
                    onClick={() => setSidebarExpanded(!sidebarExpanded)}
                    title={sidebarExpanded ? "Collapse Sidebar" : "Expand Sidebar"}
                >
                    {sidebarExpanded ? <ChevronsLeft /> : <ChevronsRight />}
                </button>
            </div>

            <div className={styles.nav}>
                <NavLink
                    to="/"
                    className={({ isActive }) => `${styles.iconBtn} ${isActive ? styles.active : ''}`}
                    title="Notes"
                >
                    <Book />
                    {sidebarExpanded && <span className={styles.navLabel}>Notes</span>}
                </NavLink>

                <NavLink
                    to="/upnext"
                    className={({ isActive }) => `${styles.iconBtn} ${isActive ? styles.active : ''}`}
                    title="Up Next"
                    onMouseEnter={prefetchUpNext}
                    onTouchStart={prefetchUpNext}
                >
                    <ListVideo />
                    {sidebarExpanded && <span className={styles.navLabel}>Up Next</span>}
                </NavLink>

                {/* Edits: hidden on mobile (moved to mobile more menu) */}
                <NavLink
                    to="/edits"
                    className={({ isActive }) => `${styles.iconBtn} ${styles.hideOnMobile} ${isActive ? styles.active : ''}`}
                    title="Edits Feed"
                    onMouseEnter={prefetchEdits}
                    onTouchStart={prefetchEdits}
                >
                    <Clapperboard />
                    {sidebarExpanded && <span className={styles.navLabel}>Edits</span>}
                </NavLink>

                <NavLink
                    to="/watching"
                    className={({ isActive }) => `${styles.iconBtn} ${isActive ? styles.active : ''}`}
                    title="Watching"
                    onMouseEnter={prefetchWatching}
                    onTouchStart={prefetchWatching}
                >
                    <Eye />
                    {sidebarExpanded && <span className={styles.navLabel}>Watching</span>}
                </NavLink>

                <NavLink
                    to="/calendar"
                    className={({ isActive }) => `${styles.iconBtn} ${isActive ? styles.active : ''}`}
                    title="Release Calendar"
                    onMouseEnter={prefetchCalendar}
                    onTouchStart={prefetchCalendar}
                >
                    <CalendarDays />
                    {sidebarExpanded && <span className={styles.navLabel}>Calendar</span>}
                </NavLink>
            </div>

            {/* Desktop: sync indicator sits just above the more menu */}
            <SyncIndicator
                compact={!sidebarExpanded}
                className={`${styles.iconBtn} ${styles.syncFix} ${styles.desktopSync}`}
            />

            {/* Desktop: overflow menu for utilities */}
            <div className={styles.desktopMoreMenuWrapper}>
                <button
                    className={styles.iconBtn}
                    onClick={() => setDesktopMoreOpen(!desktopMoreOpen)}
                    title="More options"
                >
                    <MoreVertical />
                    {sidebarExpanded && <span className={styles.navLabel}>More</span>}
                </button>
                {desktopMoreOpen && (
                    <>
                        <div className={styles.moreMenuBackdrop} onClick={() => setDesktopMoreOpen(false)} />
                        <div className={`${styles.moreMenu} ${styles.desktopMoreMenu}`}>
                            {/* Navigation items moved here */}
                            <button
                                className={styles.moreMenuItem}
                                onClick={() => {
                                    navigate('/edits');
                                    setDesktopMoreOpen(false);
                                }}
                                onMouseEnter={prefetchEdits}
                            >
                                <span className={styles.menuIcon}><Clapperboard /></span>
                                Edits
                            </button>
                            <button
                                className={styles.moreMenuItem}
                                onClick={() => {
                                    navigate('/characters');
                                    setDesktopMoreOpen(false);
                                }}
                                onMouseEnter={prefetchCharacters}
                            >
                                <span className={styles.menuIcon}><Heart /></span>
                                Favorite Characters
                            </button>
                            <button
                                className={styles.moreMenuItem}
                                onClick={() => {
                                    navigate('/completed');
                                    setDesktopMoreOpen(false);
                                }}
                                onMouseEnter={prefetchCompleted}
                            >
                                <span className={styles.menuIcon}><CheckCircle2 /></span>
                                Completed
                            </button>
                            <button
                                className={styles.moreMenuItem}
                                onClick={() => {
                                    navigate('/archive');
                                    setDesktopMoreOpen(false);
                                }}
                            >
                                <span className={styles.menuIcon}><Archive /></span>
                                Archive
                            </button>
                            <button
                                className={styles.moreMenuItem}
                                onClick={() => {
                                    navigate('/trash');
                                    setDesktopMoreOpen(false);
                                }}
                            >
                                <span className={styles.menuIcon}><Trash2 /></span>
                                Trash
                            </button>
                            <div className={styles.menuDivider} />
                            {notificationStatus !== 'unsupported' && (
                                <button
                                    className={styles.moreMenuItem}
                                    onClick={() => {
                                        if (notificationStatus !== 'granted' && notificationStatus !== 'denied') {
                                            handleEnableNotifications();
                                        }
                                        setDesktopMoreOpen(false);
                                    }}
                                    disabled={enablingNotifs || notificationStatus === 'denied'}
                                    style={notificationStatus === 'denied' ? { opacity: 0.4 } : undefined}
                                >
                                    <span className={`${styles.menuIcon} ${notificationStatus === 'granted' ? styles.notifGranted : ''}`}>
                                        {notifIcon}
                                    </span>
                                    {notifLabel}
                                </button>
                            )}
                            <button
                                className={styles.moreMenuItem}
                                onClick={() => {
                                    fileInputRef.current?.click();
                                    setDesktopMoreOpen(false);
                                }}
                            >
                                <span className={styles.menuIcon}><Upload /></span>
                                Restore backup
                            </button>
                            <button
                                className={styles.moreMenuItem}
                                onClick={() => {
                                    handleBackup();
                                    setDesktopMoreOpen(false);
                                }}
                            >
                                <span className={styles.menuIcon}><Download /></span>
                                Download backup
                            </button>
                            <button
                                className={styles.moreMenuItem}
                                onClick={() => {
                                    handleLogout();
                                    setDesktopMoreOpen(false);
                                }}
                            >
                                <span className={styles.menuIcon}><LogOut /></span>
                                Logout
                            </button>
                        </div>
                    </>
                )}
            </div>

            {/* Mobile: sync indicator + overflow menu row */}
            <div className={styles.mobileBottomRow}>
                <SyncIndicator
                    compact={true}
                    className={`${styles.iconBtn} ${styles.mobileSync}`}
                />
                <div className={styles.moreMenuWrapper}>
                    <button
                        className={styles.iconBtn}
                        onClick={() => setMoreOpen(!moreOpen)}
                        title="More options"
                    >
                        <MoreVertical />
                    </button>

                    {moreOpen && (
                        <>
                            <div className={styles.moreMenuBackdrop} onClick={() => setMoreOpen(false)} />
                            <div className={styles.moreMenu}>
                                {notificationStatus !== 'unsupported' && (
                                    <button
                                        className={styles.moreMenuItem}
                                        onClick={() => {
                                            if (notificationStatus !== 'granted' && notificationStatus !== 'denied') {
                                                handleEnableNotifications();
                                            }
                                            setMoreOpen(false);
                                        }}
                                        disabled={enablingNotifs || notificationStatus === 'denied'}
                                        style={notificationStatus === 'denied' ? { opacity: 0.4 } : undefined}
                                    >
                                        <span className={`${styles.menuIcon} ${notificationStatus === 'granted' ? styles.notifGranted : ''}`}>
                                            {notifIcon}
                                        </span>
                                        {notifLabel}
                                    </button>
                                )}
                                <button
                                    className={styles.moreMenuItem}
                                    onClick={() => {
                                        navigate('/edits');
                                        setMoreOpen(false);
                                    }}
                                >
                                    <span className={styles.menuIcon}><Clapperboard /></span>
                                    Edits
                                </button>
                                <button
                                    className={styles.moreMenuItem}
                                    onClick={() => {
                                        navigate('/characters');
                                        setMoreOpen(false);
                                    }}
                                    onMouseEnter={prefetchCharacters}
                                >
                                    <span className={styles.menuIcon}><Heart /></span>
                                    Favorite Characters
                                </button>
                                <button
                                    className={styles.moreMenuItem}
                                    onClick={() => {
                                        navigate('/calendar');
                                        setMoreOpen(false);
                                    }}
                                >
                                    <span className={styles.menuIcon}><CalendarDays /></span>
                                    Calendar
                                </button>
                                <button
                                    className={styles.moreMenuItem}
                                    onClick={() => {
                                        navigate('/watching');
                                        setMoreOpen(false);
                                    }}
                                >
                                    <span className={styles.menuIcon}><Eye /></span>
                                    Watching
                                </button>
                                <button
                                    className={styles.moreMenuItem}
                                    onClick={() => {
                                        navigate('/completed');
                                        setMoreOpen(false);
                                    }}
                                >
                                    <span className={styles.menuIcon}><CheckCircle2 /></span>
                                    Completed
                                </button>
                                <button
                                    className={styles.moreMenuItem}
                                    onClick={() => {
                                        navigate('/archive');
                                        setMoreOpen(false);
                                    }}
                                >
                                    <span className={styles.menuIcon}><Archive /></span>
                                    Archive
                                </button>
                                <button
                                    className={styles.moreMenuItem}
                                    onClick={() => {
                                        navigate('/trash');
                                        setMoreOpen(false);
                                    }}
                                >
                                    <span className={styles.menuIcon}><Trash2 /></span>
                                    Trash
                                </button>
                                <button
                                    className={styles.moreMenuItem}
                                    onClick={() => {
                                        fileInputRef.current?.click();
                                        setMoreOpen(false);
                                    }}
                                >
                                    <span className={styles.menuIcon}><Upload /></span>
                                    Restore backup
                                </button>
                                <button
                                    className={styles.moreMenuItem}
                                    onClick={() => {
                                        handleBackup();
                                        setMoreOpen(false);
                                    }}
                                >
                                    <span className={styles.menuIcon}><Download /></span>
                                    Download backup
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </nav>
    );
}
