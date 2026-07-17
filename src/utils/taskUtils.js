// helpers for parsing and editing task notes

// pulls ## headers out of note content to get category names
export function parseCategories(content) {
    if (!content) return [];

    const headerRegex = /^#{1,6}\s+(.+)$/gm;
    const categories = [];
    let match;

    while ((match = headerRegex.exec(content)) !== null) {
        const category = match[1].trim();
        if (category) {
            categories.push(category);
        }
    }

    return categories;
}

// checks for (A), (B), or (C) at the start of the task text
export function parsePriority(taskText) {
    const priorityRegex = /^\s*\(([ABC])\)\s*/i;
    const match = taskText.match(priorityRegex);

    if (match) {
        return {
            priority: match[1].toUpperCase(),
            text: taskText.replace(priorityRegex, '').trim()
        };
    }

    return { priority: null, text: taskText.trim() };
}

// A=1, B=2, C=3, no priority=4
function getPriorityValue(priority) {
    const values = { 'A': 1, 'B': 2, 'C': 3 };
    return values[priority] || 4;
}

// unchecked items first, then sorted A > B > C > none within each group
export function sortTasksByPriority(tasks) {
    return [...tasks].sort((a, b) => {
        // First: unchecked before checked
        if (a.checked !== b.checked) {
            return a.checked ? 1 : -1;
        }
        // Then: sort by priority (A before B before C before none)
        return getPriorityValue(a.priority) - getPriorityValue(b.priority);
    });
}

// inserts a new task under the given category header, creating the header if it doesn't exist
export function insertTask(content, category, taskText, priority, options = {}) {
    const { useCheckbox = true, insertAtTop = true } = options;
    const priorityMarker = priority ? `(${priority}) ` : '';
    const prefix = useCheckbox ? '- [ ] ' : '- ';
    const newTask = `${prefix}${priorityMarker}${taskText}`;

    // If category is 'All' or empty, add with ## All header if needed
    if (!category || category === 'All') {
        const lines = content.split('\n');

        // Check if a header for "All" already exists
        const allHeaderIndex = lines.findIndex(line => /^#{1,6}\s+All\s*$/i.test(line));

        if (allHeaderIndex !== -1) {
            if (insertAtTop) {
                // Insert right after the header
                lines.splice(allHeaderIndex + 1, 0, newTask);
            } else {
                // Find the end of this section (stop at next blank line or header)
                let insertIndex = allHeaderIndex + 1;
                for (let i = allHeaderIndex + 1; i < lines.length; i++) {
                    const trimmed = lines[i].trim();
                    if (/^#{1,6}\s+/.test(trimmed) || !trimmed) {
                        insertIndex = i;
                        break;
                    }
                    insertIndex = i + 1;
                }
                lines.splice(insertIndex, 0, newTask);
            }
        } else {
            // Add ## All at the top, then the task
            lines.unshift('## All', newTask, '');
        }

        return lines.join('\n');
    }

    // Find the category header
    const lines = content.split('\n');
    const headerRegex = new RegExp(`^#{1,6}\\s+${escapeRegex(category)}\\s*$`, 'i');

    for (let i = 0; i < lines.length; i++) {
        if (headerRegex.test(lines[i])) {
            if (insertAtTop) {
                // Insert right after the header
                lines.splice(i + 1, 0, newTask);
            } else {
                // Find the end of this section (next header or end of content items)
                let insertIndex = i + 1;
                for (let j = i + 1; j < lines.length; j++) {
                    if (/^#{1,6}\s+/.test(lines[j])) {
                        insertIndex = j;
                        break;
                    }
                    // Only advance past non-empty lines (don't go past blank separators)
                    if (lines[j].trim()) {
                        insertIndex = j + 1;
                    } else {
                        // Hit a blank line — insert before it
                        insertIndex = j;
                        break;
                    }
                }
                lines.splice(insertIndex, 0, newTask);
            }
            return lines.join('\n');
        }
    }

    // Category not found, add it at the end
    if (lines.length > 0 && lines[lines.length - 1].trim() !== '') {
        lines.push('');
    }
    lines.push(`## ${category}`, newTask);
    return lines.join('\n');
}

function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// sorts all checkbox blocks in the content by priority, with checked items at the bottom
export function reorderCheckboxesWithPriority(content) {
    const lines = content.split('\n');
    const result = [];

    const checkboxRegex = /^(\s*)-\s*\[([ xX])\]\s*(.*)$/;
    const priorityRegex = /^\(([ABC])\)\s*/i;

    let currentList = [];
    let inCheckboxList = false;

    const flushList = () => {
        if (currentList.length > 0) {
            // Parse priority for each item
            const itemsWithPriority = currentList.map(item => {
                const priorityMatch = item.text.match(priorityRegex);
                return {
                    ...item,
                    priority: priorityMatch ? priorityMatch[1].toUpperCase() : null
                };
            });

            // Sort: unchecked first, then by priority
            const sorted = sortTasksByPriority(itemsWithPriority);

            sorted.forEach(item => result.push(item.originalLine));
            currentList = [];
        }
        inCheckboxList = false;
    };

    for (const line of lines) {
        const match = line.match(checkboxRegex);

        if (match) {
            const [, indent, checkState, text] = match;
            const isChecked = checkState.toLowerCase() === 'x';
            currentList.push({
                originalLine: line,
                checked: isChecked,
                indent,
                text
            });
            inCheckboxList = true;
        } else {
            if (inCheckboxList) {
                flushList();
            }
            result.push(line);
        }
    }

    flushList();

    return result.join('\n');
}
