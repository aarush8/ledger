import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import styles from './Login.module.css';

export default function Login() {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [isRegistering, setIsRegistering] = useState(false);
    const [localError, setLocalError] = useState('');
    const { login, signup, isAuthenticated, loading, error } = useAuth();
    const navigate = useNavigate();

    useEffect(() => {
        if (isAuthenticated) {
            navigate('/');
        }
    }, [isAuthenticated, navigate]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLocalError('');

        const success = isRegistering
            ? await signup(email, password)
            : await login(email, password);

        if (!success) {
            setLocalError(error || (isRegistering ? 'Registration failed' : 'Login failed'));
        }
    };

    return (
        <div className={styles.container}>
            <div className={styles.card}>
                <h1>Ledger</h1>
                <form onSubmit={handleSubmit} className={styles.form}>
                    <input
                        type="email"
                        placeholder="Email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className={styles.input}
                        disabled={loading}
                    />
                    <input
                        type="password"
                        placeholder="Password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className={styles.input}
                        autoFocus
                        disabled={loading}
                    />
                    <button type="submit" disabled={!email || !password || loading} className={styles.button}>
                        {loading ? 'Processing...' : (isRegistering ? 'Create Account' : 'Unlock')}
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            setIsRegistering(!isRegistering);
                            setLocalError('');
                        }}
                        className={styles.toggleButton}
                        disabled={loading}
                    >
                        {isRegistering ? 'Already have an account? Sign In' : 'Need an account? Sign Up'}
                    </button>
                </form>
                {(localError || error) && <p className={styles.error}>{localError || error}</p>}
            </div>
        </div>
    );
}
