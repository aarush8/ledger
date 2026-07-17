import {
    collection,
    doc,
    getDoc,
    setDoc,
    updateDoc,
    deleteDoc,
    getDocs,
    writeBatch,
    onSnapshot,
    query,
    where,
    serverTimestamp,
    Timestamp
} from 'firebase/firestore';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { db, auth } from './firebaseConfig';

const NOTES_COLLECTION = 'notes';

export const firebaseService = {
    // auth
    async signIn(email, password) {
        try {
            const userCredential = await signInWithEmailAndPassword(auth, email, password);
            console.log('[FirebaseService] Signed in');
            return userCredential.user;
        } catch (error) {
            console.error('[FirebaseService] Sign in failed:', error);
            throw error;
        }
    },

    // Sign up with email and password
    async signUp(email, password) {
        try {
            const { createUserWithEmailAndPassword } = await import('firebase/auth');
            const userCredential = await createUserWithEmailAndPassword(auth, email, password);
            console.log('[FirebaseService] Signed up');
            return userCredential.user;
        } catch (error) {
            console.error('[FirebaseService] Sign up failed:', error);
            throw error;
        }
    },

    // Sign out
    async signOut() {
        try {
            await auth.signOut();
            console.log('[FirebaseService] Signed out');
        } catch (error) {
            console.error('[FirebaseService] Sign out failed:', error);
            throw error;
        }
    },

    // Get current auth state
    onAuthStateChanged(callback) {
        return auth.onAuthStateChanged(callback);
    },

    // Subscribe to notes - real-time sync
    subscribeToNotes(callback, onError) {
        if (!auth.currentUser) return () => { };
        const notesRef = collection(db, NOTES_COLLECTION);
        const q = query(notesRef, where('userId', '==', auth.currentUser.uid));

        return onSnapshot(q,
            (snapshot) => {
                const notes = snapshot.docs.map(doc => {
                    const data = doc.data();
                    return {
                        id: doc.id,
                        title: data.title || '',
                        content: data.content || '',
                        isPinned: data.isPinned || false,
                        isArchived: data.isArchived || false,
                        isTrashed: data.isTrashed || false,
                        isDeleted: data.isDeleted || false,
                        noteType: data.noteType || null,
                        hideCompleted: data.hideCompleted || false,
                        color: data.color || 'default',
                        labels: data.labels || [],
                        position: typeof data.position === 'number' ? data.position : null,
                        createdAt: data.createdAt instanceof Timestamp
                            ? data.createdAt.toMillis()
                            : data.createdAt || Date.now(),
                        updatedAt: data.updatedAt instanceof Timestamp
                            ? data.updatedAt.toMillis()
                            : data.updatedAt || Date.now()
                    };
                });

                // Migrate notes that don't have a position yet
                const needsMigration = notes.filter(n => n.position === null);
                if (needsMigration.length > 0) {
                    // Assign positions: notes with existing positions keep them,
                    // notes without get appended after, ordered by createdAt desc
                    const withPos = notes.filter(n => n.position !== null);
                    const maxPos = withPos.length > 0 ? Math.max(...withPos.map(n => n.position)) : -1;
                    const needsSorted = [...needsMigration].sort((a, b) => b.createdAt - a.createdAt);
                    const batch = writeBatch(db);
                    needsSorted.forEach((n, i) => {
                        const pos = maxPos + 1 + i;
                        const noteRef = doc(db, NOTES_COLLECTION, n.id);
                        batch.update(noteRef, { position: pos });
                        n.position = pos;
                    });
                    batch.commit().catch(err =>
                        console.error('[FirebaseService] Position migration failed:', err)
                    );
                }

                // Sort by position ascending client-side
                notes.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));


                callback(notes);
            },
            (error) => {
                console.error('[FirebaseService] Subscription error:', error);
                if (onError) onError(error);
            }
        );
    },

    // Add a new note
    async addNote(note) {
        try {
            const noteRef = doc(collection(db, NOTES_COLLECTION));
            const noteData = {
                title: note.title || '',
                content: note.content || '',
                isPinned: note.isPinned || false,
                isArchived: note.isArchived || false,
                isTrashed: note.isTrashed || false,
                isDeleted: note.isDeleted || false,
                noteType: note.noteType || null,
                hideCompleted: note.hideCompleted || false,
                color: note.color || 'default',
                labels: note.labels || [],
                position: typeof note.position === 'number' ? note.position : 0,
                userId: auth.currentUser.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            };

            await setDoc(noteRef, noteData);

            return noteRef.id;
        } catch (error) {
            console.error('[FirebaseService] Add note failed:', error);
            throw error;
        }
    },

    // Update an existing note
    async updateNote(noteId, updates) {
        try {
            const noteRef = doc(db, NOTES_COLLECTION, noteId);
            const updateData = {
                ...updates,
                updatedAt: serverTimestamp()
            };

            // Remove undefined fields
            Object.keys(updateData).forEach(key => {
                if (updateData[key] === undefined) {
                    delete updateData[key];
                }
            });

            await updateDoc(noteRef, updateData);

        } catch (error) {
            console.error('[FirebaseService] Update note failed:', error);
            throw error;
        }
    },

    // Find a single archived note by exact title (live query, not stale cache)
    async findArchivedNoteByTitle(title) {
        try {
            const notesRef = collection(db, NOTES_COLLECTION);
            const q = query(
                notesRef,
                where('title', '==', title),
                where('isArchived', '==', true),
                where('isTrashed', '==', false),
                where('userId', '==', auth.currentUser.uid)
            );
            const snapshot = await getDocs(q);
            if (snapshot.empty) return null;
            const d = snapshot.docs[0];
            const data = d.data();
            return {
                id: d.id,
                title: data.title || '',
                content: data.content || '',
            };
        } catch (error) {
            console.error('[FirebaseService] findArchivedNoteByTitle failed:', error);
            return null;
        }
    },

    // Auto-migrate legacy notes to the current user
    async claimLegacyNotes() {
        try {
            if (!auth.currentUser) return;
            const notesRef = collection(db, NOTES_COLLECTION);

            // Fetch all notes (if security rules allow) and claim unassigned ones
            const snapshot = await getDocs(notesRef);
            const batch = writeBatch(db);
            let count = 0;

            snapshot.docs.forEach(d => {
                const data = d.data();
                if (!data.userId) {
                    batch.update(d.ref, { userId: auth.currentUser.uid });
                    count++;
                }
            });

            if (count > 0) {
                await batch.commit();

            }
        } catch (error) {
            console.error('[FirebaseService] claimLegacyNotes failed:', error);
        }
    },

    // Batch-update positions for reordering notes
    async batchUpdatePositions(notePositions) {
        // notePositions: [{ id: string, position: number }, ...]
        try {
            const batch = writeBatch(db);
            for (const { id, position } of notePositions) {
                const noteRef = doc(db, NOTES_COLLECTION, id);
                batch.update(noteRef, { position });
            }
            await batch.commit();

        } catch (error) {
            console.error('[FirebaseService] Batch position update failed:', error);
            throw error;
        }
    },

    // Delete a note permanently
    async deleteNote(noteId) {
        try {
            const noteRef = doc(db, NOTES_COLLECTION, noteId);
            await deleteDoc(noteRef);

        } catch (error) {
            console.error('[FirebaseService] Delete note failed:', error);
            throw error;
        }
    },

    // user profile (account-level settings / onboarding state)

    // Get user profile from Firestore  (returns null if it doesn't exist yet)
    async getUserProfile(uid) {
        try {
            const profileRef = doc(db, 'users', uid);
            const snap = await getDoc(profileRef);
            if (snap.exists()) {
                return snap.data();
            }
            return null;
        } catch (error) {
            console.error('[FirebaseService] getUserProfile failed:', error);
            return null;
        }
    },

    // Create a user profile document (called once at signup)
    async createUserProfile(uid, data = {}) {
        try {
            const profileRef = doc(db, 'users', uid);
            await setDoc(profileRef, {
                onboardingComplete: false,
                notesSeeded: false,
                createdAt: serverTimestamp(),
                ...data,
            });

        } catch (error) {
            console.error('[FirebaseService] createUserProfile failed:', error);
            throw error;
        }
    },

    // Update fields on the user profile (e.g. mark onboarding done)
    async updateUserProfile(uid, updates) {
        try {
            const profileRef = doc(db, 'users', uid);
            await updateDoc(profileRef, updates);

        } catch (error) {
            console.error('[FirebaseService] updateUserProfile failed:', error);
            throw error;
        }
    },

    // media ratings

    // set or clear a rating for a completed media item
    // rating: 2=⭐, 1=😊, 0=😐, -1=😞, null=unrated
    async setMediaRating(category, title, rating) {
        if (!auth.currentUser) return;
        const safeTitle = encodeURIComponent(title);
        const docId = `${auth.currentUser.uid}_${category}_${safeTitle}`;
        const ratingRef = doc(db, 'mediaRatings', docId);

        try {
            if (rating === null || rating === undefined) {
                await deleteDoc(ratingRef);

            } else {
                await setDoc(ratingRef, {
                    userId: auth.currentUser.uid,
                    category,
                    title,
                    rating,
                    updatedAt: serverTimestamp()
                });
                console.log('[FirebaseService] Media rating set:', category, title, rating);
            }
        } catch (error) {
            console.error('[FirebaseService] setMediaRating failed:', error);
            throw error;
        }
    },

    /**
     * Subscribe to all media ratings for the current user (real-time).
     * Callback receives a Map-like object: { "category::title": rating }
     */
    subscribeToMediaRatings(callback, onError) {
        if (!auth.currentUser) return () => {};
        const ratingsRef = collection(db, 'mediaRatings');
        const q = query(ratingsRef, where('userId', '==', auth.currentUser.uid));

        return onSnapshot(q,
            (snapshot) => {
                const ratings = {};
                snapshot.docs.forEach(d => {
                    const data = d.data();
                    const key = `${data.category}::${data.title}`;
                    ratings[key] = data.rating;
                });
                console.log('[FirebaseService] Media ratings updated:', Object.keys(ratings).length);
                callback(ratings);
            },
            (error) => {
                console.error('[FirebaseService] Media ratings subscription error:', error);
                if (onError) onError(error);
            }
        );
    },

    /**
     * Delete a specific media rating.
     */
    async deleteMediaRating(category, title) {
        if (!auth.currentUser) return;
        const safeTitle = encodeURIComponent(title);
        const docId = `${auth.currentUser.uid}_${category}_${safeTitle}`;
        const ratingRef = doc(db, 'mediaRatings', docId);
        try {
            await deleteDoc(ratingRef);
            console.log('[FirebaseService] Media rating deleted:', category, title);
        } catch (error) {
            console.error('[FirebaseService] deleteMediaRating failed:', error);
        }
    },

    // episode progress tracking────

    // save current episode for a watching item
    async setMediaProgress(category, title, episode, totalEpisodes = null) {
        if (!auth.currentUser) return;
        const safeTitle = encodeURIComponent(title);
        const docId = `${auth.currentUser.uid}_${category}_${safeTitle}`;
        const progressRef = doc(db, 'mediaProgress', docId);

        try {
            const data = {
                userId: auth.currentUser.uid,
                category,
                title,
                episode,
                updatedAt: serverTimestamp()
            };
            if (totalEpisodes !== null && totalEpisodes !== undefined) {
                data.totalEpisodes = totalEpisodes;
            }
            await setDoc(progressRef, data, { merge: true });

        } catch (error) {
            console.error('[FirebaseService] setMediaProgress failed:', error);
            throw error;
        }
    },

    // real-time subscription for episode progress
    subscribeToMediaProgress(callback, onError) {
        if (!auth.currentUser) return () => {};
        const progressRef = collection(db, 'mediaProgress');
        const q = query(progressRef, where('userId', '==', auth.currentUser.uid));

        return onSnapshot(q,
            (snapshot) => {
                const progress = {};
                snapshot.docs.forEach(d => {
                    const data = d.data();
                    const key = `${data.category}::${data.title}`;
                    progress[key] = {
                        episode: data.episode || 0,
                        totalEpisodes: data.totalEpisodes || null
                    };
                });

                callback(progress);
            },
            (error) => {
                console.error('[FirebaseService] Media progress subscription error:', error);
                if (onError) onError(error);
            }
        );
    },


    async deleteMediaProgress(category, title) {
        if (!auth.currentUser) return;
        const safeTitle = encodeURIComponent(title);
        const docId = `${auth.currentUser.uid}_${category}_${safeTitle}`;
        const progressRef = doc(db, 'mediaProgress', docId);
        try {
            await deleteDoc(progressRef);

        } catch (error) {
            console.error('[FirebaseService] deleteMediaProgress failed:', error);
        }
    },

    // custom drag-and-drop sort order

    // persist the reordered title list for a category
    async setMediaOrder(category, orderedTitles) {
        if (!auth.currentUser) return;
        const docId = `${auth.currentUser.uid}_${category}`;
        const orderRef = doc(db, 'mediaOrder', docId);

        try {
            await setDoc(orderRef, {
                userId: auth.currentUser.uid,
                category,
                orderedTitles,
                updatedAt: serverTimestamp()
            });

        } catch (error) {
            console.error('[FirebaseService] setMediaOrder failed:', error);
            throw error;
        }
    },

    // real-time subscription for sort order
    subscribeToMediaOrder(callback, onError) {
        if (!auth.currentUser) return () => {};
        const orderRef = collection(db, 'mediaOrder');
        const q = query(orderRef, where('userId', '==', auth.currentUser.uid));

        return onSnapshot(q,
            (snapshot) => {
                const order = {};
                snapshot.docs.forEach(d => {
                    const data = d.data();
                    order[data.category] = data.orderedTitles || [];
                });

                callback(order);
            },
            (error) => {
                console.error('[FirebaseService] Media order subscription error:', error);
                if (onError) onError(error);
            }
        );
    }
};
