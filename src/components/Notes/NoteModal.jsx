import React, { useState, useRef, useEffect } from 'react';
import { Archive, Trash2, Trash, Palette, Pin, Ban, Bold, Italic, List, CheckSquare, Table, Code, Quote, ListTodo } from 'lucide-react';

import styles from './NoteModal.module.css';
import { useNotes } from '../../context/NotesContext';
import { useClickOutside } from '../../hooks/useClickOutside';
import { reorderCheckboxesWithPriority } from '../../utils/taskUtils';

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

// reorders checked items to the bottom within their sibling group, respects nesting
function reorderCheckboxesInContent(content) {
    const lines = content.split('\n');
    const checkboxRegex = /^(\s*)-\s*\[([ xX])\]\s*(.*)$/;

    // Recursively reorder a group of lines, respecting indentation
    const reorderGroup = (groupLines, parentIndentLen) => {
        // Find items at the shallowest indentation level in this group
        let minIndent = Infinity;
        for (const line of groupLines) {
            const m = line.match(checkboxRegex);
            if (m) {
                minIndent = Math.min(minIndent, m[1].length);
            }
        }

        if (minIndent === Infinity) return groupLines;

        // Build blocks: each item at minIndent with its children
        const blocks = [];
        let currentBlock = null;

        for (const line of groupLines) {
            const m = line.match(checkboxRegex);
            if (m && m[1].length === minIndent) {
                // Start a new block
                if (currentBlock) blocks.push(currentBlock);
                currentBlock = {
                    lines: [line],
                    children: [],
                    checked: m[2].toLowerCase() === 'x'
                };
            } else if (currentBlock) {
                currentBlock.children.push(line);
            }
        }
        if (currentBlock) blocks.push(currentBlock);

        // Recursively reorder children within each block
        for (const block of blocks) {
            if (block.children.length > 0) {
                block.children = reorderGroup(block.children, minIndent);
            }
        }

        // Reorder blocks: unchecked first, then checked
        const unchecked = blocks.filter(b => !b.checked);
        const checked = blocks.filter(b => b.checked);
        const reordered = [...unchecked, ...checked];

        // Flatten back to lines
        const result = [];
        for (const block of reordered) {
            result.push(...block.lines);
            result.push(...block.children);
        }
        return result;
    };

    // Process the content: collect contiguous checkbox regions and reorder them
    const result = [];
    let currentRegion = [];
    let inCheckboxRegion = false;

    const flushRegion = () => {
        if (currentRegion.length > 0) {
            result.push(...reorderGroup(currentRegion, -1));
            currentRegion = [];
        }
        inCheckboxRegion = false;
    };

    for (const line of lines) {
        const match = line.match(checkboxRegex);
        if (match) {
            currentRegion.push(line);
            inCheckboxRegion = true;
        } else {
            if (inCheckboxRegion) {
                flushRegion();
            }
            result.push(line);
        }
    }

    // Flush any remaining region
    flushRegion();

    return result.join('\n');
}

