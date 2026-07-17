import React from 'react';
import { Outlet } from 'react-router-dom';
import IconBar from './IconBar';
import QuickAddFAB from '../QuickAdd/QuickAddFAB';
import WelcomeModal from '../Onboarding/WelcomeModal';
import styles from './Layout.module.css';

export default function Layout() {
    return (
        <div className={styles.layout}>
            <IconBar />
            <main className={styles.main}>
                <Outlet />
            </main>
            <QuickAddFAB />
            <WelcomeModal />
        </div>
    );
}
