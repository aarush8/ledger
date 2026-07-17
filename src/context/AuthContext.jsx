import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { firebaseService } from '../services/firebaseService';

const AuthContext = createContext();

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [userProfile, setUserProfile] = useState(null);

    // Fetch the user profile from Firestore. If the doc doesn't exist yet
    // (pre-existing account from before profiles were introduced), create one
    // with onboarding already marked complete so existing users aren't bothered.
    const fetchOrCreateProfile = useCallback(async (uid) => {
        let profile = await firebaseService.getUserProfile(uid);
        if (!profile) {
            // Existing user without a profile doc — treat as fully onboarded
            await firebaseService.createUserProfile(uid, {
                onboardingComplete: true,
                notesSeeded: true,
            });
            profile = await firebaseService.getUserProfile(uid);
        }
        setUserProfile(profile);
        return profile;
    }, []);

    // Public helper so components can re-read the profile after updating it
    const refreshUserProfile = useCallback(async () => {
        if (!user) return;
        const profile = await firebaseService.getUserProfile(user.uid);
        setUserProfile(profile);
    }, [user]);

    useEffect(() => {
        // Check if user was previously authenticated (session persistence)
        const wasAuthenticated = localStorage.getItem('memos_authenticated') === 'true';

        // Listen to Firebase auth state changes
        const unsubscribe = firebaseService.onAuthStateChanged((firebaseUser) => {
            if (firebaseUser && wasAuthenticated) {
                setUser(firebaseUser);
                setIsAuthenticated(true);
                // Fetch account-level profile (non-blocking for initial render)
                fetchOrCreateProfile(firebaseUser.uid);
            } else if (!firebaseUser && wasAuthenticated) {
                localStorage.removeItem('memos_authenticated');
                setIsAuthenticated(false);
                setUserProfile(null);
                setLoading(false);
                return;
            }
            setLoading(false);
        });

        return () => unsubscribe();
    }, [fetchOrCreateProfile]);

    const login = async (email, password) => {
        setLoading(true);
        setError(null);

        if (!email || !password) {
            setError('Please enter your email and password');
            setLoading(false);
            return false;
        }

        try {
            const firebaseUser = await firebaseService.signIn(email, password);
            setUser(firebaseUser);
            setIsAuthenticated(true);
            localStorage.setItem('memos_authenticated', 'true');
            await fetchOrCreateProfile(firebaseUser.uid);
            return true;
        } catch (err) {
            console.error('Firebase sign in failed:', err);
            setError('Authentication failed');
            return false;
        } finally {
            setLoading(false);
        }
    };

    const signup = async (email, password) => {
        setLoading(true);
        setError(null);

        if (!email || !password) {
            setError('Please enter your email and a password');
            setLoading(false);
            return false;
        }
        if (password.length < 6) {
            setError('Password should be at least 6 characters');
            setLoading(false);
            return false;
        }

        try {
            const firebaseUser = await firebaseService.signUp(email, password);
            setUser(firebaseUser);
            setIsAuthenticated(true);
            localStorage.setItem('memos_authenticated', 'true');
            // Brand new account — create profile with onboarding flags unset
            await firebaseService.createUserProfile(firebaseUser.uid);
            const profile = await firebaseService.getUserProfile(firebaseUser.uid);
            setUserProfile(profile);
            return true;
        } catch (err) {
            console.error('Firebase sign up failed:', err);
            if (err.code === 'auth/email-already-in-use') {
                setError('An account with this email already exists.');
            } else {
                setError('Registration failed. Try again.');
            }
            return false;
        } finally {
            setLoading(false);
        }
    };

    const logout = async () => {
        try {
            await firebaseService.signOut();
        } catch (err) {
            console.error('Sign out error:', err);
        }
        setUser(null);
        setIsAuthenticated(false);
        setUserProfile(null);
        localStorage.removeItem('memos_authenticated');
    };

    const authContextValue = React.useMemo(() => ({
        user,
        isAuthenticated,
        login,
        signup,
        logout,
        loading,
        error,
        userProfile,
        refreshUserProfile,
    }), [user, isAuthenticated, loading, error, userProfile, fetchOrCreateProfile, refreshUserProfile]);

    return (
        <AuthContext.Provider value={authContextValue}>
            {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
