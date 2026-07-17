import React, { useState } from 'react';
import {
    DndContext,
    closestCenter,
    PointerSensor,
    useSensor,
    useSensors,
    DragOverlay,
} from '@dnd-kit/core';
import {
    arrayMove,
    SortableContext,
} from '@dnd-kit/sortable';
import SortableNoteCard from './SortableNoteCard';
import NoteCard from './NoteCard';
import styles from './NotesGrid.module.css';
import { useNotes } from '../../context/NotesContext';

export default function DesktopNotesGrid({ notes, showInput = false }) {
    const { reorderNotes } = useNotes();
    const [activeId, setActiveId] = useState(null);

    const pinnedNotes = notes.filter(n => n.isPinned);
    const otherNotes = notes.filter(n => !n.isPinned);
    const hasPinned = pinnedNotes.length > 0;

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 10,
            },
        })
    );

    const handleDragStart = (event) => {
        setActiveId(event.active.id);
    };

    const handleDragEnd = (event) => {
        const { active, over } = event;
        setActiveId(null);

        if (!over || active.id === over.id) return;

        const isPinnedDrag = pinnedNotes.some(n => n.id === active.id);
        const sourceList = isPinnedDrag ? pinnedNotes : otherNotes;

        const oldIndex = sourceList.findIndex(n => n.id === active.id);
        const newIndex = sourceList.findIndex(n => n.id === over.id);

        if (oldIndex === -1 || newIndex === -1) return;

        const reorderedSection = arrayMove(sourceList, oldIndex, newIndex);
        reorderNotes(reorderedSection);
    };

    const handleDragCancel = () => {
        setActiveId(null);
    };

    const activeNote = activeId ? notes.find(n => n.id === activeId) : null;

    const renderSortableGrid = (notesList) => (
        <div className={styles.grid}>
            <SortableContext items={notesList.map(n => n.id)}>
                {notesList.map(note => (
                    <SortableNoteCard key={note.id} note={note} />
                ))}
            </SortableContext>
        </div>
    );

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
        >
            {showInput && hasPinned && (
                <>
                    <div className={styles.sectionTitle}>Pinned</div>
                    {renderSortableGrid(pinnedNotes)}
                    <div className={styles.sectionTitle}>Others</div>
                </>
            )}

            {renderSortableGrid(showInput && hasPinned ? otherNotes : notes)}

            <DragOverlay>
                {activeNote ? (
                    <div className={styles.dragOverlay}>
                        <NoteCard note={activeNote} />
                    </div>
                ) : null}
            </DragOverlay>
        </DndContext>
    );
}
