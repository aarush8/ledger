import React from 'react';
import { Archive, Trash2, Trash, Lightbulb, Pencil } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { MdLightbulbOutline, MdOutlineArchive, MdOutlineDelete, MdEdit } from 'react-icons/md';
import SyncIndicator from './SyncIndicator';
import styles from './Sidebar.module.css';

export default function Sidebar({ isOpen, onNavigate }) {
    const navItems = [
        { name: 'Notes', path: '/', icon: <Lightbulb /> },
        { name: 'Edit labels', path: '/labels', icon: <Pencil /> },
        { name: 'Archive', path: '/archive', icon: <Archive /> },
        { name: 'Trash', path: '/trash', icon: <Trash2 /> },
    ];

    return (
        <aside className={`${styles.sidebar} ${isOpen ? styles.open : ''}`}>
            <div className={styles.navItems}>
                {navItems.map((item) => (
                    <NavLink
                        key={item.name}
                        to={item.path}
                        className={({ isActive }) => `${styles.item} ${isActive ? styles.active : ''}`}
                        onClick={onNavigate}
                    >
                        <span className={styles.icon}>{item.icon}</span>
                        <span className={styles.label}>{item.name}</span>
                    </NavLink>
                ))}
            </div>
            <div className={styles.footer}>
                <SyncIndicator />
            </div>
        </aside>
    );
}