export default function NoteModal({ note, onClose }) {
    const { notes, updateNote, archiveCheckedItems, trashNote, pinNote, unpinNote } = useNotes();
    const [title, setTitle] = useState(note.title || '');
    const [content, setContent] = useState(note.content || '');
    const [selectedColor, setSelectedColor] = useState(note.color || 'default');
    const [noteType, setNoteType] = useState(note.noteType || null);
    const [showNoteTypeMenu, setShowNoteTypeMenu] = useState(false);
    const [showColorPicker, setShowColorPicker] = useState(false);
    const modalRef = useRef(null);
    const textareaRef = useRef(null);

    useEffect(() => {
        if (textareaRef.current) {
            textareaRef.current.focus();
        }
    }, []);

    // Keyboard shortcuts
    useEffect(() => {
        const handleKeyDown = (e) => {
            // Escape to save and close
            if (e.key === 'Escape') {
                e.preventDefault();
                handleSave();
                onClose();
            }
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [title, content, selectedColor]);

    useClickOutside(modalRef, () => {
        handleSave();
        onClose();
    });

    const handleSave = () => {
        // Use priority-aware reordering for task notes, otherwise use standard reordering
        const reorderedContent = noteType === 'task'
            ? reorderCheckboxesWithPriority(content)
            : reorderCheckboxesInContent(content);

        if (title !== note.title || reorderedContent !== note.content || selectedColor !== note.color || noteType !== note.noteType) {
            updateNote(note.id, { title, content: reorderedContent, color: selectedColor, noteType });
        }
    };

    const NOTE_TYPES = [
        { value: null, label: 'Normal Note', icon: '📝' },
        { value: 'today', label: 'Today', icon: '☀️' },
        { value: 'task', label: 'Task List', icon: '✅' },
        { value: 'shopping', label: 'Shopping', icon: '🛒' },
        { value: 'upnext', label: 'Up Next', icon: '🎯' },
    ];

    const handleSetNoteType = (type) => {
        // Check if another note of this type already exists
        if (type !== null) {
            const existingNote = notes.find(n => n.noteType === type && n.id !== note.id && !n.isArchived && !n.isTrashed);
            if (existingNote) {
                alert(`Only one ${NOTE_TYPES.find(t => t.value === type)?.label} note is allowed.`);
                return;
            }
        }
        setNoteType(type);
        setShowNoteTypeMenu(false);
    };

    const handleSaveAndClose = () => {
        handleSave();
        onClose();
    };

    const handlePin = () => {
        note.isPinned ? unpinNote(note.id) : pinNote(note.id);
    };

    const handleArchive = () => {
        handleSave();
        archiveCheckedItems(note.id);
        onClose();
    };

    const handleTrash = () => {
        trashNote(note.id);
        onClose();
    };

    const handleColorChange = (colorName) => {
        setSelectedColor(colorName);
        setShowColorPicker(false);
        updateNote(note.id, { color: colorName });
    };

    // Formatting helpers
    const insertText = (before, after = '') => {
        const textarea = textareaRef.current;
        if (!textarea) {
            setContent(content + before);
            return;
        }
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const selected = content.substring(start, end);
        const newContent = content.substring(0, start) + before + selected + after + content.substring(end);
        setContent(newContent);
        setTimeout(() => {
            textarea.focus();
            textarea.selectionStart = textarea.selectionEnd = start + before.length + selected.length + after.length;
        }, 0);
    };

    const insertBold = () => insertText('**', '**');
    const insertItalic = () => insertText('*', '*');
    const insertBullet = () => insertText('\n- ');
    const insertCheckbox = () => insertText('\n- [ ] ');
    const insertTable = () => insertText('\n| Header 1 | Header 2 |\n|----------|----------|\n| Cell 1   | Cell 2   |\n');
    const insertCode = () => insertText('`', '`');
    const insertQuote = () => insertText('> ');

    const handleContentKeyDown = (e) => {
        const textarea = textareaRef.current;
        if (!textarea) return;

        // Handle Tab for indentation
        if (e.key === 'Tab') {
            const { selectionStart, value } = textarea;
            const currentLineStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
            const currentLine = value.substring(currentLineStart, selectionStart);

            // Check if we're on a list line (bullet or checkbox)
            const listMatch = currentLine.match(/^(\s*)(-\s*(?:\[[ xX]\]\s*)?)/);

            if (listMatch) {
                e.preventDefault();
                const [, currentIndent, listPrefix] = listMatch;

                if (e.shiftKey) {
                    // Shift+Tab: remove one level of indentation (4 spaces)
                    if (currentIndent.length >= 4) {
                        const newLine = currentIndent.slice(4) + listPrefix + currentLine.slice(currentIndent.length + listPrefix.length);
                        const newValue = value.substring(0, currentLineStart) + newLine + value.substring(currentLineStart + currentLine.length);
                        setContent(newValue);
                        setTimeout(() => {
                            textarea.selectionStart = textarea.selectionEnd = selectionStart - 4;
                        }, 0);
                    }
                } else {
                    // Tab: add one level of indentation (4 spaces)
                    const newLine = '    ' + currentLine;
                    const newValue = value.substring(0, currentLineStart) + newLine + value.substring(currentLineStart + currentLine.length);
                    setContent(newValue);
                    setTimeout(() => {
                        textarea.selectionStart = textarea.selectionEnd = selectionStart + 4;
                    }, 0);
                }
                return;
            }
        }

        if (e.key === 'Enter') {
            if (e.shiftKey) {
                // Allow shift+enter to create a new line
                return;
            }

            const { selectionStart, value } = textarea;
            const currentLineStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
            const currentLine = value.substring(currentLineStart, selectionStart);

            // Match indentation + list prefix
            const bulletMatch = currentLine.match(/^(\s*)-\s/);
            const checkboxMatch = currentLine.match(/^(\s*)-\s\[\s*\]\s/);
            const checkedCheckboxMatch = currentLine.match(/^(\s*)-\s\[x\]\s/i);

            let prefix = '';
            let indent = '';
            if (checkedCheckboxMatch) {
                indent = checkedCheckboxMatch[1];
                prefix = indent + '- [ ] ';
            } else if (checkboxMatch) {
                indent = checkboxMatch[1];
                prefix = indent + '- [ ] ';
            } else if (bulletMatch) {
                indent = bulletMatch[1];
                prefix = indent + '- ';
            }

            if (prefix) {
                e.preventDefault();
                // If the current list item is empty, remove it and start a new line
                if (currentLine.trim() === '-' || currentLine.trim() === '- [ ]' || currentLine.trim() === '- [x]') {
                    const newValue = value.substring(0, currentLineStart) + value.substring(selectionStart);
                    setContent(newValue);
                    setTimeout(() => {
                        textarea.selectionStart = textarea.selectionEnd = currentLineStart;
                    }, 0);
                } else {
                    const newValue = value.substring(0, selectionStart) + '\n' + prefix + value.substring(selectionStart);
                    setContent(newValue);
                    setTimeout(() => {
                        textarea.selectionStart = textarea.selectionEnd = selectionStart + 1 + prefix.length;
                    }, 0);
                }
            }
        }
    };

    const getColorHex = (colorName) => {
        const color = NOTE_COLORS.find(c => c.name === colorName);
        return color?.hex || null;
    };

    const colorStyle = selectedColor !== 'default' && getColorHex(selectedColor)
        ? { backgroundColor: getColorHex(selectedColor) }
        : {};

    return (
        <div
            className={styles.overlay}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
        >
            <div className={styles.modal} ref={modalRef} style={colorStyle}>
                <div className={styles.header}>
                    <input
                        type="text"
                        className={styles.titleInput}
                        placeholder="Title"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                    />
                    <div className={styles.noteTypeWrapper}>
                        <button
                            className={styles.taskNoteBtn}
                            onClick={() => setShowNoteTypeMenu(!showNoteTypeMenu)}
                            title="Set note type"
                            style={{ opacity: noteType ? 1 : 0.5 }}
                        >
                            <ListTodo />
                        </button>
                        {showNoteTypeMenu && (
                            <div className={styles.noteTypeMenu}>
                                {NOTE_TYPES.map(type => (
                                    <button
                                        key={type.value || 'normal'}
                                        className={`${styles.noteTypeOption} ${noteType === type.value ? styles.noteTypeSelected : ''}`}
                                        onClick={() => handleSetNoteType(type.value)}
                                    >
                                        <span>{type.icon}</span>
                                        <span>{type.label}</span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    <button
                        className={styles.pinBtn}
                        onClick={handlePin}
                        style={{ opacity: note.isPinned ? 1 : 0.6 }}
                    >
                        <Pin />
                    </button>
                </div>

                {/* Formatting Toolbar */}
                <div className={styles.formatBar}>
                    <button className={styles.formatBtn} onClick={insertBold} title="Bold"><Bold /></button>
                    <button className={styles.formatBtn} onClick={insertItalic} title="Italic"><Italic /></button>
                    <button className={styles.formatBtn} onClick={insertBullet} title="Bullet List"><List /></button>
                    <button className={styles.formatBtn} onClick={insertCheckbox} title="Checkbox"><CheckSquare /></button>
                    <button className={styles.formatBtn} onClick={insertTable} title="Table"><Table /></button>
                    <button className={styles.formatBtn} onClick={insertCode} title="Code"><Code /></button>
                    <button className={styles.formatBtn} onClick={insertQuote} title="Quote"><Quote /></button>
                </div>

                <textarea
                    ref={textareaRef}
                    className={styles.contentInput}
                    placeholder="Take a note... (supports Markdown)"
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    onKeyDown={(e) => {
                        handleContentKeyDown(e);
                    }}
                />

                <div className={styles.footer}>
                    <div className={styles.tools}>
                        <div className={styles.colorPickerWrapper}>
                            <button
                                className={styles.toolBtn}
                                title="Background options"
                                onClick={() => setShowColorPicker(!showColorPicker)}
                            >
                                <Palette />
                            </button>
                            {showColorPicker && (
                                <div className={styles.colorPicker}>
                                    {NOTE_COLORS.map(color => (
                                        <button
                                            key={color.name}
                                            className={`${styles.colorBtn} ${selectedColor === color.name ? styles.colorSelected : ''}`}
                                            style={{
                                                backgroundColor: color.hex || 'transparent',
                                                border: color.name === 'default' ? '2px solid #5f6368' : '2px solid transparent'
                                            }}
                                            onClick={() => handleColorChange(color.name)}
                                            title={color.name}
                                        >
                                            {color.name === 'default' && <Ban size={18} />}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <button className={styles.toolBtn} title="Archive" onClick={handleArchive}><Archive /></button>
                        <button className={styles.toolBtn} title="Delete" onClick={handleTrash}><Trash2 /></button>
                    </div>
                    <button className={styles.saveBtn} onClick={handleSaveAndClose}>Save</button>
                </div>
            </div>
        </div>
    );
}
