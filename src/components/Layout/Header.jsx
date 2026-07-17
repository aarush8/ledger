import React, { useState } from 'react';
import { Menu, Search, RefreshCw } from 'lucide-react';
import { MdMenu, MdSearch, MdRefresh } from 'react-icons/md';
import styles from './Header.module.css';
import { useAuth } from '../../context/AuthContext';

export default function Header({ toggleSidebar }) {
    const { user, logout } = useAuth();
    const [search, setSearch] = useState('');

    return (
        <header className={styles.header}>
            <div className={styles.left}>
                <button onClick={toggleSidebar} className={styles.menuBtn} title="Main Menu">
                    <Menu />
                </button>
                <div className={styles.brand}>
                    <span className={styles.title}>Ledger</span>
                </div>
            </div>

            <div className={styles.search}>
                <Search className={styles.searchIcon} />
                <input
                    type="text"
                    placeholder="Search"
                    className={styles.searchInput}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
            </div>

            <div className={styles.right}>
                <button className={styles.iconBtn} onClick={() => window.location.reload()} title="Refresh"><RefreshCw /></button>
                <div className={styles.avatar} title={user?.login ? `Logged in as ${user.login}` : 'User'} onClick={logout} style={{ cursor: 'pointer' }}>
                    {user?.avatar_url ? <img src={user.avatar_url} alt="User" style={{ width: 32, height: 32, borderRadius: '50%' }} /> : (user?.login?.[0]?.toUpperCase() || 'U')}
                </div>
            </div>
        </header>
    );
}
