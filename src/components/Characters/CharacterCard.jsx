import React, { useRef, useState, useCallback, useEffect, memo } from 'react';
import styles from './CharacterCard.module.css';

// Detect touch/low-end device — no 3D tilt on these
const canTilt =
    typeof window !== 'undefined' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches;

const MAX_TILT = 8; // degrees
const SPRING_MS = 380;

const PLACEHOLDER = 'data:image/svg+xml,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480" viewBox="0 0 320 480">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#3b1f6b;stop-opacity:1"/>
      <stop offset="100%" style="stop-color:#7c3aed;stop-opacity:1"/>
    </linearGradient>
  </defs>
  <rect width="320" height="480" fill="url(#g)" rx="16"/>
  <text x="160" y="240" text-anchor="middle" fill="rgba(255,255,255,0.3)" font-family="sans-serif" font-size="80">?</text>
</svg>
`);

// Source badge label
const SOURCE_LABELS = {
    jikan: 'Anime · MAL',
    anilist: 'Anime · AL',
    tmdb_person: 'Film / TV',
    tmdb_cast: 'Film / TV',
    tvmaze: 'TV',
    tvmaze_cast: 'TV',
    web: 'Web',
    not_found: null,
    error: null,
};

const CharacterCard = memo(({
    name,
    imageUrl,
    fromMedia,
    source,
    isDragging,
    onRemove,
    dragHandleProps,
}) => {
    const cardRef = useRef(null);
    const frameRef = useRef(null);
    const [imgLoaded, setImgLoaded] = useState(false);
    const [imgError, setImgError] = useState(false);

    // 3D tilt state — only matters on capable devices
    const tiltRef = useRef({ rx: 0, ry: 0, mx: 50, my: 50, active: false });
    const [, forceUpdate] = useState(0); // used to trigger holo update

    const applyTilt = useCallback((rx, ry, mx, my) => {
        if (!cardRef.current) return;
        const card = cardRef.current;
        const inner = card.querySelector(`.${styles.cardInner}`);
        const bgLayer = card.querySelector(`.${styles.bgLayer}`);
        const charLayer = card.querySelector(`.${styles.charLayer}`);
        const holo = card.querySelector(`.${styles.holoOverlay}`);

        if (!inner) return;

        // Core 3D rotation
        inner.style.transition = 'none';
        inner.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg) scale3d(1.02,1.02,1.02)`;

        // Parallax layers at different rates
        const bx = ry * 0.3;
        const by = -rx * 0.3;

        if (bgLayer) bgLayer.style.transform = `translate(${bx}px, ${by}px) scale(1.04)`;
        if (charLayer) charLayer.style.transform = `translate(0px, 0px) scale(1)`;

        // Holo sheen: gradient centered at pointer position
        if (holo) {
            const hue = ((rx + ry) * 6 + 200) % 360;
            const shine = Math.sqrt(rx * rx + ry * ry) / MAX_TILT;
            holo.style.background = `
                radial-gradient(
                    ellipse at ${mx}% ${my}%,
                    hsla(${hue}, 100%, 80%, ${0.18 + shine * 0.22}) 0%,
                    hsla(${(hue + 60) % 360}, 100%, 70%, ${0.08 + shine * 0.1}) 40%,
                    hsla(${(hue + 150) % 360}, 80%, 60%, 0.0) 80%
                ),
                linear-gradient(
                    ${135 + ry * 2}deg,
                    hsla(${(hue + 40) % 360}, 100%, 90%, ${0.04 + shine * 0.06}) 0%,
                    transparent 60%
                )
            `;
            holo.style.opacity = String(0.4 + shine * 0.6);
        }
    }, []);

    const springBack = useCallback(() => {
        if (!cardRef.current) return;
        const inner = cardRef.current.querySelector(`.${styles.cardInner}`);
        const bgLayer = cardRef.current.querySelector(`.${styles.bgLayer}`);
        const charLayer = cardRef.current.querySelector(`.${styles.charLayer}`);
        const holo = cardRef.current.querySelector(`.${styles.holoOverlay}`);

        const ease = `${SPRING_MS}ms cubic-bezier(.23,1,.32,1)`;
        if (inner) { inner.style.transition = `transform ${ease}`; inner.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1,1,1)'; }
        if (bgLayer) { bgLayer.style.transition = `transform ${ease}`; bgLayer.style.transform = 'translate(0,0) scale(1)'; }
        if (charLayer) { charLayer.style.transition = `transform ${ease}`; charLayer.style.transform = 'translate(0,0) scale(1)'; }
        if (holo) { holo.style.transition = `opacity ${ease}`; holo.style.opacity = '0'; }
    }, []);

    const handlePointerMove = useCallback((e) => {
        if (!canTilt || !cardRef.current) return;
        const rect = cardRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const mx = (x / rect.width) * 100;
        const my = (y / rect.height) * 100;
        const ry = ((x / rect.width) - 0.5) * 2 * MAX_TILT;
        const rx = -((y / rect.height) - 0.5) * 2 * MAX_TILT;

        cancelAnimationFrame(frameRef.current);
        frameRef.current = requestAnimationFrame(() => applyTilt(rx, ry, mx, my));
    }, [applyTilt]);

    const handlePointerLeave = useCallback(() => {
        cancelAnimationFrame(frameRef.current);
        springBack();
    }, [springBack]);

    useEffect(() => {
        return () => cancelAnimationFrame(frameRef.current);
    }, []);

    const displaySrc = imageUrl && !imgError ? imageUrl : PLACEHOLDER;
    const sourceLabel = SOURCE_LABELS[source] ?? null;

    return (
        <div
            ref={cardRef}
            className={`${styles.cardScene} ${isDragging ? styles.dragging : ''}`}
            onPointerMove={canTilt ? handlePointerMove : undefined}
            onPointerLeave={canTilt ? handlePointerLeave : undefined}
            {...dragHandleProps}
        >
            <div className={styles.cardInner}>
                {/* Background layer — slow parallax */}
                <div className={styles.bgLayer}>
                    <img
                        src={displaySrc}
                        alt=""
                        aria-hidden="true"
                        className={styles.bgImg}
                        draggable={false}
                    />
                </div>

                {/* Character portrait — main image, medium parallax */}
                <div className={styles.charLayer}>
                    {!imgLoaded && !imgError && <div className={styles.skeleton} />}
                    <img
                        src={displaySrc}
                        alt={name}
                        className={`${styles.charImg} ${imgLoaded ? styles.imgVisible : ''}`}
                        onLoad={() => setImgLoaded(true)}
                        onError={() => { setImgError(true); setImgLoaded(true); }}
                        loading="lazy"
                        draggable={false}
                    />
                </div>

                {/* Holographic foil overlay */}
                <div className={`${styles.holoOverlay} ${canTilt ? styles.holoTilt : styles.holoShimmer}`} />

                {/* Card chrome border */}
                <div className={styles.cardChrome} />

                {/* Remove button */}
                {onRemove && (
                    <button
                        className={styles.removeBtn}
                        onPointerDown={(e) => { e.stopPropagation(); }}
                        onClick={(e) => { e.stopPropagation(); onRemove(name); }}
                        title="Remove character"
                    >
                        ✕
                    </button>
                )}
            </div>

            {/* Info below card */}
            <div className={styles.cardInfo}>
                <span className={styles.charName}>{name}</span>
                {fromMedia && <span className={styles.charMedia}>{fromMedia}</span>}
                {sourceLabel && <span className={styles.sourceTag}>{sourceLabel}</span>}
            </div>
        </div>
    );
});

CharacterCard.displayName = 'CharacterCard';
export default CharacterCard;
