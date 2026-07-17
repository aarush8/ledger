/**
 * Date utilities
 * handles date parsing and relative time labels for task notes
 */

// matches M/D/YYYY and MM/DD/YYYY in content
const DATE_REGEX = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g;

// returns a human-friendly string like "today", "tomorrow", "in 2 days", "3 days ago"
function getRelativeTimeLabel(targetDate, now = new Date()) {
    const target = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const diffMs = target - today;
    const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return 'today';
    if (diffDays === 1) return 'tomorrow';
    if (diffDays === -1) return 'yesterday';
    if (diffDays > 1) return `in ${diffDays} days`;
    return `${Math.abs(diffDays)} days ago`;
}

// Array of weekday names for parsing
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// matches dates with optional parens: 3/20, (3/20/2026), Monday, today, tomorrow, etc.
const DATE_WITH_PARENS_REGEX = /\(?\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b\)?|\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow)\b/gi;

function getCalculatedDateForRelativeString(relativeString, referenceDate = new Date()) {
    const s = relativeString.toLowerCase();
    const nextDate = new Date(referenceDate);

    if (s === 'today') return nextDate;
    if (s === 'tomorrow') {
        nextDate.setDate(nextDate.getDate() + 1);
        return nextDate;
    }

    const targetDayIndex = WEEKDAYS.indexOf(s);
    if (targetDayIndex === -1) return nextDate;

    const currentDayIndex = referenceDate.getDay();
    let daysUntilNext = targetDayIndex - currentDayIndex;

    // "Monday" always means next Monday unless it's Monday today
    if (daysUntilNext < 0) {
        daysUntilNext += 7;
    }

    nextDate.setDate(referenceDate.getDate() + daysUntilNext);
    return nextDate;
}

// replaces dates in markdown with styled link annotations that the ReactMarkdown renderer
// can intercept and render as colored "in 2 days" labels
export function annotateDatesInContent(content) {
    if (!content) return content;

    return content.replace(DATE_WITH_PARENS_REGEX, (fullMatch, month, day, year, relativeWord) => {
        let dateObj;
        const now = new Date();

        if (relativeWord) {
            dateObj = getCalculatedDateForRelativeString(relativeWord, now);
        } else {
            const m = parseInt(month, 10);
            const d = parseInt(day, 10);
            const y = year ? parseInt(year, 10) : now.getFullYear();
            dateObj = new Date(y, m - 1, d);

            // Validate the date (month/day didn't overflow)
            if (dateObj.getFullYear() !== y || dateObj.getMonth() !== m - 1 || dateObj.getDate() !== d) {
                return fullMatch;
            }
        }

        const label = getRelativeTimeLabel(dateObj, now);
        const urlLabel = label.replace(/\s+/g, '-');

        // We return just the label as the link text, completely replacing the original date text
        return `[${label}](#date:${urlLabel})`;
    });
}

// returns true if the text contains a date that's due today
export function isTaskForToday(text) {
    if (!text) return false;

    let foundToday = false;
    // create a non-global regex so we can just match it without keeping state on lastIndex
    const regex = new RegExp(DATE_WITH_PARENS_REGEX.source, DATE_WITH_PARENS_REGEX.flags);

    let match;
    while ((match = regex.exec(text)) !== null) {
        let dateObj;
        const now = new Date();

        if (match[4]) {
            dateObj = getCalculatedDateForRelativeString(match[4], now);
        } else {
            const m = parseInt(match[1], 10);
            const d = parseInt(match[2], 10);
            const y = match[3] ? parseInt(match[3], 10) : now.getFullYear();
            dateObj = new Date(y, m - 1, d);

            if (dateObj.getFullYear() !== y || dateObj.getMonth() !== m - 1 || dateObj.getDate() !== d) {
                continue;
            }
        }

        const target = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const diffMs = target - today;
        const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

        if (diffDays === 0) {
            foundToday = true;
            break;
        }
    }

    return foundToday;
}
