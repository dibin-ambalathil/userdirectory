import { useState } from 'react';
import { ChatFooter } from './chat/ChatFooter';
import { ChatPage, type RoomEntry } from './chat/ChatPage';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { UserListPage } from './pages/UserListPage';
import { AddUserPage } from './pages/AddUserPage';
import { EditUserPage } from './pages/EditUserPage';
import { LoginPage } from './pages/LoginPage';

export function App(): JSX.Element {
  const [entry, setEntry] = useState<RoomEntry>();
  return (
    <div className="app-shell">
      <Navbar />
      <main className="content-shell">
        <Routes>
          <Route path="/" element={<Navigate to="/users" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/contact" element={
            <section className="page-card">
              <header className="page-header">
                <h1>Contact</h1>
                <p>For help with UserDirectory, contact your organization’s UserDirectory administrator.</p>
              </header>
            </section>
          } />
          <Route path="/chat" element={
            <ProtectedRoute>
              {entry ? <ChatPage key={JSON.stringify([entry.tenantId, entry.displayName, entry.create])} entry={entry} /> : (
                <section className="page-card">
                  <header className="page-header">
                    <h1>Private chat</h1>
                    <p>Choose Home in the footer to open a room.</p>
                  </header>
                </section>
              )}
            </ProtectedRoute>
          } />
          <Route
            path="/users"
            element={
              <ProtectedRoute>
                <UserListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/users/add"
            element={
              <ProtectedRoute>
                <AddUserPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/users/:id/edit"
            element={
              <ProtectedRoute>
                <EditUserPage />
              </ProtectedRoute>
            }
          />
        </Routes>
      </main>
      <ChatFooter onEnter={setEntry} />
    </div>
  );
}
