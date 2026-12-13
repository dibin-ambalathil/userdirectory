import { FormEvent, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthState } from '../auth/useAuthState';
import type { RoomEntry } from './ChatPage';

export function ChatFooter({ onEnter }: { onEnter: (entry: RoomEntry) => void }): JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const [create, setCreate] = useState(false);
  const [tenantId, setTenantId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const { isAuthenticated, isLoading } = useAuthState();
  const navigate = useNavigate();

  function open(): void {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    setCreate(false);
    setTenantId('');
    setDisplayName('');
    dialog.current?.showModal();
  }

  function continueToKey(event: FormEvent): void {
    event.preventDefault();
    if (!tenantId.trim() || !displayName.trim()) return;
    dialog.current?.close();
    onEnter({ tenantId: tenantId.trim().normalize('NFC'), displayName: displayName.trim(), create });
    navigate('/chat');
  }

  return (
    <footer className="site-footer">
      <nav aria-label="Footer">
        <button type="button" onClick={open} disabled={isLoading}>Home</button>
        <span aria-hidden="true"> | </span>
        <Link to="/contact">Contact</Link>
      </nav>
      <dialog ref={dialog} className="chat-dialog" aria-labelledby="room-dialog-title">
        <h2 id="room-dialog-title">{create ? 'Create a chat room' : 'Join a chat room'}</h2>
        {!window.isSecureContext || !window.crypto?.subtle ? (
          <>
            <p>Open this app over HTTPS to use encrypted chat.</p>
            <button className="secondary-button" type="button" onClick={() => dialog.current?.close()}>Close</button>
          </>
        ) : (
          <form className="form-grid" onSubmit={continueToKey}>
            <label>
              Tenant ID
              <input value={tenantId} onChange={event => setTenantId(event.target.value)}
                autoCapitalize="none" autoComplete="off" required spellCheck={false} />
            </label>
            <label>
              Display name
              <input value={displayName} onChange={event => setDisplayName(event.target.value)}
                maxLength={60} autoComplete="off" required />
            </label>
            <div className="chat-actions">
              <button className="primary-button" disabled={!tenantId.trim() || !displayName.trim()}>Continue</button>
              <button className="secondary-button" type="button" onClick={() => dialog.current?.close()}>Cancel</button>
            </div>
            <button className="chat-mode" type="button" onClick={() => setCreate(!create)}>
              {create ? 'Join an existing room' : 'Create a new room'}
            </button>
          </form>
        )}
      </dialog>
    </footer>
  );
}
