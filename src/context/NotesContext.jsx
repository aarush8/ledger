import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from './AuthContext';
import { firebaseService } from '../services/firebaseService';
import { isTaskForToday } from '../utils/dateUtils';

const NotesContext = createContext();

// Lazy-load notification helpers to keep firebase/messaging out of the critical bundle
let _notifModule = null;
const getNotifModule = () => {
    if (!_notifModule) {
        _notifModule = import('../services/notificationService');
    }
    return _notifModule;
};

// default notes for brand-new accounts
const STARTER_NOTES = [
    {
        title: 'Task List',
        noteType: 'task',
        isPinned: true,
        color: 'default',
        content: `## All
- [ ] (A) Try the Quick Add button (tap the + in the corner)
- [ ] (B) Explore the sidebar — Notes, Up Next, Completed
- [ ] Check out the Up Next page for media tracking
- [ ] (C) Create your first note`,
    },
    {
        title: 'Shopping List',
        noteType: 'shopping',
        isPinned: false,
        color: 'default',
        content: `## Groceries
- [ ] Milk
- [ ] Eggs
- [ ] Bread

## Household
- [ ] Paper towels
- [ ] Dish soap`,
    },
    {
        title: 'Up Next',
        noteType: 'upnext',
        isPinned: false,
        color: 'default',
        content: `Anime
- Frieren: Beyond Journey's End
- Dandadan

Movies
- Dune: Part Two
- The Boy and the Heron

Shows
- Severance
- The Bear

Games
- Elden Ring
- Baldur's Gate 3

Books
- Project Hail Mary`,
    },
    {
        title: 'Completed',
        noteType: 'completed',
        isPinned: false,
        color: 'default',
        content: '',
    },
    {
        title: 'Watching',
        noteType: 'watching',
        isPinned: false,
        color: 'default',
        content: '',
    },
    {
        title: 'Favorite Characters',
        noteType: 'characters',
        isPinned: false,
        color: 'default',
        content: '- Gojo Satoru\n- Levi Ackerman\n- Makima\n- Walter White\n- Geralt of Rivia',
    },
];


