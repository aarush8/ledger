import React, { useState, useRef, useCallback, memo } from 'react';
import { Archive, PackageOpen, Trash2, Trash, ArchiveRestore, Palette, Pin, Ban, Eye, EyeOff } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import styles from './NoteCard.module.css';
import { useNotes } from '../../context/NotesContext';
import NoteModal from './NoteModal';
import { annotateDatesInContent } from '../../utils/dateUtils';

const NOTE_COLORS = [
    { name: 'default', hex: null },
    { name: 'red', hex: '#FAAFA9' },
    { name: 'orange', hex: '#F39F76' },
    { name: 'yellow', hex: '#FFF8B8' },
    { name: 'green', hex: '#E2F7D3' },
    { name: 'teal', hex: '#B4DDD3' },
    { name: 'blue', hex: '#D4E5ED' },
    { name: 'darkblue', hex: '#C3DAE5' },
    { name: 'purple', hex: '#D3BFDB' },
    { name: 'pink', hex: '#F6E2DD' },
    { name: 'brown', hex: '#E9E3D5' },
];

// maps DOM checkbox index → position in the raw markdown string
function findCheckboxPositions(content) {
    const checkboxRegex = /\[([ xX])\]/g;
    const positions = [];
    let match;
    let checkboxIndex = 0;

    while ((match = checkboxRegex.exec(content)) !== null) {
        positions.push({
            index: checkboxIndex++,
            checked: match[1].toLowerCase() === 'x',
            start: match.index,
            end: match.index + match[0].length,
            fullMatch: match[0]
        });
    }

    return positions;
}

// toggle a checkbox and bubble it to top/bottom of its sibling group
// checked items sink to the bottom, unchecked float back up
// handles nested lists — children follow their parent
function toggleAndMoveCheckbox(content, checkboxIndex) {
    const lines = content.split('\n');
    const checkboxLineRegex = /^(\s*)-\s*\[([ xX])\]\s*(.*)$/;

    // Find which line contains the clicked checkbox
    let checkboxCount = 0;
    let targetLineIndex = -1;

    for (let i = 0; i < lines.length; i++) {
        const match = lines[i].match(/\[([ xX])\]/g);
        if (match) {
            for (let j = 0; j < match.length; j++) {
                if (checkboxCount === checkboxIndex) {
                    targetLineIndex = i;
                    break;
                }
                checkboxCount++;
            }
            if (targetLineIndex !== -1) break;
        }
    }

    if (targetLineIndex === -1) return content;

    const targetLine = lines[targetLineIndex];
    const lineMatch = targetLine.match(checkboxLineRegex);

    // If the checkbox isn't in a proper list item format, just toggle it normally
    if (!lineMatch) {
        const positions = findCheckboxPositions(content);
        if (checkboxIndex < 0 || checkboxIndex >= positions.length) return content;
        const pos = positions[checkboxIndex];
        const before = content.slice(0, pos.start);
        const after = content.slice(pos.end);
        const newCheckbox = pos.checked ? '[ ]' : '[x]';
        return before + newCheckbox + after;
    }

    const [, indent, checkState, text] = lineMatch;
    const targetIndentLen = indent.length;
    const isCurrentlyChecked = checkState.toLowerCase() === 'x';
    const newCheckState = isCurrentlyChecked ? ' ' : 'x';
    const newLine = `${indent}- [${newCheckState}] ${text}`;

    // Collect the "block" for the target item: the target line + any children (more deeply indented)
    const getItemBlock = (startIdx) => {
        const block = [startIdx];
        const itemMatch = lines[startIdx].match(checkboxLineRegex);
        if (!itemMatch) return block;
        const itemIndentLen = itemMatch[1].length;
        for (let i = startIdx + 1; i < lines.length; i++) {
            const m = lines[i].match(checkboxLineRegex);
            if (m && m[1].length > itemIndentLen) {
                block.push(i);
            } else {
                break;
            }
        }
        return block;
    };

    // Find the sibling group: items at the same indentation level under the same parent
    // Walk backwards to find the start of the sibling group
    let siblingStart = targetLineIndex;
    for (let i = targetLineIndex - 1; i >= 0; i--) {
        const m = lines[i].match(checkboxLineRegex);
        if (!m) break;
        const indentLen = m[1].length;
        if (indentLen < targetIndentLen) break; // hit a parent — stop
        if (indentLen === targetIndentLen) siblingStart = i;
        // if indentLen > targetIndentLen, it's a child of a sibling — skip over
    }

    // Walk forwards to find the end of the sibling group
    let siblingEnd = targetLineIndex;
    for (let i = targetLineIndex + 1; i < lines.length; i++) {
        const m = lines[i].match(checkboxLineRegex);
        if (!m) break;
        const indentLen = m[1].length;
        if (indentLen < targetIndentLen) break; // past the group
        if (indentLen === targetIndentLen) siblingEnd = i;
        // if indentLen > targetIndentLen, it's a child — include in range but don't update siblingEnd marker
    }

    // Find the true end of the sibling region (including children of the last sibling)
    let regionEnd = siblingEnd;
    for (let i = siblingEnd + 1; i < lines.length; i++) {
        const m = lines[i].match(checkboxLineRegex);
        if (m && m[1].length > targetIndentLen) {
            regionEnd = i;
        } else {
            break;
        }
    }

    // Build sibling blocks: each sibling at targetIndentLen with its children
    const siblingBlocks = [];
    for (let i = siblingStart; i <= regionEnd;) {
        const m = lines[i].match(checkboxLineRegex);
        if (m && m[1].length === targetIndentLen) {
            const block = getItemBlock(i);
            siblingBlocks.push(block);
            i = block[block.length - 1] + 1;
        } else {
            i++;
        }
    }

    // Find which block is the target
    const targetBlockIdx = siblingBlocks.findIndex(block => block.includes(targetLineIndex));
    if (targetBlockIdx === -1) return content;

    // Toggle the checkbox text in the target line
    const targetBlock = siblingBlocks[targetBlockIdx];
    const toggledLines = targetBlock.map((lineIdx, i) => {
        if (i === 0) return newLine;
        return lines[lineIdx];
    });

    // Remove the target block and re-insert at top or bottom
    const reorderedBlocks = [...siblingBlocks];
    reorderedBlocks.splice(targetBlockIdx, 1);

    if (isCurrentlyChecked) {
        // Unchecking: move to top
        reorderedBlocks.unshift(targetBlock);
    } else {
        // Checking: move to bottom
        reorderedBlocks.push(targetBlock);
    }

    // Reconstruct the region with reordered blocks
    const reorderedRegionLines = [];
    for (const block of reorderedBlocks) {
        for (const lineIdx of block) {
            if (targetBlock.includes(lineIdx)) {
                // Use toggled version
                reorderedRegionLines.push(toggledLines[targetBlock.indexOf(lineIdx)]);
            } else {
                reorderedRegionLines.push(lines[lineIdx]);
            }
        }
    }

    // Reconstruct full content
    const before = lines.slice(0, siblingStart);
    const after = lines.slice(regionEnd + 1);

    return [...before, ...reorderedRegionLines, ...after].join('\n');
}

