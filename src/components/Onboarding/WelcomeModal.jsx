import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { firebaseService } from '../../services/firebaseService';
import styles from './WelcomeModal.module.css';

export default function WelcomeModal() {
    const { user, userProfile, refreshUserProfile } = useAuth();
    const [visible, setVisible] = useState(false);
    const [step, setStep] = useState(0);

    useEffect(() => {
        // Show the modal only when the account-level flag says onboarding isn't done
        if (userProfile && userProfile.onboardingComplete === false) {
            const timer = setTimeout(() => setVisible(true), 600);
            return () => clearTimeout(timer);
        }
    }, [userProfile]);

    const dismiss = async () => {
        setVisible(false);
        if (user) {
            try {
                await firebaseService.updateUserProfile(user.uid, { onboardingComplete: true });
                await refreshUserProfile();
            } catch (e) {
                console.error('[WelcomeModal] Failed to mark onboarding complete:', e);
            }
        }
    };

    if (!visible) return null;

    const steps = [
        {
            icon: '👋',
            title: 'Welcome to Ledger',
            body: (
                <>
                    <p>Your personal space for notes, tasks, and tracking what you're watching, playing, and reading.</p>
                    <p className={styles.subtle}>We've set up a few things to get you started.</p>
                </>
            ),
        },
        {
            icon: '📝',
            title: 'Notes & Tasks',
            body: (
                <ul className={styles.featureList}>
                    <li>
                        <span className={styles.featureIcon}>📋</span>
                        <div>
                            <strong>Notes</strong> — your main workspace. Jot down anything with markdown, checklists, and formatting.
                        </div>
                    </li>
                    <li>
                        <span className={styles.featureIcon}>✅</span>
                        <div>
                            <strong>Task List</strong> — a special note for to-dos with priorities (A/B/C) and categories.
                        </div>
                    </li>
                    <li>
                        <span className={styles.featureIcon}>🛒</span>
                        <div>
                            <strong>Shopping List</strong> — quick checkbox list for groceries and errands.
                        </div>
                    </li>
                </ul>
            ),
        },
        {
            icon: '🎯',
            title: 'Media Tracking',
            body: (
                <ul className={styles.featureList}>
                    <li>
                        <span className={styles.featureIcon}>📺</span>
                        <div>
                            <strong>Up Next</strong> — track anime, movies, shows, games, and books you want to consume. We'll auto-fetch cover art!
                        </div>
                    </li>
                    <li>
                        <span className={styles.featureIcon}>✅</span>
                        <div>
                            <strong>Completed</strong> — move finished items here to build your personal gallery.
                        </div>
                    </li>
                </ul>
            ),
        },
        {
            icon: '⚡',
            title: 'Quick Add',
            body: (
                <>
                    <p>Tap the <span className={styles.fabDemo}>+</span> button in the bottom-right corner to quickly add tasks, media items, or completed entries — no need to navigate away.</p>
                    <p className={styles.subtle}>Use the sidebar icons on the left to switch between Notes, Up Next, Completed, Archive, and Trash.</p>
                </>
            ),
        },
    ];

    const currentStep = steps[step];
    const isLast = step === steps.length - 1;

    return (
        <>
            <div className={styles.backdrop} onClick={dismiss} />
            <div className={styles.modal}>
                <div className={styles.icon}>{currentStep.icon}</div>
                <h2 className={styles.title}>{currentStep.title}</h2>
                <div className={styles.body}>{currentStep.body}</div>

                {/* Progress dots */}
                <div className={styles.dots}>
                    {steps.map((_, i) => (
                        <button
                            key={i}
                            className={`${styles.dot} ${i === step ? styles.dotActive : ''}`}
                            onClick={() => setStep(i)}
                            aria-label={`Step ${i + 1}`}
                        />
                    ))}
                </div>

                <div className={styles.actions}>
                    {step > 0 && (
                        <button className={styles.backBtn} onClick={() => setStep(step - 1)}>
                            Back
                        </button>
                    )}
                    {!isLast ? (
                        <button className={styles.nextBtn} onClick={() => setStep(step + 1)}>
                            Next
                        </button>
                    ) : (
                        <button className={styles.nextBtn} onClick={dismiss}>
                            Get Started 🚀
                        </button>
                    )}
                </div>

                <button className={styles.skipBtn} onClick={dismiss}>
                    Skip
                </button>
            </div>
        </>
    );
}
