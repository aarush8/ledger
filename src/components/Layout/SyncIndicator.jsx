import React from 'react';
import { Upload, Cloud, UploadCloud } from 'lucide-react';
import { MdCloudDone, MdCloudUpload, MdCloudOff } from 'react-icons/md';
import { useNotes } from '../../context/NotesContext';
import styles from './SyncIndicator.module.css';

export default function SyncIndicator({ compact = false, className = '' }) {
    const { saving, loading } = useNotes();

    let status = 'synced';
    let icon = <Cloud />;
    let label = 'Synced';

    if (loading) {
        status = 'loading';
        icon = <UploadCloud />;
        label = 'Loading...';
    } else if (saving) {
        status = 'saving';
        icon = <UploadCloud />;
        label = 'Syncing...';
    }

    return (
        <div className={`${styles.container} ${styles[status]} ${compact ? styles.compact : ''} ${className}`}>
            <span className={styles.icon}>{icon}</span>
            {!compact && <span className={styles.label}>{label}</span>}
        </div>
    );
}
