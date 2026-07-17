import React, { useState, useEffect, useCallback } from 'react';
import styles from './Toast.module.css';

/**
 * Lightweight toast notification.
 *
 * Props:
 *   message  – text to display
 *   type     – 'success' | 'warning'
 *   action   – { label: string, onClick: () => void }  (optional, e.g. "Add Anyway")
 *   duration – auto-dismiss ms (default 2000 for success, 4000 for warning)
 *   onDismiss – called when toast disappears
 */
export default function Toast({ message, type = 'success', action, duration, onDismiss }) {
    const [exiting, setExiting] = useState(false);

    const autoDuration = duration ?? (type === 'warning' ? 4000 : 2000);

    const dismiss = useCallback(() => {
        setExiting(true);
        setTimeout(() => onDismiss?.(), 260); // match slide-out animation
    }, [onDismiss]);

    useEffect(() => {
        const timer = setTimeout(dismiss, autoDuration);
        return () => clearTimeout(timer);
    }, [autoDuration, dismiss]);

    const icon = type === 'success' ? '✓' : '⚠';

    return (
        <div className={styles.toastOverlay}>
            <div className={`${styles.toast} ${styles[type]} ${exiting ? styles.exiting : ''}`}>
                <span className={styles.icon}>{icon}</span>
                <span className={styles.message}>{message}</span>
                {action && (
                    <button
                        className={styles.actionBtn}
                        onClick={() => {
                            action.onClick();
                            dismiss();
                        }}
                    >
                        {action.label}
                    </button>
                )}
            </div>
        </div>
    );
}
