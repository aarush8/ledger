import React, { useState, useEffect, Suspense, lazy } from 'react';
import NoteCard from './NoteCard';
import NoteInput from './NoteInput';
import styles from './NotesGrid.module.css';

// Lazy load the heavy drag-and-drop library (saves ~150KB on mobile!)
const DesktopNotesGrid = lazy(() => import('./DesktopNotesGrid'));

export default function NotesGrid({ notes, showInput = false }) {
    const [isMobile, setIsMobile] = useState(false);

    // Check if mobile on mount and resize
    useEffect(() => {
        const checkMobile = () => setIsMobile(window.innerWidth <= 768);
        checkMobile();
        window.addEventListener('resize', checkMobile);
        return () => window.removeEventListener('resize', checkMobile);
    }, []);

    const pinnedNotes = notes.filter(n => n.isPinned);
    const otherNotes = notes.filter(n => !n.isPinned);
    const hasPinned = pinnedNotes.length > 0;

    // On mobile, render simple grid without sortable functionality
    const renderSimpleGrid = (notesList) => (
        <div className={styles.grid}>
            {notesList.map(note => (
                <div key={note.id} className={styles.gridItem}>
                    <NoteCard note={note} />
                </div>
            ))}
        </div>
    );

    // Mobile: simple grid
    if (isMobile) {
        return (
            <div className={styles.container}>
                {showInput && <NoteInput />}

                {showInput && hasPinned && (
                    <>
                        <div className={styles.sectionTitle}>Pinned</div>
                        {renderSimpleGrid(pinnedNotes)}
                        <div className={styles.sectionTitle}>Others</div>
                    </>
                )}

                {renderSimpleGrid(showInput && hasPinned ? otherNotes : notes)}

                {notes.length === 0 && !showInput && (
                    <div className={styles.emptyState}>No notes found</div>
                )}
            </div>
        );
    }

    // Desktop: Lazy-load sortable grid
    return (
        <div className={styles.container}>
            {showInput && <NoteInput />}

            <Suspense fallback={
                <div className={styles.loadingOverlay}>
                    <div className={styles.spinner}></div>
                </div>
            }>
                <DesktopNotesGrid notes={notes} showInput={showInput} />
            </Suspense>

            {notes.length === 0 && !showInput && (
                <div className={styles.emptyState}>No notes found</div>
            )}
        </div>
    );
}
