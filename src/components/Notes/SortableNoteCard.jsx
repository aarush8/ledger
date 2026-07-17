import React, { memo } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import NoteCard from './NoteCard';
import styles from './NotesGrid.module.css';

const SortableNoteCard = memo(function SortableNoteCard({ note }) {
    const {
        attributes,
        listeners,
        setNodeRef,
        isDragging,
    } = useSortable({ id: note.id });

    return (
        <div
            ref={setNodeRef}
            className={`${styles.sortableItem} ${isDragging ? styles.dragging : ''}`}
            {...attributes}
            {...listeners}
        >
            <NoteCard note={note} />
        </div>
    );
});

export default SortableNoteCard;
