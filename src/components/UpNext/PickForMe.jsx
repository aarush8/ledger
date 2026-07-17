import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Shuffle, X } from 'lucide-react';
import styles from './PickForMe.module.css';

const SPIN_DURATION = 2000; // ms
const TICK_INTERVAL_START = 60; // ms - fast at start
const TICK_INTERVAL_END = 300; // ms - slow at end

export default function PickForMe({ allItems }) {
    const [isSpinning, setIsSpinning] = useState(false);
    const [currentItem, setCurrentItem] = useState(null);
    const [finalPick, setFinalPick] = useState(null);
    const [showOverlay, setShowOverlay] = useState(false);
    const spinTimer = useRef(null);
    const startTime = useRef(0);

    // Flatten all items into a single pool
    const itemPool = allItems.filter(item => item.title && item.coverUrl);

    const stopSpin = useCallback(() => {
        if (spinTimer.current) {
            clearTimeout(spinTimer.current);
            spinTimer.current = null;
        }
    }, []);

    const spin = useCallback(() => {
        if (itemPool.length < 2) {
            // Not enough items to randomize
            if (itemPool.length === 1) {
                setFinalPick(itemPool[0]);
                setShowOverlay(true);
            }
            return;
        }

        setIsSpinning(true);
        setFinalPick(null);
        setShowOverlay(true);
        startTime.current = Date.now();

        // Pick the final winner upfront
        const winnerIndex = Math.floor(Math.random() * itemPool.length);
        const winner = itemPool[winnerIndex];

        const tick = () => {
            const elapsed = Date.now() - startTime.current;
            const progress = Math.min(elapsed / SPIN_DURATION, 1);

            if (progress >= 1) {
                // Done — show the winner
                setCurrentItem(winner);
                setIsSpinning(false);
                setFinalPick(winner);
                return;
            }

            // Pick a random item (not the winner until the end)
            let randomItem;
            do {
                randomItem = itemPool[Math.floor(Math.random() * itemPool.length)];
            } while (randomItem === winner && progress < 0.9);

            setCurrentItem(randomItem);

            // Ease-out: interval gets slower as we approach the end
            const interval = TICK_INTERVAL_START + (TICK_INTERVAL_END - TICK_INTERVAL_START) * (progress * progress);
            spinTimer.current = setTimeout(tick, interval);
        };

        tick();
    }, [itemPool]);

    // Cleanup on unmount
    useEffect(() => {
        return () => stopSpin();
    }, [stopSpin]);

    const handleClose = () => {
        stopSpin();
        setShowOverlay(false);
        setIsSpinning(false);
        setCurrentItem(null);
        setFinalPick(null);
    };

    if (itemPool.length === 0) return null;

    return (
        <>
            <button
                className={styles.pickButton}
                onClick={spin}
                title="Pick a random item for me!"
            >
                <Shuffle size={18} />
                <span>Pick for me</span>
            </button>

            {showOverlay && (
                <div className={styles.overlay} onClick={handleClose}>
                    <div className={styles.modal} onClick={e => e.stopPropagation()}>
                        <button className={styles.closeBtn} onClick={handleClose}>
                            <X size={20} />
                        </button>

                        <div className={styles.slotContainer}>
                            {currentItem && (
                                <div
                                    className={`${styles.slotCard} ${finalPick ? styles.winner : styles.spinning}`}
                                    key={currentItem.title}
                                >
                                    {currentItem.coverUrl ? (
                                        <img
                                            src={currentItem.coverUrl}
                                            alt={currentItem.title}
                                            className={styles.coverImage}
                                        />
                                    ) : (
                                        <div className={styles.coverPlaceholder}>🎬</div>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className={styles.itemInfo}>
                            {finalPick ? (
                                <>
                                    <h2 className={styles.itemTitle}>{finalPick.title}</h2>
                                    {finalPick.year && <span className={styles.itemYear}>{finalPick.year}</span>}
                                    <p className={styles.verdict}>You're watching this next!</p>
                                </>
                            ) : (
                                <h2 className={styles.itemTitle}>
                                    {currentItem?.title || 'Picking...'}
                                </h2>
                            )}
                        </div>

                        {finalPick && (
                            <button className={styles.rerollBtn} onClick={spin}>
                                <Shuffle size={16} />
                                <span>Try again</span>
                            </button>
                        )}
                    </div>
                </div>
            )}
        </>
    );
}
