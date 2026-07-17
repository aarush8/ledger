import React, { useState, useEffect, useMemo, useCallback, Suspense, lazy } from 'react';
import { RefreshCw, Plus, Minus } from 'lucide-react';
import { useLocation } from 'react-router-dom';

import styles from './QuickAddFAB.module.css';
import { useNotes } from '../../context/NotesContext';
import { parseCategories, insertTask } from '../../utils/taskUtils';
const FuzzySearchDropdown = lazy(() => import('./FuzzySearchDropdown'));
import Toast from '../Toast/Toast';

let mediaCacheModule;
const getMediaCacheModule = () => {
    mediaCacheModule ||= import('../../services/mediaCacheService');
    return mediaCacheModule;
};

const NOTE_TYPE_CONFIG = {
    task: {
        label: 'Task',
        icon: '🗒️',
        placeholder: 'Add a task...',
        buttonText: 'Add Task',
        showCategory: true,
        showPriority: false,
        useCheckbox: true,
        insertAtTop: true,
    },
    // shopping: {
    //     label: 'Shopping',
    //     icon: '🛒',
    //     placeholder: 'Add an item...',
    //     buttonText: 'Add Item',
    //     showCategory: false,
    //     showPriority: false,
    //     useCheckbox: true,
    //     insertAtTop: true,
    // },
    upnext: {
        label: 'Next',
        icon: '🎯',
        placeholder: 'Add to up next...',
        buttonText: 'Add Item',
        showCategory: true,
        showPriority: false,
        useCheckbox: false,
        insertAtTop: false,
    },
    watching: {
        label: 'Watching',
        icon: '👁️',
        placeholder: 'Add to watching...',
        buttonText: 'Add Item',
        showCategory: true,
        showPriority: false,
        useCheckbox: false,
        insertAtTop: false,
    },
    completed: {
        label: 'Done',
        icon: '✅',
        placeholder: 'Add completed item...',
        buttonText: 'Add Item',
        showCategory: true,
        showPriority: false,
        useCheckbox: false,
        insertAtTop: false,
    },
};

/**
 * Insert an item into a note that uses category headers
 * (plain-text "Anime" or markdown "## Anime") — the format used by upnext/completed notes.
 * Detects the existing header style and matches it when creating new categories.
 */
function insertPlainItem(content, category, itemText) {
    if (!content && category) {
        return `## ${category}\n- ${itemText}`;
    }
    if (!content) {
        return `- ${itemText}`;
    }

    const lines = content.split('\n');

    // Strip leading # symbols and whitespace to get the raw category name
    const normalizeHeader = (text) => text.replace(/^#+\s*/, '').trim().toLowerCase();

    // Find existing category header — supports both "Anime" and "## Anime"
    let categoryHeaderIndex = -1;
    for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (trimmed && !trimmed.startsWith('-') && !trimmed.startsWith('*') && !trimmed.startsWith('•')) {
            if (normalizeHeader(trimmed) === category.toLowerCase()) {
                categoryHeaderIndex = i;
            }
        }
    }

    if (categoryHeaderIndex >= 0) {
        // Find the end of the current list under this category
        // Advance past blank lines too — parseUpNextContent treats them as
        // invisible so items after a blank line are still in the same category.
        let insertIndex = categoryHeaderIndex + 1;
        for (let i = categoryHeaderIndex + 1; i < lines.length; i++) {
            const trimmed = lines[i].trim();
            if (trimmed.startsWith('-') || trimmed.startsWith('*') || trimmed.startsWith('•') || !trimmed) {
                insertIndex = i + 1;
            } else {
                // Stop at any other text (like the next category header)
                break;
            }
        }
        lines.splice(insertIndex, 0, `- ${itemText}`);
    } else {
        // Detect header style used in the note — if any existing header uses ##, follow suit
        const usesMarkdownHeaders = lines.some(l => /^#{1,6}\s+/.test(l.trim()));
        const headerPrefix = usesMarkdownHeaders ? '## ' : '';

        // Ensure there is a blank line before adding a new category, unless file is empty
        if (lines.length > 0 && lines[lines.length - 1].trim() !== '') {
            lines.push('');
        }
        lines.push(`${headerPrefix}${category}`, `- ${itemText}`);
    }

    return lines.join('\n');
}

/**
 * Extract all item titles from a plain-text note (categories + bullet items).
 * Returns a Set of lowercased titles for O(1) lookup.
 */
function extractItemTitles(content) {
    const titles = new Set();
    if (!content) return titles;
    for (const line of content.split('\n')) {
        const trimmed = line.trim();
        const match = trimmed.match(/^[-*•]\s+(.+)$/);
        if (match) {
            const raw = match[1]
                .replace(/^\[[ xX]\]\s*/, '')      // strip checkbox
                .replace(/\s*\([^)]*\)\s*/g, ' ')  // strip parentheticals
                .trim();
            if (raw) titles.add(raw.toLowerCase());
        }
    }
    return titles;
}

