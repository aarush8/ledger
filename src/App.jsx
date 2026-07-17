import React, { useMemo, Suspense, lazy } from 'react';
import { HashRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { NotesProvider, useNotes } from './context/NotesContext';
import { ThemeProvider } from './context/ThemeContext';
import Layout from './components/Layout/Layout';

// Lazy-loaded routes — code-split into separate chunks
const Login = lazy(() => import('./components/Auth/Login'));
const NotesGrid = lazy(() => import('./components/Notes/NotesGrid'));
const UpNextGallery = lazy(() => import('./components/UpNext/UpNextGallery'));
const WatchingGallery = lazy(() => import('./components/UpNext/WatchingGallery'));
const CompletedGallery = lazy(() => import('./components/UpNext/CompletedGallery'));
const EditsFeed = lazy(() => import('./components/EditsFeed/EditsFeed'));
const CalendarPage = lazy(() => import('./components/Calendar/CalendarPage'));
const FavoriteCharacters = lazy(() => import('./components/Characters/FavoriteCharacters'));

// Minimal loading fallback for lazy routes
const RouteFallback = () => (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '50vh', opacity: 0.5 }}>
        Loading…
    </div>
);

// Protected Route Component
function RequireAuth() {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return <div style={{ display: 'flex', justifyContent: 'center', marginTop: 100 }}>Loading...</div>;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <Outlet />;
}

// Pages with memoized filtering
function NotesPage() {
  const { notes } = useNotes();
  const activeNotes = useMemo(
    () => notes.filter(n => !n.isArchived && !n.isTrashed),
    [notes]
  );
  return <NotesGrid notes={activeNotes} showInput={true} />;
}

function ArchivePage() {
  const { notes } = useNotes();
  const archivedNotes = useMemo(
    () => notes.filter(n => n.isArchived && !n.isTrashed),
    [notes]
  );
  return <NotesGrid notes={archivedNotes} showInput={false} />;
}

function TrashPage() {
  const { notes } = useNotes();
  const trashedNotes = useMemo(
    () => notes.filter(n => n.isTrashed),
    [notes]
  );
  return <NotesGrid notes={trashedNotes} showInput={false} />;
}

export default function App() {
  return (
    <HashRouter>
      <ThemeProvider>
        <AuthProvider>
          <NotesProvider>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route path="/login" element={<Login />} />

                <Route element={<RequireAuth />}>
                  <Route path="/" element={<Layout />}>
                    <Route index element={<NotesPage />} />
                    <Route path="archive" element={<ArchivePage />} />
                    <Route path="trash" element={<TrashPage />} />
                    <Route path="upnext" element={<UpNextGallery />} />
                    <Route path="watching" element={<WatchingGallery />} />
                    <Route path="completed" element={<CompletedGallery />} />
                    <Route path="edits" element={<EditsFeed />} />
                    <Route path="calendar" element={<CalendarPage />} />
                    <Route path="characters" element={<FavoriteCharacters />} />

                    <Route path="labels" element={<div style={{ padding: 20, textAlign: 'center' }}>Label editing pending</div>} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Route>
                </Route>
              </Routes>
            </Suspense>
          </NotesProvider>
        </AuthProvider>
      </ThemeProvider>
    </HashRouter>
  );
}
