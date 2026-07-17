import React from 'react';
import styles from './DuplicateBadge.module.css';

/**
 * Subtle duplicate indicator shown inside the search bar.
 * Renders nothing when count is 0.
 *
 * Props:
 *   count    – number of duplicate items in the current view
 *   active   – whether the "show duplicates only" filter is on
 *   onClick  – toggle the filter
 */
export default function DuplicateBadge({ count, active, onClick }) {
    if (count === 0 && !active) return null;

    return (
        <button
            className={`${styles.badge} ${active ? styles.active : ''}`}
            onClick={(e) => { e.stopPropagation(); onClick(); }}
            title={active ? 'Clear duplicate filter' : `${count} duplicate${count !== 1 ? 's' : ''} found — click to filter`}
        >
            <span className={styles.text}>
                {count} dupe{count !== 1 ? 's' : ''}
            </span>
            {active && <span className={styles.dismiss}>✕</span>}
        </button>
    );
}
