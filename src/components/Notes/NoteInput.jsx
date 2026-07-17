import React, { useState, useRef } from 'react';
import { MoreVertical, Palette, Pin, Ban, Bold, Italic, List, CheckSquare, Table, Code, Quote, Image } from 'lucide-react';

import styles from './NoteInput.module.css';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useNotes } from '../../context/NotesContext';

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

export default function NoteInput() {
    const [expanded, setExpanded] = useState(false);
    const [title, setTitle] = useState('');
    const [content, setContent] = useState('');
    const [showFormatMenu, setShowFormatMenu] = useState(false);
    const [showColorPicker, setShowColorPicker] = useState(false);
    const [selectedColor, setSelectedColor] = useState('default');
    const { addNote } = useNotes();
    const containerRef = useRef(null);
    const textareaRef = useRef(null);
    const fileInputRef = useRef(null);

    const close = () => {
        if (expanded) {
            if (title.trim() || content.trim()) {
                addNote({
                    title,
                    content,
                    isPinned: false,
                    isArchived: false,
                    color: selectedColor
                });
            }
            resetForm();
        }
    };

    const cancel = () => {
        resetForm();
    };

    const resetForm = () => {
        setExpanded(false);
        setTitle('');
        setContent('');
        setShowFormatMenu(false);
        setShowColorPicker(false);
        setSelectedColor('default');
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            cancel();
        }
    };

    useClickOutside(containerRef, close);

    // Insert text at cursor position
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
        setShowFormatMenu(false);
    };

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

    const handleImageUpload = (e) => {
        const file = e.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (event) => {
                const imageMarkdown = `![${file.name}](${event.target.result})`;
                insertText(imageMarkdown);
            };
            reader.readAsDataURL(file);
        }
    };

    const getColorHex = (colorName) => {
        const color = NOTE_COLORS.find(c => c.name === colorName);
        return color?.hex || null;
    };

    const containerStyle = selectedColor !== 'default'
        ? { backgroundColor: getColorHex(selectedColor) }
        : {};

    return (
        <div className={styles.container} ref={containerRef} style={containerStyle}>
            {!expanded ? (
                <div className={styles.collapsed} onClick={() => setExpanded(true)}>
                    <input type="text" placeholder="Take a note..." className={styles.placeholderParams} readOnly />
                </div>
            ) : (
                <div className={styles.expanded}>
                    <div className={styles.titleRow}>
                        <input
                            type="text"
                            placeholder="Title"
                            className={styles.titleInput}
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            onKeyDown={handleKeyDown}
                        />
                        <button className={styles.iconBtn} title="Pin note"><Pin /></button>
                    </div>
                    <textarea
                        ref={textareaRef}
                        placeholder="Take a note..."
                        className={styles.contentInput}
                        value={content}
                        onChange={(e) => setContent(e.target.value)}
                        onKeyDown={(e) => {
                            handleKeyDown(e);
                            handleContentKeyDown(e);
                        }}
                        autoFocus
                        rows={1}
                        onInput={(e) => {
                            e.target.style.height = 'auto';
                            e.target.style.height = e.target.scrollHeight + 'px';
                        }}
                    />
                    <div className={styles.footer}>
                        <div className={styles.tools}>
                            <div className={styles.colorPickerWrapper}>
                                <button
                                    className={styles.iconBtn}
                                    title="Background options"
                                    onClick={() => { setShowColorPicker(!showColorPicker); setShowFormatMenu(false); }}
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
                                                onClick={() => { setSelectedColor(color.name); setShowColorPicker(false); }}
                                                title={color.name}
                                            >
                                                {color.name === 'default' && <Ban size={18} />}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <input
                                type="file"
                                ref={fileInputRef}
                                accept="image/*"
                                style={{ display: 'none' }}
                                onChange={handleImageUpload}
                            />
                            <button className={styles.iconBtn} title="Add image" onClick={() => fileInputRef.current?.click()}>
                                <Image />
                            </button>
                            <div className={styles.formatMenuWrapper}>
                                <button
                                    className={styles.iconBtn}
                                    title="Formatting"
                                    onClick={() => { setShowFormatMenu(!showFormatMenu); setShowColorPicker(false); }}
                                >
                                    <MoreVertical />
                                </button>
                                {showFormatMenu && (
                                    <div className={styles.formatMenu}>
                                        <button onClick={() => insertText('**', '**')} title="Bold"><Bold /></button>
                                        <button onClick={() => insertText('*', '*')} title="Italic"><Italic /></button>
                                        <button onClick={() => insertText('\n- ')} title="Bullet List"><List /></button>
                                        <button onClick={() => insertText('\n- [ ] ')} title="Checkbox"><CheckSquare /></button>
                                        <button onClick={() => insertText('\n| Col 1 | Col 2 |\n|-------|-------|\n| A | B |\n')} title="Table"><Table /></button>
                                        <button onClick={() => insertText('`', '`')} title="Code"><Code /></button>
                                        <button onClick={() => insertText('\n> ')} title="Quote"><Quote /></button>
                                    </div>
                                )}
                            </div>
                        </div>
                        <button className={styles.closeBtn} onClick={close}>Save</button>
                    </div>
                </div>
            )}
        </div>
    );
}
