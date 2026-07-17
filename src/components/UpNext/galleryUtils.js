function normalizeText(value) {
    return String(value || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

export function getItemTitle(item) {
    return item?.originalTitle || item?.title || '';
}

export function getGalleryItemKey(category, item) {
    return `${category}-${getItemTitle(item)}-${item?._gallerySortIndex ?? ''}`;
}

export function addGalleryMetadata(item, category, originalTitle, sortIndex, categoryItemIndex = sortIndex, categoryRank = 0) {
    return {
        ...item,
        category: item?.category || category.toLowerCase(),
        originalTitle: item?.originalTitle || originalTitle,
        _gallerySortIndex: sortIndex,
        _galleryCategoryItemIndex: categoryItemIndex,
        _galleryCategoryRank: categoryRank,
    };
}

export function compareByDateAdded(a, b) {
    // Primary key: global document position (_gallerySortIndex).
    // This is a monotonically-increasing counter assigned as the note content
    // is parsed top-to-bottom across ALL categories, so it faithfully reflects
    // the order items appear in the note (newest items at the bottom = highest index).
    const aGlobal = Number.isFinite(a?._gallerySortIndex) ? a._gallerySortIndex : -1;
    const bGlobal = Number.isFinite(b?._gallerySortIndex) ? b._gallerySortIndex : -1;

    if (aGlobal !== bGlobal) {
        return bGlobal - aGlobal;          // descending — highest index (latest) first
    }

    // Tiebreaker: per-category position (only matters if global indices are identical,
    // which shouldn't normally happen).
    const aCat = Number.isFinite(a?._galleryCategoryItemIndex) ? a._galleryCategoryItemIndex : -1;
    const bCat = Number.isFinite(b?._galleryCategoryItemIndex) ? b._galleryCategoryItemIndex : -1;

    if (aCat !== bCat) {
        return bCat - aCat;
    }

    return compareByTitle(a, b);
}

export function compareByTitle(a, b) {
    const titleCompare = getItemTitle(a).localeCompare(getItemTitle(b), undefined, {
        sensitivity: 'base',
        numeric: true,
    });

    if (titleCompare !== 0) {
        return titleCompare;
    }

    const aIndex = Number.isFinite(a?._gallerySortIndex) ? a._gallerySortIndex : 0;
    const bIndex = Number.isFinite(b?._gallerySortIndex) ? b._gallerySortIndex : 0;
    return aIndex - bIndex;
}

export function filterItemsBySearch(items, searchQuery) {
    const terms = normalizeText(searchQuery).split(/\s+/).filter(Boolean);
    if (terms.length === 0) return items;

    return items.filter(item => {
        const searchableText = normalizeText([
            item?.originalTitle,
            item?.title,
            item?.year,
            item?.mediaType,
            item?.category,
            item?.source,
            item?.channel,
            ...(Array.isArray(item?.genres) ? item.genres : []),
        ].filter(Boolean).join(' '));

        return terms.every(term => searchableText.includes(term));
    });
}

export function sortItems(items, sortBy) {
    const sorted = [...items];

    if (sortBy === 'alpha') {
        return sorted.sort(compareByTitle);
    }

    if (sortBy === 'date') {
        return sorted.sort(compareByDateAdded);
    }

    return sorted;
}

/**
 * Detect duplicate titles in a list of gallery items.
 * Returns { count, duplicateTitles } where count is the total number of items
 * that have a duplicate (e.g., 2 copies of "Frieren" → count = 2), and
 * duplicateTitles is a Set of lowercased titles for O(1) filtering.
 */
export function findDuplicates(items) {
    const freq = new Map();
    for (const item of items) {
        const key = getItemTitle(item).toLowerCase();
        if (!key) continue;
        freq.set(key, (freq.get(key) || 0) + 1);
    }
    const duplicateTitles = new Set();
    let count = 0;
    for (const [title, n] of freq) {
        if (n > 1) {
            duplicateTitles.add(title);
            count += n;
        }
    }
    return { count, duplicateTitles };
}