/**
 * Remove a bullet item from note content by matching its title (case-insensitive).
 * Uses the same normalization as extractItemTitles (strips checkboxes & parentheticals).
 * Returns the updated content string.
 */
function removeItemFromNote(content, titleToRemove) {
    if (!content) return content;
    const normalizedTarget = titleToRemove
        .replace(/\s*\([^)]*\)\s*/g, ' ')
        .trim()
        .toLowerCase();
    const lines = content.split('\n');
    const result = [];
    let removed = false;
    for (const line of lines) {
        if (!removed) {
            const trimmed = line.trim();
            const match = trimmed.match(/^[-*•]\s+(.+)$/);
            if (match) {
                const raw = match[1]
                    .replace(/^\[[ xX]\]\s*/, '')
                    .replace(/\s*\([^)]*\)\s*/g, ' ')
                    .trim()
                    .toLowerCase();
                if (raw === normalizedTarget) {
                    removed = true;
                    continue; // skip this line (first match only)
                }
            }
        }
        result.push(line);
    }
    return result.join('\n');
}

export default function QuickAddFAB() {
    const { notes, updateNote, addNote } = useNotes();
    const location = useLocation();
    const [isOpen, setIsOpen] = useState(false);
    const [taskText, setTaskText] = useState('');
    const [selectedCategory, setSelectedCategory] = useState(null);
    const [selectedPriority, setSelectedPriority] = useState(null);
    const [activeNoteType, setActiveNoteType] = useState('task'); // Default to task
    const [refreshing, setRefreshing] = useState(false);
    const [showFuzzyDropdown, setShowFuzzyDropdown] = useState(true);
    const [toast, setToast] = useState(null); // { message, type, action? }

    const isMediaPage = location.pathname === '/upnext' 
        || location.pathname === '/completed' 
        || location.pathname === '/watching';

    const handleRefresh = async () => {
        setRefreshing(true);
        try {
            const { clearAllCache } = await getMediaCacheModule();
            await clearAllCache();
            // Trigger a re-render by dispatching a custom event
            window.dispatchEvent(new CustomEvent('upnext-refresh'));
        } catch (e) {
            console.error('Failed to clear cache:', e);
        } finally {
            setRefreshing(false);
        }
    };

    // Memoize notes of each type
    const specialNotes = useMemo(() => ({
        task: notes.find(n => n.noteType === 'task' && !n.isArchived && !n.isTrashed),
        shopping: notes.find(n => n.noteType === 'shopping' && !n.isArchived && !n.isTrashed),
        upnext: notes.find(n => n.noteType === 'upnext' && !n.isArchived && !n.isTrashed),
        watching: notes.find(n => n.noteType === 'watching' && !n.isArchived && !n.isTrashed),
        completed: notes.find(n => n.noteType === 'completed' && !n.isArchived && !n.isTrashed),
    }), [notes]);

    // Always show all note types in the FAB
    const availableTypes = ['task', 'upnext', 'watching', 'completed'];

    // Current active note based on selected type
    const activeNote = specialNotes[activeNoteType];
    const config = NOTE_TYPE_CONFIG[activeNoteType];

    // Memoize categories parsing from active note (if needed)
    const categories = useMemo(
        () => (activeNote && config.showCategory ? parseCategories(activeNote.content) : []),
        [activeNote, config.showCategory]
    );

    // Reset form when sheet closes or type changes
    useEffect(() => {
        if (!isOpen) {
            setTaskText('');
            setSelectedCategory(null);
            setSelectedPriority(null);
        }
    }, [isOpen]);

    // Reset category/priority when switching types
    useEffect(() => {
        setSelectedCategory(null);
        setSelectedPriority(null);
    }, [activeNoteType]);

    // Global keyboard shortcuts: T = Task, N = Up Next, C = Completed
    useEffect(() => {
        const handleGlobalKey = (e) => {
            // Skip if user is typing in an input, textarea, or contenteditable
            const tag = e.target.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable) return;
            // Skip if modifier keys are held
            if (e.metaKey || e.ctrlKey || e.altKey) return;

            const keyMap = { t: 'task', n: 'upnext', w: 'watching', c: 'completed' };
            const noteType = keyMap[e.key.toLowerCase()];
            if (noteType) {
                e.preventDefault();
                setActiveNoteType(noteType);
                setIsOpen(true);
            }
        };
        window.addEventListener('keydown', handleGlobalKey);
        return () => window.removeEventListener('keydown', handleGlobalKey);
    }, []);

    // Handle iOS keyboard cleanly removing custom JS
    // The meta tag interactive-widget=resizes-content natively handles keyboard layout reduction

    const handleOpen = () => setIsOpen(true);
    const handleClose = () => setIsOpen(false);

    // Core add logic — extracted so it can be called directly for "Add Anyway"
    const performAdd = useCallback(async (text, category, priority) => {
        const usePlainHeaders = activeNoteType === 'upnext' || activeNoteType === 'completed' || activeNoteType === 'watching';

        if (activeNote) {
            let newContent;
            if (usePlainHeaders) {
                newContent = insertPlainItem(activeNote.content, category, text);
            } else {
                newContent = insertTask(
                    activeNote.content,
                    category,
                    text,
                    priority,
                    { useCheckbox: config.useCheckbox, insertAtTop: config.insertAtTop }
                );
            }
            await updateNote(activeNote.id, { content: newContent });
        } else {
            let newContent;
            if (usePlainHeaders) {
                newContent = insertPlainItem('', category, text);
            } else {
                newContent = insertTask(
                    '',
                    category,
                    text,
                    priority,
                    { useCheckbox: config.useCheckbox, insertAtTop: config.insertAtTop }
                );
            }

            const defaultTitles = {
                task: 'Task List',
                shopping: 'Shopping List',
                upnext: 'Up Next',
                watching: 'Watching',
                completed: 'Completed'
            };

            await addNote({
                title: defaultTitles[activeNoteType],
                content: newContent,
                noteType: activeNoteType,
                isPinned: activeNoteType !== 'completed',
                color: 'default'
            });
        }
    }, [activeNote, activeNoteType, config, updateNote, addNote]);

    // Cross-list conflict priority: when adding to a list, check these other lists in order.
    // The first match wins (most actionable conflict shown first).
    const CROSS_LIST_PRIORITY = {
        completed: ['watching', 'upnext'],
        upnext:    ['watching', 'completed'],
        watching:  ['upnext', 'completed'],
    };

    const handleAddTask = async () => {
        if (!taskText.trim()) return;

        const text = taskText.trim();
        const category = config.showCategory ? (selectedCategory || 'All') : 'All';
        const priority = config.showPriority ? selectedPriority : null;
        const isMediaType = activeNoteType === 'upnext' || activeNoteType === 'completed' || activeNoteType === 'watching';

        // ── Same-list duplicate check ──────────────────────────────────────────
        if (isMediaType && activeNote) {
            const existing = extractItemTitles(activeNote.content);
            if (existing.has(text.toLowerCase())) {
                setToast({
                    message: `"${text}" is already in your ${NOTE_TYPE_CONFIG[activeNoteType].label} list`,
                    type: 'warning',
                    action: {
                        label: 'Add Anyway',
                        onClick: async () => {
                            await performAdd(text, category, priority);
                            setToast({ message: 'Added!', type: 'success' });
                        },
                    },
                });
                setTaskText('');
                return;
            }
        }

        // ── Cross-list conflict check ──────────────────────────────────────────
        if (isMediaType) {
            const otherLists = CROSS_LIST_PRIORITY[activeNoteType] || [];
            for (const otherType of otherLists) {
                const otherNote = specialNotes[otherType];
                if (!otherNote) continue;
                const otherTitles = extractItemTitles(otherNote.content);
                if (otherTitles.has(text.toLowerCase())) {
                    const otherLabel = NOTE_TYPE_CONFIG[otherType].label;
                    const targetLabel = NOTE_TYPE_CONFIG[activeNoteType].label;
                    // Moving FROM completed is non-destructive (keep history); show "Add Anyway".
                    // Moving from Up Next or Watching removes from source — show "Move Here".
                    const isFromCompleted = otherType === 'completed';

                    setToast({
                        message: isFromCompleted
                            ? `"${text}" is already in your ${otherLabel} list`
                            : `"${text}" is in your ${otherLabel} list`,
                        type: 'warning',
                        action: {
                            label: isFromCompleted ? 'Add Anyway' : 'Move Here',
                            onClick: async () => {
                                await performAdd(text, category, priority);
                                if (!isFromCompleted) {
                                    const cleaned = removeItemFromNote(otherNote.content, text);
                                    await updateNote(otherNote.id, { content: cleaned });
                                }
                                setToast({
                                    message: isFromCompleted
                                        ? `Added to ${targetLabel}!`
                                        : `Moved from ${otherLabel} to ${targetLabel}!`,
                                    type: 'success',
                                });
                            },
                        },
                    });
                    setTaskText('');
                    return;
                }
            }
        }

        await performAdd(text, category, priority);

        // Show success toast for media types
        if (isMediaType) {
            setToast({ message: 'Added!', type: 'success' });
        }

        // Clear input but keep sheet open for rapid entry
        setTaskText('');
    };

    const isMediaTypeWithFuzzy = (activeNoteType === 'upnext' || activeNoteType === 'completed' || activeNoteType === 'watching');
    const fuzzyVisible = isMediaTypeWithFuzzy && showFuzzyDropdown && taskText.length >= 2;

    const handleKeyDown = (e) => {
        // Forward to fuzzy search dropdown first (arrow keys, Enter on selected)
        if (fuzzyVisible && window.__fuzzySearchKeyHandler) {
            const handled = window.__fuzzySearchKeyHandler(e);
            if (handled) return;
        }
        if (e.key === 'Enter' && !e.shiftKey && taskText.trim()) {
            e.preventDefault();
            handleAddTask();
        }
        if (e.key === 'Escape') {
            // First press: dismiss the dropdown; second press: close the sheet
            if (fuzzyVisible) {
                setShowFuzzyDropdown(false);
            } else {
                handleClose();
            }
        }
    };

    // Map mediaType from API results to note category names
    const MEDIA_TYPE_TO_CATEGORY = {
        movie: 'Movies',
        show: 'Shows',
        anime: 'Anime',
        game: 'Games',
        book: 'Books',
        video: 'Videos',
    };

    const handleFuzzySelect = async (result) => {
        // result is the full object: { title, mediaType, coverUrl, year, ... }
        if (typeof result === 'string') {
            // Backward compat: if somehow a string is passed, just set text
            setTaskText(result);
            setShowFuzzyDropdown(false);
            return;
        }

        setTaskText(result.title);
        setShowFuzzyDropdown(false);

        // Auto-select the correct category chip if on "All" tab
        if (!selectedCategory && result.mediaType) {
            const autoCategory = MEDIA_TYPE_TO_CATEGORY[result.mediaType];
            if (autoCategory) {
                setSelectedCategory(autoCategory);
            }
        }

        // Pre-cache the selected result so the gallery doesn't re-search
        const cacheCategory = selectedCategory
            || MEDIA_TYPE_TO_CATEGORY[result.mediaType]
            || 'all';
        try {
            const { cacheMedia } = await getMediaCacheModule();
            await cacheMedia(cacheCategory.toLowerCase(), result.title, {
                title: result.title,
                coverUrl: result.coverUrl || null,
                year: result.year || null,
                rating: result.rating || null,
                genres: result.genres || [],
                overview: result.overview || null,
                source: result.source || 'pre-cached',
                mediaType: result.mediaType || cacheCategory.toLowerCase(),
            });
        } catch (e) {
            console.warn('[QuickAdd] Pre-cache failed:', e);
        }
    };

    const handleInputChange = (e) => {
        setTaskText(e.target.value);
        setShowFuzzyDropdown(true);
    };

    return (
        <div className={styles.fabContainer}>
            {/* Refresh Button (only on Up Next page) */}
            {isMediaPage && (
                <button
                    className={`${styles.refreshFab} ${refreshing ? styles.refreshing : ''}`}
                    onClick={handleRefresh}
                    disabled={refreshing}
                    aria-label="Refresh media cache"
                    title="Clear cache & refresh"
                >
                    <RefreshCw className={styles.fabIcon} />
                </button>
            )}

            {/* FAB Button */}
            <button
                className={`${styles.fab} ${isOpen ? styles.fabOpen : ''}`}
                onClick={isOpen ? handleClose : handleOpen}
                aria-label={isOpen ? "Close quick add" : "Quick add task"}
            >
                <Plus className={styles.fabIcon} />
            </button>

            {/* Backdrop */}
            {isOpen && (
                <div className={styles.backdrop} onClick={handleClose} />
            )}

            {/* Bottom Sheet */}
            {isOpen && (
                <div className={styles.sheet} data-quickadd-sheet>
                    <div className={styles.sheetHandle} />

                    {availableTypes.length > 0 ? (
                        <>
                            {/* Note Type Tabs */}
                            {availableTypes.length > 1 && (
                                <div className={styles.typeTabs}>
                                    {availableTypes.map(type => (
                                        <button
                                            key={type}
                                            className={`${styles.typeTab} ${activeNoteType === type ? styles.typeTabActive : ''}`}
                                            onMouseDown={e => e.preventDefault()}
                                            onClick={() => setActiveNoteType(type)}
                                        >
                                            <span>{NOTE_TYPE_CONFIG[type].icon}</span>
                                            <span>{NOTE_TYPE_CONFIG[type].label}</span>
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* Task Input */}
                            <div className={styles.inputRow} style={{ position: 'relative' }}>
                                <input
                                    type="text"
                                    className={styles.taskInput}
                                    placeholder={config.placeholder}
                                    value={taskText}
                                    onChange={handleInputChange}
                                    onKeyDown={handleKeyDown}
                                    autoFocus
                                    autoComplete="off"
                                    autoCorrect="off"
                                    autoCapitalize="sentences"
                                    spellCheck="false"
                                    data-form-type="other"
                                    data-lpignore="true"
                                    enterKeyHint="done"
                                />
                                {fuzzyVisible && (
                                    <div className={styles.fuzzySearchWrapper}>
                                        <Suspense fallback={null}>
                                            <FuzzySearchDropdown
                                                query={taskText}
                                                category={selectedCategory}
                                                onSelect={handleFuzzySelect}
                                            />
                                        </Suspense>
                                    </div>
                                )}
                            </div>

                            {/* Category Chips (if applicable) */}
                            {config.showCategory && (
                                <>
                                    <div className={styles.sectionLabel}>Add to</div>
                                    <div className={styles.categoryChips}>
                                        <button
                                            className={`${styles.categoryChip} ${selectedCategory === null ? styles.categoryChipSelected : ''}`}
                                            onMouseDown={e => e.preventDefault()}
                                            onClick={() => setSelectedCategory(null)}
                                        >
                                            All
                                        </button>
                                        {categories.map(cat => (
                                            <button
                                                key={cat}
                                                className={`${styles.categoryChip} ${selectedCategory === cat ? styles.categoryChipSelected : ''}`}
                                                onMouseDown={e => e.preventDefault()}
                                                onClick={() => setSelectedCategory(cat)}
                                            >
                                                {cat}
                                            </button>
                                        ))}
                                    </div>
                                </>
                            )}

                            {/* Priority Selector (if applicable) */}
                            {config.showPriority && (
                                <>
                                    <div className={styles.sectionLabel}>Priority</div>
                                    <div className={styles.prioritySelector}>
                                        <button
                                            className={`${styles.priorityBtn} ${styles.priorityA} ${selectedPriority === 'A' ? styles.prioritySelected : ''}`}
                                            onMouseDown={e => e.preventDefault()}
                                            onClick={() => setSelectedPriority(selectedPriority === 'A' ? null : 'A')}
                                        >
                                            A
                                        </button>
                                        <button
                                            className={`${styles.priorityBtn} ${styles.priorityB} ${selectedPriority === 'B' ? styles.prioritySelected : ''}`}
                                            onMouseDown={e => e.preventDefault()}
                                            onClick={() => setSelectedPriority(selectedPriority === 'B' ? null : 'B')}
                                        >
                                            B
                                        </button>
                                        <button
                                            className={`${styles.priorityBtn} ${styles.priorityC} ${selectedPriority === 'C' ? styles.prioritySelected : ''}`}
                                            onMouseDown={e => e.preventDefault()}
                                            onClick={() => setSelectedPriority(selectedPriority === 'C' ? null : 'C')}
                                        >
                                            C
                                        </button>
                                        <button
                                            className={`${styles.priorityBtn} ${styles.priorityNone} ${selectedPriority === null ? styles.prioritySelected : ''}`}
                                            onMouseDown={e => e.preventDefault()}
                                            onClick={() => setSelectedPriority(null)}
                                            title="No priority"
                                        >
                                            <Minus />
                                        </button>
                                    </div>
                                </>
                            )}

                            {/* Add Button */}
                            <button
                                className={styles.addBtn}
                                onMouseDown={e => e.preventDefault()}
                                onClick={handleAddTask}
                                disabled={!taskText.trim()}
                            >
                                {config.buttonText}
                            </button>
                        </>
                    ) : (
                        <div className={styles.noTaskNote}>
                            <p>No quick add notes found</p>
                            <p>Mark a note as Task List, Shopping, or Up Next to use Quick Add</p>
                        </div>
                    )}
                </div>
            )}

            {/* Toast notification */}
            {toast && (
                <Toast
                    message={toast.message}
                    type={toast.type}
                    action={toast.action}
                    onDismiss={() => setToast(null)}
                />
            )}
        </div>
    );
}