export function NotesProvider({ children }) {
    const { isAuthenticated, user, userProfile, refreshUserProfile } = useAuth();
    const [notes, setNotes] = useState([]);
    const [mediaRatings, setMediaRatings] = useState({});
    const [mediaProgress, setMediaProgress] = useState({});
    const [mediaOrder, setMediaOrderState] = useState({});
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [notificationStatus, setNotificationStatus] = useState(() => {
        // Quick synchronous check — no heavy imports needed
        if (!('Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window)) {
            return 'unsupported';
        }
        return Notification.permission;
    });

    // Ref to prevent infinite sync loops
    const lastSyncedUpNextRef = useRef(null);
    // Ref to prevent duplicate seeding
    const seedingRef = useRef(false);

    // Auto-register for push notifications after authentication (lazy-loaded)
    useEffect(() => {
        if (!isAuthenticated) return;
        if (!('Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window)) return;

        if (Notification.permission === 'granted') {
            getNotifModule().then(({ requestNotificationPermission }) => {
                requestNotificationPermission({ silent: true }).then((token) => {
                    if (token) {
                        setNotificationStatus('granted');
                        console.log('[NotesContext] Push notifications re-registered');
                    }
                });
            });
        } else if (Notification.permission === 'default') {
            const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
            const isStandalone = window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;

            if (isIOS && isStandalone) {
                console.log('[NotesContext] iOS PWA detected. Auto-prompting for notifications...');
                getNotifModule().then(({ requestNotificationPermission, getNotificationPermission }) => {
                    requestNotificationPermission({ silent: true }).then((token) => {
                        if (token) {
                            setNotificationStatus('granted');
                        } else {
                            setNotificationStatus(getNotificationPermission());
                        }
                    });
                });
            }
        }
    }, [isAuthenticated]);

    // Subscribe to real-time updates when authenticated
    useEffect(() => {
        if (!isAuthenticated) {
            setNotes([]);
            setMediaRatings({});
            setMediaProgress({});
            return;
        }

        setLoading(true);
        let unsubscribeFn = null;
        let unsubscribeRatingsFn = null;
        let unsubscribeProgressFn = null;
        let unsubscribeOrderFn = null;

        const initializeSync = async () => {
            // Claim any unassigned legacy notes (fire-and-forget — don't block subscription)
            firebaseService.claimLegacyNotes();

            // Real-time subscription
            unsubscribeFn = firebaseService.subscribeToNotes(
                (fetchedNotes) => {
                    setNotes(fetchedNotes);
                    setLoading(false);
                },
                (error) => {
                    console.error('Notes subscription error:', error);
                    setLoading(false);
                }
            );

            // Real-time media ratings subscription
            unsubscribeRatingsFn = firebaseService.subscribeToMediaRatings(
                (ratings) => setMediaRatings(ratings),
                (error) => console.error('Media ratings subscription error:', error)
            );

            // Real-time media progress subscription
            unsubscribeProgressFn = firebaseService.subscribeToMediaProgress(
                (progress) => setMediaProgress(progress),
                (error) => console.error('Media progress subscription error:', error)
            );

            // Real-time media order subscription
            unsubscribeOrderFn = firebaseService.subscribeToMediaOrder(
                (order) => setMediaOrderState(order),
                (error) => console.error('Media order subscription error:', error)
            );
        };

        initializeSync();

        return () => {
            if (unsubscribeFn) unsubscribeFn();
            if (unsubscribeRatingsFn) unsubscribeRatingsFn();
            if (unsubscribeProgressFn) unsubscribeProgressFn();
            if (unsubscribeOrderFn) unsubscribeOrderFn();
        };
    }, [isAuthenticated]);

    const addNote = useCallback(async (note) => {
        if (!isAuthenticated) return;

        setSaving(true);
        try {
            await firebaseService.addNote({
                title: note.title || '',
                content: note.content || '',
                labels: note.labels || [],
                isPinned: note.isPinned || false,
                isArchived: note.isArchived || false,
                isTrashed: note.isTrashed || false,
                isDeleted: note.isDeleted || false,
                noteType: note.noteType || null,
                color: note.color || 'default'
            });
            // No need to update local state - onSnapshot will handle it
        } catch (e) {
            console.error('Failed to add note', e);
        } finally {
            setSaving(false);
        }
    }, [isAuthenticated]);

    // seed starter notes for brand-new accounts
    useEffect(() => {
        if (!isAuthenticated || loading) return;
        if (notes.length > 0) return; // already has notes
        if (seedingRef.current) return; // already seeding in this session

        // Check account-level flag so we don't re-seed if user deletes all notes
        if (!userProfile || userProfile.notesSeeded) return;

        seedingRef.current = true;
        console.log('[NotesContext] New account detected — seeding starter notes');

        (async () => {
            try {
                for (const note of STARTER_NOTES) {
                    await firebaseService.addNote({
                        title: note.title,
                        content: note.content,
                        labels: [],
                        isPinned: note.isPinned,
                        isArchived: false,
                        isTrashed: false,
                        isDeleted: false,
                        noteType: note.noteType,
                        color: note.color,
                    });
                }
                // Mark seeded at the account level so it never re-triggers
                if (user) {
                    await firebaseService.updateUserProfile(user.uid, { notesSeeded: true });
                    await refreshUserProfile();
                }
                console.log('[NotesContext] Starter notes created');
            } catch (e) {
                console.error('[NotesContext] Failed to seed starter notes:', e);
                seedingRef.current = false; // allow retry on next render
            }
        })();
    }, [isAuthenticated, loading, notes.length, userProfile]);

    const updateNote = useCallback(async (id, updates) => {
        if (!isAuthenticated) return;



        setSaving(true);
        try {
            await firebaseService.updateNote(id, updates);
            // No need to update local state - onSnapshot will handle it
        } catch (e) {
            console.error('Failed to update note', e);
        } finally {
            setSaving(false);
        }
    }, [isAuthenticated]);

    const deleteNote = useCallback(async (id) => {
        if (!isAuthenticated) return;

        setSaving(true);
        try {
            await firebaseService.deleteNote(id);
            // No need to update local state - onSnapshot will handle it
        } catch (e) {
            console.error('Failed to delete note', e);
        } finally {
            setSaving(false);
        }
    }, [isAuthenticated]);

    const archiveNote = (id) => updateNote(id, { isArchived: true, isPinned: false, isTrashed: false });
    const unarchiveNote = (id) => updateNote(id, { isArchived: false });
    const trashNote = (id) => updateNote(id, { isTrashed: true, isPinned: false, isArchived: false });
    const restoreNote = (id) => updateNote(id, { isTrashed: false });
    const deleteForever = (id) => deleteNote(id);
    const pinNote = (id) => updateNote(id, { isPinned: true, isArchived: false, isTrashed: false });
    const unpinNote = (id) => updateNote(id, { isPinned: false });

    // Archive all checked (completed) items from a note into a companion archive note.
    // The archive note is titled "{note.title} - Archived" and lives in the Archive view.
    // Each call prepends a dated section to the top of the archive note:
    //   # M/D/YY
    //   ## Category (if the item was under a header)
    //   item text
    const archiveCheckedItems = useCallback(async (noteId) => {
        if (!isAuthenticated) return;

        const note = notes.find(n => n.id === noteId);
        if (!note) return;

        const lines = (note.content || '').split('\n');
        const checkboxRegex = /^(\s*)-\s*\[([xX])\]\s*(.+)$/;
        // Detect markdown H2 headers (## Foo) or plain-text category headers (non-bullet lines)
        const mdHeaderRegex = /^##\s+(.+)$/;

        // Walk through lines, tracking the current category header
        // Build: { category: string|null, items: string[] }[]
        const groups = [];
        let currentCategory = null;

        for (const line of lines) {
            const mdMatch = line.match(mdHeaderRegex);
            if (mdMatch) {
                currentCategory = mdMatch[1].trim();
                continue;
            }

            // Plain-text header: non-empty, not a bullet/checkbox, not a markdown heading
            const trimmed = line.trim();
            const isPlainHeader = trimmed &&
                !trimmed.startsWith('-') &&
                !trimmed.startsWith('*') &&
                !trimmed.startsWith('•') &&
                !trimmed.startsWith('#');
            if (isPlainHeader) {
                currentCategory = trimmed;
                continue;
            }

            const cbMatch = line.match(checkboxRegex);
            if (cbMatch) {
                const itemText = cbMatch[3].trim();
                const lastGroup = groups.length > 0 ? groups[groups.length - 1] : null;
                if (lastGroup && lastGroup.category === currentCategory) {
                    lastGroup.items.push(itemText);
                } else {
                    groups.push({ category: currentCategory, items: [itemText] });
                }
            }
        }

        // Nothing checked — nothing to do
        if (groups.every(g => g.items.length === 0)) return;

        // Build the dated section to prepend to the archive note
        const now = new Date();
        const dateStr = `${now.getMonth() + 1}/${now.getDate()}/${String(now.getFullYear()).slice(-2)}`;
        const sectionLines = [`# ${dateStr}`];
        for (const group of groups) {
            if (group.items.length === 0) continue;
            if (group.category) {
                sectionLines.push(`## ${group.category}`);
            }
            for (const item of group.items) {
                sectionLines.push(`- ${item}`);
            }
            sectionLines.push('');
        }
        const newSection = sectionLines.join('\n').trimEnd();

        // Remove checked items from the source note
        const remainingLines = [];
        for (const line of lines) {
            if (line.match(checkboxRegex)) continue; // drop checked items
            remainingLines.push(line);
        }
        // Clean up orphaned category headers (header immediately followed by another header or end)
        const cleanedLines = [];
        for (let i = 0; i < remainingLines.length; i++) {
            const trimmed = remainingLines[i].trim();
            const isMdHeader = /^#{1,6}\s/.test(trimmed);
            const isPlainHdr = trimmed &&
                !trimmed.startsWith('-') &&
                !trimmed.startsWith('*') &&
                !trimmed.startsWith('•') &&
                !trimmed.startsWith('#');
            const isHeader = isMdHeader || isPlainHdr;
            if (isHeader) {
                // Check if there's any bullet/checkbox item before the next header or end
                let hasItems = false;
                for (let j = i + 1; j < remainingLines.length; j++) {
                    const next = remainingLines[j].trim();
                    if (!next) continue;
                    if (next.startsWith('-') || next.startsWith('*') || next.startsWith('•')) {
                        hasItems = true;
                    }
                    break;
                }
                if (!hasItems) continue; // orphaned header — skip it
            }
            cleanedLines.push(remainingLines[i]);
        }

        await updateNote(noteId, { content: cleanedLines.join('\n') });

        // Find or create the archive companion note — query Firestore live
        // to avoid stale closure state from a previous archive on this session.
        const archiveTitle = note.title ? `${note.title} - Archived` : 'Archived';
        const existingArchive = await firebaseService.findArchivedNoteByTitle(archiveTitle);

        if (!existingArchive) {
            // Create a fresh archive note
            await addNote({
                title: archiveTitle,
                content: newSection,
                isArchived: true,
                isPinned: false,
                isTrashed: false,
                color: note.color || 'default',
                noteType: null,
            });
        } else {
            // Prepend new section to top of existing archive note
            const existingContent = (existingArchive.content || '').trimStart();
            const combined = existingContent
                ? `${newSection}\n\n${existingContent}`
                : newSection;
            await updateNote(existingArchive.id, { content: combined });
        }
    }, [isAuthenticated, notes, updateNote, addNote]);

    // Move an item from Up Next note to Completed note (text manipulation)
    const moveToCompleted = useCallback(async (category, itemTitle) => {
        if (!isAuthenticated) return;

        const upNextNote = notes.find(n => n.noteType === 'upnext' && !n.isArchived && !n.isTrashed);
        if (!upNextNote) return;

        // Remove the item line from Up Next content
        const lines = upNextNote.content.split('\n');
        const newLines = [];
        let removed = false;
        for (const line of lines) {
            const trimmed = line.trim();
            if (!removed && trimmed.match(/^[-*•]\s+/)) {
                const itemText = trimmed
                    .replace(/^[-*•]\s+/, '')
                    .replace(/^\[[ xX]\]\s*/, '')
                    .replace(/\s*\([^)]*\)\s*/g, ' ')
                    .trim();
                if (itemText.toLowerCase() === itemTitle.toLowerCase()) {
                    removed = true;
                    continue; // skip this line
                }
            }
            newLines.push(line);
        }

        if (!removed) return; // item not found

        // Clean up empty category headers (header followed by another header or end)
        const cleanedLines = [];
        for (let i = 0; i < newLines.length; i++) {
            const trimmed = newLines[i].trim();
            const isHeader = trimmed && !trimmed.startsWith('-') && !trimmed.startsWith('*') && !trimmed.startsWith('•');
            if (isHeader) {
                // Check if next non-empty line is another header or end of content
                let hasItems = false;
                for (let j = i + 1; j < newLines.length; j++) {
                    const nextTrimmed = newLines[j].trim();
                    if (!nextTrimmed) continue; // skip blank lines
                    if (nextTrimmed.startsWith('-') || nextTrimmed.startsWith('*') || nextTrimmed.startsWith('•')) {
                        hasItems = true;
                    }
                    break;
                }
                if (!hasItems && trimmed) {
                    continue; // skip empty category header
                }
            }
            cleanedLines.push(newLines[i]);
        }

        await updateNote(upNextNote.id, { content: cleanedLines.join('\n') });

        // Now add the item to the Completed note
        let completedNote = notes.find(n => n.noteType === 'completed' && !n.isArchived && !n.isTrashed);

        // Determine the display category name
        const categoryNames = {
            anime: 'Anime', games: 'Games', movies: 'Movies',
            shows: 'Shows', books: 'Books', videos: 'Videos'
        };
        const displayCategory = categoryNames[category] || category;

        if (!completedNote) {
            // Create new completed note
            await addNote({
                content: `## ${displayCategory}\n- ${itemTitle}`,
                noteType: 'completed',
                isPinned: false,
                isArchived: false,
                isTrashed: false,
                color: 'default'
            });
        } else {
            // Append to existing completed note
            const completedLines = completedNote.content.split('\n');
            let categoryHeaderIndex = -1;

            // Find existing category header
            for (let i = 0; i < completedLines.length; i++) {
                const trimmed = completedLines[i].trim().toLowerCase();
                if (trimmed && !trimmed.startsWith('-') && !trimmed.startsWith('*') && !trimmed.startsWith('•')) {
                    if (trimmed.includes(category) || trimmed.includes(displayCategory.toLowerCase())) {
                        categoryHeaderIndex = i;
                    }
                }
            }

            if (categoryHeaderIndex >= 0) {
                // Find last item under this category
                let insertIndex = categoryHeaderIndex + 1;
                for (let i = categoryHeaderIndex + 1; i < completedLines.length; i++) {
                    const trimmed = completedLines[i].trim();
                    if (trimmed.startsWith('-') || trimmed.startsWith('*') || trimmed.startsWith('•') || !trimmed) {
                        insertIndex = i + 1;
                    } else {
                        break; // hit next category header
                    }
                }
                completedLines.splice(insertIndex, 0, `- ${itemTitle}`);
            } else {
                // Add new category section at end — use ## to match existing note format
                const useMd = completedLines.some(l => /^#{1,6}\s+/.test(l.trim()));
                completedLines.push('', `${useMd ? '## ' : ''}${displayCategory}`, `- ${itemTitle}`);
            }

            await updateNote(completedNote.id, { content: completedLines.join('\n') });
        }
    }, [isAuthenticated, notes, updateNote, addNote]);

    // move an item from Up Next to Watching
    const moveToWatching = useCallback(async (category, itemTitle) => {
        if (!isAuthenticated) return;

        const upNextNote = notes.find(n => n.noteType === 'upnext' && !n.isArchived && !n.isTrashed);
        if (!upNextNote) return;

        // Remove from Up Next
        const lines = upNextNote.content.split('\n');
        const newLines = [];
        let removed = false;
        for (const line of lines) {
            const trimmed = line.trim();
            if (!removed && trimmed.match(/^[-*•]\s+/)) {
                const itemText = trimmed
                    .replace(/^[-*•]\s+/, '')
                    .replace(/^\[[ xX]\]\s*/, '')
                    .replace(/\s*\([^)]*\)\s*/g, ' ')
                    .trim();
                if (itemText.toLowerCase() === itemTitle.toLowerCase()) {
                    removed = true;
                    continue;
                }
            }
            newLines.push(line);
        }

        if (!removed) return;

        // Clean up empty category headers
        const cleanedLines = [];
        for (let i = 0; i < newLines.length; i++) {
            const trimmed = newLines[i].trim();
            const isHeader = trimmed && !trimmed.startsWith('-') && !trimmed.startsWith('*') && !trimmed.startsWith('•');
            if (isHeader) {
                let hasItems = false;
                for (let j = i + 1; j < newLines.length; j++) {
                    const nextTrimmed = newLines[j].trim();
                    if (!nextTrimmed) continue;
                    if (nextTrimmed.startsWith('-') || nextTrimmed.startsWith('*') || nextTrimmed.startsWith('•')) {
                        hasItems = true;
                    }
                    break;
                }
                if (!hasItems && trimmed) continue;
            }
            cleanedLines.push(newLines[i]);
        }

        await updateNote(upNextNote.id, { content: cleanedLines.join('\n') });

        // Add to Watching note
        let watchingNote = notes.find(n => n.noteType === 'watching' && !n.isArchived && !n.isTrashed);
        const categoryNames = {
            anime: 'Anime', shows: 'Shows', books: 'Books'
        };
        const displayCategory = categoryNames[category] || category;

        if (!watchingNote) {
            await addNote({
                title: 'Watching',
                content: `## ${displayCategory}\n- ${itemTitle}`,
                noteType: 'watching',
                isPinned: false,
                isArchived: false,
                isTrashed: false,
                color: 'default'
            });
        } else {
            const watchLines = watchingNote.content.split('\n');
            let categoryHeaderIndex = -1;

            for (let i = 0; i < watchLines.length; i++) {
                const trimmed = watchLines[i].trim().toLowerCase();
                if (trimmed && !trimmed.startsWith('-') && !trimmed.startsWith('*') && !trimmed.startsWith('•')) {
                    if (trimmed.includes(category) || trimmed.includes(displayCategory.toLowerCase())) {
                        categoryHeaderIndex = i;
                    }
                }
            }

            if (categoryHeaderIndex >= 0) {
                let insertIndex = categoryHeaderIndex + 1;
                for (let i = categoryHeaderIndex + 1; i < watchLines.length; i++) {
                    const trimmed = watchLines[i].trim();
                    if (trimmed.startsWith('-') || trimmed.startsWith('*') || trimmed.startsWith('•') || !trimmed) {
                        insertIndex = i + 1;
                    } else {
                        break;
                    }
                }
                watchLines.splice(insertIndex, 0, `- ${itemTitle}`);
            } else {
                const useMd = watchLines.some(l => /^#{1,6}\s+/.test(l.trim()));
                watchLines.push('', `${useMd ? '## ' : ''}${displayCategory}`, `- ${itemTitle}`);
            }

            await updateNote(watchingNote.id, { content: watchLines.join('\n') });
        }

        // Fetch total episodes from TMDB for anime/shows (not books)
        if (category === 'anime' || category === 'shows') {
            try {
                const { fetchTotalEpisodes } = await import('../services/mediaService');
                const total = await fetchTotalEpisodes(itemTitle);
                await firebaseService.setMediaProgress(category, itemTitle, 0, total);
            } catch (e) {
                console.error('Failed to fetch total episodes:', e);
                // Still create a progress entry with episode 0
                await firebaseService.setMediaProgress(category, itemTitle, 0, null);
            }
        }
    }, [isAuthenticated, notes, updateNote, addNote]);

    // move an item from Watching to Completed
    const moveWatchingToCompleted = useCallback(async (category, itemTitle) => {
        if (!isAuthenticated) return;

        const watchingNote = notes.find(n => n.noteType === 'watching' && !n.isArchived && !n.isTrashed);
        if (!watchingNote) return;

        // Remove from Watching note
        const lines = watchingNote.content.split('\n');
        const newLines = [];
        let removed = false;
        for (const line of lines) {
            const trimmed = line.trim();
            if (!removed && trimmed.match(/^[-*•]\s+/)) {
                const itemText = trimmed
                    .replace(/^[-*•]\s+/, '')
                    .replace(/^\[[ xX]\]\s*/, '')
                    .replace(/\s*\([^)]*\)\s*/g, ' ')
                    .trim();
                if (itemText.toLowerCase() === itemTitle.toLowerCase()) {
                    removed = true;
                    continue;
                }
            }
            newLines.push(line);
        }

        if (!removed) return;

        // Clean up empty category headers
        const cleanedLines = [];
        for (let i = 0; i < newLines.length; i++) {
            const trimmed = newLines[i].trim();
            const isHeader = trimmed && !trimmed.startsWith('-') && !trimmed.startsWith('*') && !trimmed.startsWith('•');
            if (isHeader) {
                let hasItems = false;
                for (let j = i + 1; j < newLines.length; j++) {
                    const nextTrimmed = newLines[j].trim();
                    if (!nextTrimmed) continue;
                    if (nextTrimmed.startsWith('-') || nextTrimmed.startsWith('*') || nextTrimmed.startsWith('•')) {
                        hasItems = true;
                    }
                    break;
                }
                if (!hasItems && trimmed) continue;
            }
            cleanedLines.push(newLines[i]);
        }

        await updateNote(watchingNote.id, { content: cleanedLines.join('\n') });

        // Add to Completed note (reuse same logic as moveToCompleted)
        let completedNote = notes.find(n => n.noteType === 'completed' && !n.isArchived && !n.isTrashed);
        const categoryNames = {
            anime: 'Anime', games: 'Games', movies: 'Movies',
            shows: 'Shows', books: 'Books', videos: 'Videos'
        };
        const displayCategory = categoryNames[category] || category;

        if (!completedNote) {
            await addNote({
                content: `## ${displayCategory}\n- ${itemTitle}`,
                noteType: 'completed',
                isPinned: false,
                isArchived: false,
                isTrashed: false,
                color: 'default'
            });
        } else {
            const completedLines = completedNote.content.split('\n');
            let categoryHeaderIndex = -1;

            for (let i = 0; i < completedLines.length; i++) {
                const trimmed = completedLines[i].trim().toLowerCase();
                if (trimmed && !trimmed.startsWith('-') && !trimmed.startsWith('*') && !trimmed.startsWith('•')) {
                    if (trimmed.includes(category) || trimmed.includes(displayCategory.toLowerCase())) {
                        categoryHeaderIndex = i;
                    }
                }
            }

            if (categoryHeaderIndex >= 0) {
                let insertIndex = categoryHeaderIndex + 1;
                for (let i = categoryHeaderIndex + 1; i < completedLines.length; i++) {
                    const trimmed = completedLines[i].trim();
                    if (trimmed.startsWith('-') || trimmed.startsWith('*') || trimmed.startsWith('•') || !trimmed) {
                        insertIndex = i + 1;
                    } else {
                        break;
                    }
                }
                completedLines.splice(insertIndex, 0, `- ${itemTitle}`);
            } else {
                const useMd = completedLines.some(l => /^#{1,6}\s+/.test(l.trim()));
                completedLines.push('', `${useMd ? '## ' : ''}${displayCategory}`, `- ${itemTitle}`);
            }

            await updateNote(completedNote.id, { content: completedLines.join('\n') });
        }

        // Clean up progress entry
        try {
            await firebaseService.deleteMediaProgress(category, itemTitle);
        } catch (e) {
            console.error('Failed to delete media progress:', e);
        }
    }, [isAuthenticated, notes, updateNote, addNote]);

    // Move an item from Completed note back to Up Next note (reverse of moveToCompleted)
    const moveBackToUpNext = useCallback(async (category, itemTitle) => {
        if (!isAuthenticated) return;

        const completedNote = notes.find(n => n.noteType === 'completed' && !n.isArchived && !n.isTrashed);
        if (!completedNote) return;

        // Remove the item line from Completed content
        const lines = completedNote.content.split('\n');
        const newLines = [];
        let removed = false;
        for (const line of lines) {
            const trimmed = line.trim();
            if (!removed && trimmed.match(/^[-*•]\s+/)) {
                const itemText = trimmed
                    .replace(/^[-*•]\s+/, '')
                    .replace(/^\[[ xX]\]\s*/, '')
                    .replace(/\s*\([^)]*\)\s*/g, ' ')
                    .trim();
                if (itemText.toLowerCase() === itemTitle.toLowerCase()) {
                    removed = true;
                    continue;
                }
            }
            newLines.push(line);
        }

        if (!removed) return;

        // Clean up empty category headers
        const cleanedLines = [];
        for (let i = 0; i < newLines.length; i++) {
            const trimmed = newLines[i].trim();
            const isHeader = trimmed && !trimmed.startsWith('-') && !trimmed.startsWith('*') && !trimmed.startsWith('•');
            if (isHeader) {
                let hasItems = false;
                for (let j = i + 1; j < newLines.length; j++) {
                    const nextTrimmed = newLines[j].trim();
                    if (!nextTrimmed) continue;
                    if (nextTrimmed.startsWith('-') || nextTrimmed.startsWith('*') || nextTrimmed.startsWith('•')) {
                        hasItems = true;
                    }
                    break;
                }
                if (!hasItems && trimmed) {
                    continue;
                }
            }
            cleanedLines.push(newLines[i]);
        }

        await updateNote(completedNote.id, { content: cleanedLines.join('\n') });

        // Add the item back to Up Next note
        let upNextNote = notes.find(n => n.noteType === 'upnext' && !n.isArchived && !n.isTrashed);

        const categoryNames = {
            anime: 'Anime', games: 'Games', movies: 'Movies',
            shows: 'Shows', books: 'Books', videos: 'Videos'
        };
        const displayCategory = categoryNames[category] || category;

        if (!upNextNote) {
            await addNote({
                content: `## ${displayCategory}\n- ${itemTitle}`,
                noteType: 'upnext',
                isPinned: false,
                isArchived: false,
                isTrashed: false,
                color: 'default'
            });
        } else {
            const upNextLines = upNextNote.content.split('\n');
            let categoryHeaderIndex = -1;

            for (let i = 0; i < upNextLines.length; i++) {
                const trimmed = upNextLines[i].trim().toLowerCase();
                if (trimmed && !trimmed.startsWith('-') && !trimmed.startsWith('*') && !trimmed.startsWith('•')) {
                    if (trimmed.includes(category) || trimmed.includes(displayCategory.toLowerCase())) {
                        categoryHeaderIndex = i;
                    }
                }
            }

            if (categoryHeaderIndex >= 0) {
                let insertIndex = categoryHeaderIndex + 1;
                for (let i = categoryHeaderIndex + 1; i < upNextLines.length; i++) {
                    const trimmed = upNextLines[i].trim();
                    if (trimmed.startsWith('-') || trimmed.startsWith('*') || trimmed.startsWith('•')) {
                        insertIndex = i + 1;
                    } else {
                        break;
                    }
                }
                upNextLines.splice(insertIndex, 0, `- ${itemTitle}`);
            } else {
                const useMd = upNextLines.some(l => /^#{1,6}\s+/.test(l.trim()));
                upNextLines.push('', `${useMd ? '## ' : ''}${displayCategory}`, `- ${itemTitle}`);
            }

            await updateNote(upNextNote.id, { content: upNextLines.join('\n') });
        }
    }, [isAuthenticated, notes, updateNote, addNote]);

    // Remove an item from a note (upnext or completed) without moving it elsewhere
    const removeFromNote = useCallback(async (noteType, category, itemTitle) => {
        if (!isAuthenticated) return;

        const note = notes.find(n => n.noteType === noteType && !n.isArchived && !n.isTrashed);
        if (!note) return;

        const lines = note.content.split('\n');
        const newLines = [];
        let removed = false;
        for (const line of lines) {
            const trimmed = line.trim();
            if (!removed && trimmed.match(/^[-*•]\s+/)) {
                const itemText = trimmed
                    .replace(/^[-*•]\s+/, '')
                    .replace(/^\[[ xX]\]\s*/, '')
                    .replace(/\s*\([^)]*\)\s*/g, ' ')
                    .trim();
                if (itemText.toLowerCase() === itemTitle.toLowerCase()) {
                    removed = true;
                    continue;
                }
            }
            newLines.push(line);
        }

        if (!removed) return;

        // Clean up empty category headers
        const cleanedLines = [];
        for (let i = 0; i < newLines.length; i++) {
            const trimmed = newLines[i].trim();
            const isHeader = trimmed && !trimmed.startsWith('-') && !trimmed.startsWith('*') && !trimmed.startsWith('•');
            if (isHeader) {
                let hasItems = false;
                for (let j = i + 1; j < newLines.length; j++) {
                    const nextTrimmed = newLines[j].trim();
                    if (!nextTrimmed) continue;
                    if (nextTrimmed.startsWith('-') || nextTrimmed.startsWith('*') || nextTrimmed.startsWith('•')) {
                        hasItems = true;
                    }
                    break;
                }
                if (!hasItems && trimmed) continue;
            }
            cleanedLines.push(newLines[i]);
        }

        await updateNote(note.id, { content: cleanedLines.join('\n') });
    }, [isAuthenticated, notes, updateNote]);

    const reorderNotes = useCallback(async (reorderedSubset) => {
        // Build a map of new positions from the reordered subset
        const positionMap = new Map();
        reorderedSubset.forEach((n, i) => positionMap.set(n.id, i));

        // Optimistically update local state — merge new positions into the full notes array
        setNotes(prev => {
            const updated = prev.map(n =>
                positionMap.has(n.id) ? { ...n, position: positionMap.get(n.id) } : n
            );
            return updated.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
        });

        // Persist to Firestore
        const notePositions = reorderedSubset.map((n, i) => ({ id: n.id, position: i }));
        try {
            await firebaseService.batchUpdatePositions(notePositions);
        } catch (e) {
            console.error('Failed to persist reorder', e);
        }
    }, []);

    // media ratings
    const setMediaRating = useCallback(async (category, title, rating) => {
        if (!isAuthenticated) return;

        // Optimistic local update so the UI reflects the rating immediately
        const key = `${category}::${title}`;
        setMediaRatings(prev => {
            const next = { ...prev };
            if (rating === null || rating === undefined) {
                delete next[key];
            } else {
                next[key] = rating;
            }
            return next;
        });

        try {
            await firebaseService.setMediaRating(category, title, rating);
        } catch (e) {
            console.error('Failed to set media rating', e);
        }
    }, [isAuthenticated]);

    const deleteMediaRating = useCallback(async (category, title) => {
        if (!isAuthenticated) return;
        try {
            await firebaseService.deleteMediaRating(category, title);
        } catch (e) {
            console.error('Failed to delete media rating', e);
        }
    }, [isAuthenticated]);

    // episode progress tracking
    const setMediaProgressFn = useCallback(async (category, title, episode, totalEpisodes = null) => {
        if (!isAuthenticated) return;

        // Optimistic local update
        const key = `${category}::${title}`;
        setMediaProgress(prev => ({
            ...prev,
            [key]: {
                episode,
                totalEpisodes: totalEpisodes !== null ? totalEpisodes : (prev[key]?.totalEpisodes || null)
            }
        }));

        try {
            await firebaseService.setMediaProgress(category, title, episode, totalEpisodes);
        } catch (e) {
            console.error('Failed to set media progress', e);
        }
    }, [isAuthenticated]);

    const deleteMediaProgressFn = useCallback(async (category, title) => {
        if (!isAuthenticated) return;
        try {
            await firebaseService.deleteMediaProgress(category, title);
        } catch (e) {
            console.error('Failed to delete media progress', e);
        }
    }, [isAuthenticated]);

    // custom sort order tracking
    const setMediaOrderFn = useCallback(async (category, orderedTitles) => {
        if (!isAuthenticated) return;

        // Optimistic local update
        setMediaOrderState(prev => ({
            ...prev,
            [category]: orderedTitles
        }));

        try {
            await firebaseService.setMediaOrder(category, orderedTitles);
        } catch (e) {
            console.error('Failed to set media order', e);
        }
    }, [isAuthenticated]);

    // ── Favorite Characters ──────────────────────────────────────────────────
    const addCharacter = useCallback(async (name) => {
        if (!isAuthenticated || !name) return;
        const charNote = notes.find(n => n.noteType === 'characters' && !n.isArchived && !n.isTrashed);
        if (charNote) {
            const existing = (charNote.content || '').split('\n')
                .map(l => l.replace(/^[-*•]\s*/, '').trim())
                .filter(Boolean);
            if (existing.some(e => e.toLowerCase() === name.toLowerCase())) return; // dedupe
            const newContent = charNote.content
                ? charNote.content.trimEnd() + '\n- ' + name
                : '- ' + name;
            await updateNote(charNote.id, { content: newContent });
        } else {
            await addNote({ title: 'Favorite Characters', content: '- ' + name, noteType: 'characters', isPinned: false, isArchived: false, isTrashed: false, color: 'default' });
        }
    }, [isAuthenticated, notes, updateNote, addNote]);

    const removeCharacter = useCallback(async (name) => {
        if (!isAuthenticated || !name) return;
        const charNote = notes.find(n => n.noteType === 'characters' && !n.isArchived && !n.isTrashed);
        if (!charNote) return;
        const newLines = (charNote.content || '').split('\n').filter(line => {
            const text = line.replace(/^[-*•]\s*/, '').trim();
            return text.toLowerCase() !== name.toLowerCase();
        });
        await updateNote(charNote.id, { content: newLines.join('\n') });
    }, [isAuthenticated, notes, updateNote]);

    const reorderCharacters = useCallback(async (orderedNames) => {
        if (!isAuthenticated) return;
        const charNote = notes.find(n => n.noteType === 'characters' && !n.isArchived && !n.isTrashed);
        if (charNote) {
            const newContent = orderedNames.map(n => '- ' + n).join('\n');
            await updateNote(charNote.id, { content: newContent });
        }
        await setMediaOrderFn('characters', orderedNames);
    }, [isAuthenticated, notes, updateNote, setMediaOrderFn]);

    // Enable push notifications (called from UI toggle) — lazy-loads firebase/messaging
    const enableNotifications = useCallback(async () => {
        const { requestNotificationPermission, getNotificationPermission } = await getNotifModule();
        const token = await requestNotificationPermission();
        if (token) {
            setNotificationStatus('granted');
        } else {
            setNotificationStatus(getNotificationPermission());
        }
        return token;
    }, []);

    // Auto-sync mechanism from Up Next to Today
    useEffect(() => {
        if (!isAuthenticated || notes.length === 0) return;

        const upNextNote = notes.find(n => n.noteType === 'upnext' && !n.isArchived && !n.isTrashed);
        if (!upNextNote || !upNextNote.content) return;

        // Prevent running if the content hasn't changed since last sync
        if (lastSyncedUpNextRef.current === upNextNote.content) return;

        let todayNote = notes.find(n => n.noteType === 'today' && !n.isArchived && !n.isTrashed);

        // Find all unchecked items in Up Next
        const checkboxRegex = /^(\s*)-\s*\[ \]\s*(.+)$/gm;
        let match;
        const newTasks = [];
        while ((match = checkboxRegex.exec(upNextNote.content)) !== null) {
            newTasks.push(match[2].trim());
        }

        if (newTasks.length === 0) {
            lastSyncedUpNextRef.current = upNextNote.content;
            return;
        }

        // What tasks does Today currently have? Include checked and unchecked to avoid re-syncing done items.
        const todayContent = todayNote ? todayNote.content : '';
        const todayTaskTitles = new Set();
        // Match any bullet or checkbox list item to track existing text
        const anyTaskRegex = /^[-*•]\s*(?:\[[ xX]\])?\s*(.+)$/gm;
        let tMatch;
        while ((tMatch = anyTaskRegex.exec(todayContent)) !== null) {
            // Remove priority markers like (A) or standard date tags like (3/20/2026) for comparison
            let rawTitle = tMatch[1].trim()
                .replace(/^\(([ABC])\)\s*/i, '') // priority
                .replace(/\s*\([^)]*\)\s*/g, ' ') // trailing parens like date markers
                .trim();
            todayTaskTitles.add(rawTitle.toLowerCase());
        }

        const tasksToAppend = newTasks.filter(task => {
            const rawTaskTitle = task
                .replace(/^\(([ABC])\)\s*/i, '')
                .replace(/\s*\([^)]*\)\s*/g, ' ')
                .trim();
            return !todayTaskTitles.has(rawTaskTitle.toLowerCase());
        });

        if (tasksToAppend.length === 0) {
            lastSyncedUpNextRef.current = upNextNote.content;
            return;
        }

        // We have tasks to sync!
        let newTodayContent = todayContent;
        if (newTodayContent && !newTodayContent.endsWith('\n')) newTodayContent += '\n';

        const textToAppend = tasksToAppend.map(t => `- [ ] ${t}`).join('\n');
        newTodayContent += (newTodayContent ? '\n' : '') + textToAppend;

        lastSyncedUpNextRef.current = upNextNote.content; // update ref before async to prevent race conditions

        if (todayNote) {
            // We use setTimeout to ensure updateNote doesn't trigger a recursive state update cycle immediately inside the current render tick
            setTimeout(() => {
                updateNote(todayNote.id, { content: newTodayContent });
            }, 0);
        } else {
            setTimeout(() => {
                addNote({
                    title: 'Today',
                    content: newTodayContent,
                    noteType: 'today',
                    color: 'default',
                    isPinned: true // auto-pin Today note so it stays visible
                });
            }, 0);
        }
    }, [notes, isAuthenticated, updateNote, addNote]);

    // Memoize context value to prevent unnecessary re-renders
    const contextValue = useMemo(() => ({
        notes,
        loading,
        saving,
        addNote,
        updateNote,
        deleteNote,
        archiveNote,
        unarchiveNote,
        trashNote,
        restoreNote,
        deleteForever,
        pinNote,
        unpinNote,
        archiveCheckedItems,
        moveToCompleted,
        moveBackToUpNext,
        moveToWatching,
        moveWatchingToCompleted,
        removeFromNote,
        reorderNotes,
        notificationStatus,
        enableNotifications,
        mediaRatings,
        setMediaRating,
        deleteMediaRating,
        mediaProgress,
        setMediaProgress: setMediaProgressFn,
        deleteMediaProgress: deleteMediaProgressFn,
        mediaOrder,
        setMediaOrder: setMediaOrderFn,
        addCharacter,
        removeCharacter,
        reorderCharacters,
    }), [notes, loading, saving, addNote, updateNote, deleteNote, archiveNote, unarchiveNote, trashNote, restoreNote, deleteForever, pinNote, unpinNote, archiveCheckedItems, moveToCompleted, moveBackToUpNext, moveToWatching, moveWatchingToCompleted, removeFromNote, reorderNotes, notificationStatus, enableNotifications, mediaRatings, setMediaRating, deleteMediaRating, mediaProgress, setMediaProgressFn, deleteMediaProgressFn, mediaOrder, setMediaOrderFn, addCharacter, removeCharacter, reorderCharacters]);

    return (
        <NotesContext.Provider value={contextValue}>
            {children}
        </NotesContext.Provider>
    );
}

export const useNotes = () => useContext(NotesContext);