const NoteCard = memo(function NoteCard({ note }) {
    const { updateNote, archiveCheckedItems, trashNote, restoreNote, deleteForever, pinNote, unpinNote } = useNotes();
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [showColorPicker, setShowColorPicker] = useState(false);
    const contentRef = useRef(null);

    // event delegation on the container instead of attaching handlers to each checkbox
    // this way we don't have to re-attach when the content changes
    const handleContentClick = (e) => {
        if (e.target.tagName === 'INPUT' && e.target.type === 'checkbox') {
            e.stopPropagation();
            e.preventDefault();

            if (note.isTrashed) return;

            const allCheckboxes = contentRef.current.querySelectorAll('input[type="checkbox"]');
            const clickedIndex = Array.from(allCheckboxes).indexOf(e.target);

            if (clickedIndex === -1) return;

            const positions = findCheckboxPositions(note.content);
            if (clickedIndex >= positions.length) return;

            const newContent = toggleAndMoveCheckbox(note.content, clickedIndex);
            if (note.content !== newContent) {
                updateNote(note.id, { content: newContent });
            }
        }
    };

    const handleArchive = useCallback((e) => { e.stopPropagation(); archiveCheckedItems(note.id); }, [archiveCheckedItems, note.id]);
    const handleUnarchive = useCallback((e) => { e.stopPropagation(); updateNote(note.id, { isArchived: false }); }, [updateNote, note.id]);
    const handleTrash = useCallback((e) => { e.stopPropagation(); trashNote(note.id); }, [trashNote, note.id]);
    const handleRestore = useCallback((e) => { e.stopPropagation(); restoreNote(note.id); }, [restoreNote, note.id]);
    const handleDeleteForever = useCallback((e) => { e.stopPropagation(); deleteForever(note.id); }, [deleteForever, note.id]);
    const handlePin = useCallback((e) => { e.stopPropagation(); note.isPinned ? unpinNote(note.id) : pinNote(note.id); }, [note.isPinned, unpinNote, pinNote, note.id]);
    const handleToggleHideCompleted = useCallback((e) => { e.stopPropagation(); updateNote(note.id, { hideCompleted: !note.hideCompleted }); }, [updateNote, note.id, note.hideCompleted]);

    const handleCardClick = useCallback((e) => {
        // Don't open modal if clicking on a checkbox
        if (e.target.tagName === 'INPUT' && e.target.type === 'checkbox') {
            return;
        }
        if (!note.isTrashed && !showColorPicker) {
            setIsModalOpen(true);
        }
    }, [note.isTrashed, showColorPicker]);

    const handleColorClick = (e) => {
        e.stopPropagation();
        setShowColorPicker(!showColorPicker);
    };

    const handleColorChange = (e, colorName) => {
        e.stopPropagation();
        updateNote(note.id, { color: colorName });
        setShowColorPicker(false);
    };

    const getColorHex = (colorName) => {
        const color = NOTE_COLORS.find(c => c.name === colorName);
        return color?.hex || null;
    };

    const colorStyle = note.color && note.color !== 'default' && getColorHex(note.color)
        ? { backgroundColor: getColorHex(note.color), borderColor: 'transparent' }
        : {};

    return (
        <>
            <div className={styles.card} style={colorStyle} onClick={handleCardClick}>
                <div className={styles.inner}>
                    {note.title && <div className={styles.title}>{note.title}</div>}
                    <div
                        className={`${styles.content} ${note.hideCompleted ? styles.hideCompleted : ''} ${(note.noteType === 'upnext' || note.noteType === 'completed' || note.noteType === 'watching') ? styles.truncatedContent : ''}`}
                        ref={contentRef}
                        onClick={handleContentClick}
                    >
                        <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            components={{
                                // ReactMarkdown makes checkboxes disabled by default, override that
                                input: ({ node, disabled, checked, ...props }) => {
                                    if (props.type === 'checkbox' && !note.isTrashed) {
                                        return (
                                            <input
                                                {...props}
                                                type="checkbox"
                                                checked={checked}
                                                disabled={false}
                                                onChange={() => { }} // handled by parent click handler
                                                style={{ cursor: 'pointer' }}
                                            />
                                        );
                                    }
                                    return <input disabled={disabled} checked={checked} {...props} />;
                                },
                                // dates get converted to markdown links like [in 2 days](#date:...) — render them as labels
                                a: ({ node, href, children, ...props }) => {
                                    if (href && href.startsWith('#date:')) {
                                        return (
                                            <span className={styles.dateLabel}>
                                                {children}
                                            </span>
                                        );
                                    }
                                    return <a href={href} {...props}>{children}</a>;
                                },
                                // for task notes, add a colored left border based on priority (A/B/C)
                                li: ({ node, children, ...props }) => {
                                    if (note.noteType !== 'task') {
                                        return <li {...props}>{children}</li>;
                                    }

                                    let priority = null;
                                    const transformedChildren = React.Children.map(children, child => {
                                        if (typeof child === 'string') {
                                            const priorityMatch = child.match(/^\s*\(([ABC])\)\s*/);
                                            if (priorityMatch) {
                                                priority = priorityMatch[1];
                                                return child.replace(/^\s*\([ABC]\)\s*/, ''); // strip (A)/(B)/(C) from display
                                            }
                                        }
                                        return child;
                                    });

                                    const borderClass = priority === 'A' ? styles.priorityBorderA
                                        : priority === 'B' ? styles.priorityBorderB
                                            : priority === 'C' ? styles.priorityBorderC
                                                : '';

                                    return (
                                        <li {...props} className={borderClass ? `${borderClass}` : undefined}>
                                            {transformedChildren}
                                        </li>
                                    );
                                }
                            }}
                        >
                            {note.noteType === 'task' ? annotateDatesInContent(note.content) : note.content}
                        </ReactMarkdown>
                    </div>
                </div>

                <div className={styles.actions}>
                    {!note.isTrashed ? (
                        <>
                            <div className={styles.colorPickerWrapper}>
                                <button className={styles.toolBtn} title="Background options" onClick={handleColorClick}>
                                    <Palette />
                                </button>
                                {showColorPicker && (
                                    <div className={styles.colorPicker}>
                                        {NOTE_COLORS.map(color => (
                                            <button
                                                key={color.name}
                                                className={`${styles.colorBtn} ${note.color === color.name ? styles.colorSelected : ''}`}
                                                style={{
                                                    backgroundColor: color.hex || 'transparent',
                                                    border: color.name === 'default' ? '2px solid #5f6368' : '2px solid transparent'
                                                }}
                                                onClick={(e) => handleColorChange(e, color.name)}
                                                title={color.name}
                                            >
                                                {color.name === 'default' && <Ban size={14} />}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <button
                                className={styles.toolBtn}
                                title={note.hideCompleted ? "Show completed" : "Hide completed"}
                                onClick={handleToggleHideCompleted}
                            >
                                {note.hideCompleted ? <EyeOff /> : <Eye />}
                            </button>
                            <button className={styles.toolBtn} title={note.isArchived ? "Unarchive" : "Archive"} onClick={note.isArchived ? handleUnarchive : handleArchive}>
                                {note.isArchived ? <PackageOpen /> : <Archive />}
                            </button>
                            <button className={styles.toolBtn} title="Delete" onClick={handleTrash}><Trash2 /></button>
                        </>
                    ) : (
                        <>
                            <button className={styles.toolBtn} title="Delete Forever" onClick={handleDeleteForever}><Trash /></button>
                            <button className={styles.toolBtn} title="Restore" onClick={handleRestore}><ArchiveRestore /></button>
                        </>
                    )}
                </div>

                {!note.isTrashed && (
                    <button
                        className={styles.pinBtn}
                        style={{ opacity: note.isPinned ? 1 : undefined }}
                        onClick={handlePin}
                        title={note.isPinned ? "Unpin note" : "Pin note"}
                    >
                        <Pin />
                    </button>
                )}
            </div>

            {isModalOpen && (
                <NoteModal note={note} onClose={() => setIsModalOpen(false)} />
            )}
        </>
    );
});

export default NoteCard;
