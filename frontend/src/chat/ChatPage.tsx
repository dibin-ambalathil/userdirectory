import { FormEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { httpClient } from '../api/httpClient';
import { useAuthState } from '../auth/useAuthState';
import { createRoomVerification, decrypt, encrypt, resolveRoomId, unlockRoomKey, type Envelope } from './roomCrypto';

export interface RoomEntry {
  tenantId: string;
  displayName: string;
  create: boolean;
}

interface EncryptedMessage {
  id: number;
  clientId: string;
  payload: Envelope;
  sentAtUtc: string;
}

interface ChatMessage {
  id: number;
  sentAtUtc: string;
  displayName: string;
  text: string;
}

export function ChatPage({ entry }: { entry: RoomEntry }): JSX.Element {
  const [unlocked, setUnlocked] = useState<{ key: CryptoKey; roomId: string }>();
  const [secret, setSecret] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function unlock(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const roomId = await resolveRoomId(entry.tenantId);
      if (entry.create) {
        const verification = await createRoomVerification(secret, roomId);
        await httpClient.post('/api/chat/create', { roomId, verification });
      }
      const { data } = await httpClient.post<Envelope>('/api/chat/join', { roomId });
      const key = await unlockRoomKey(secret, roomId, data);
      if (!key) {
        setError('This passphrase could not unlock the room. Check what you entered and try again.');
        return;
      }

      setSecret('');
      setUnlocked({ key, roomId });
    } catch (problem) {
      const failure = problem as { response?: { status?: number } };
      setError(failure.response?.status === 409
        ? 'That Tenant ID is already in use. Join the existing room or choose a different ID.'
        : 'Could not open the room. Check the Tenant ID and your connection, then try again.');
    } finally {
      setBusy(false);
    }
  }

  if (unlocked) {
    return <Conversation entry={entry} roomId={unlocked.roomId} roomKey={unlocked.key} onLeave={() => navigate('/users')} />;
  }

  return (
    <section className="page-card chat-unlock">
      <header className="page-header">
        <h1>{entry.create ? 'Set a room passphrase' : 'Unlock chat'}</h1>
        <p>{entry.create
          ? 'Choose several unrelated words you can remember. Share the passphrase separately from the Tenant ID.'
          : 'Enter the passphrase or original room key exactly as it was shared with you.'}</p>
      </header>
      {window.isSecureContext && window.crypto?.subtle ? (
        <form className="form-grid" onSubmit={unlock} autoComplete="off">
          <label>
            Encryption passphrase
            <input type={visible ? 'text' : 'password'} value={secret} autoComplete="off"
              onChange={event => setSecret(event.target.value)} spellCheck={false}
              autoCapitalize="none" required disabled={busy} />
          </label>
          <div className="chat-actions">
            <button className="secondary-button" type="button" onClick={() => setVisible(!visible)}>
              {visible ? 'Hide passphrase' : 'Show passphrase'}
            </button>
          </div>
          {error && <p className="chat-error" role="alert">{error}</p>}
          <div className="chat-actions">
            <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Opening…' : 'Open chat'}</button>
            <button className="secondary-button" type="button" onClick={() => navigate('/users')}>Cancel</button>
          </div>
        </form>
      ) : <p role="alert">Open this app over HTTPS to use encrypted chat.</p>}
    </section>
  );
}

function Conversation({ entry, roomId, roomKey, onLeave }: {
  entry: RoomEntry;
  roomId: string;
  roomKey: CryptoKey;
  onLeave: () => void;
}): JSX.Element {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState('Connecting…');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [unreadable, setUnreadable] = useState(false);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [accessIssue, setAccessIssue] = useState<'sign-in' | 'forbidden'>();
  const after = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const pending = useRef<{ text: string; clientId: string; payload: Envelope }>();
  const { tenantId, displayName } = entry;
  const { logout } = useAuthState();

  useEffect(() => {
    const controller = new AbortController();

    async function follow(): Promise<void> {
      let wait = false;
      // A proxy or network can interrupt held requests while short requests still work.
      let useLongPolling = true;
      while (!controller.signal.aborted) {
        try {
          const { data }: { data: EncryptedMessage[] } = await httpClient.post<EncryptedMessage[]>('/api/chat/messages',
            { roomId, after: after.current, wait }, { signal: controller.signal, timeout: wait ? 25000 : 10000 });
          const decoded = await Promise.all(data.map(async (message): Promise<ChatMessage | null> => {
            try {
              const payload: unknown = JSON.parse(await decrypt(roomKey, roomId, message.clientId, message.payload));
              if (!payload || typeof payload !== 'object' ||
                !('displayName' in payload) || typeof payload.displayName !== 'string' ||
                !('text' in payload) || typeof payload.text !== 'string') {
                return null;
              }
              return { id: message.id, sentAtUtc: message.sentAtUtc, displayName: payload.displayName, text: payload.text };
            } catch {
              return null;
            }
          }));
          if (controller.signal.aborted) return;
          setStatus('Connected');
          if (data.length) {
            after.current = data[data.length - 1].id;
            const readable = decoded.filter((message): message is ChatMessage => message !== null);
            if (readable.length !== data.length) setUnreadable(true);
            setMessages(previous => [...previous, ...readable]);
          }
          wait = useLongPolling && data.length < 50;
          if (!useLongPolling && data.length < 50) {
            await new Promise(resolve => window.setTimeout(resolve, 2000));
          }
        } catch (problem) {
          if (controller.signal.aborted) return;
          const failure = problem as { response?: { status?: number } };
          if (failure.response?.status === 401) {
            setStatus('Your sign-in expired.');
            setAccessIssue('sign-in');
            return;
          }
          if (failure.response?.status === 403) {
            setStatus('Room access is unavailable.');
            setAccessIssue('forbidden');
            return;
          }
          if (wait) useLongPolling = false;
          wait = false;
          setStatus('Reconnecting…');
          await new Promise(resolve => window.setTimeout(resolve, 1500));
        }
      }
    }

    void follow();
    return () => controller.abort();
  }, [roomId, roomKey, reconnectAttempt]);

  function reconnect(): void {
    setAccessIssue(undefined);
    setStatus('Connecting…');
    setReconnectAttempt(attempt => attempt + 1);
  }

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);

  async function send(event: FormEvent): Promise<void> {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError('');
    try {
      if (pending.current?.text !== text) {
        const clientId = crypto.randomUUID();
        const payload = await encrypt(roomKey, roomId, clientId, JSON.stringify({ displayName, text }));
        pending.current = { text, clientId, payload };
      }
      const { clientId, payload } = pending.current;
      await httpClient.post('/api/chat/send', { roomId, clientId, payload });
      pending.current = undefined;
      setDraft('');
    } catch {
      setError('Message could not be confirmed. Select Send to retry.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="page-card chat-room">
      <header className="chat-room-header">
        <div>
          <h1>Private chat</h1>
          <p className="chat-tenant">Tenant ID <code>{tenantId}</code></p>
          <p role="status">{status}</p>
        </div>
        <div className="chat-actions">
          {accessIssue === 'sign-in' ? (
            <button className="secondary-button" type="button" onClick={logout}>Sign in again</button>
          ) : status !== 'Connected' && (
            <button className="secondary-button" type="button" onClick={reconnect}>Reconnect now</button>
          )}
          <button className="secondary-button" type="button" onClick={onLeave}>Leave chat</button>
        </div>
      </header>
      <div className="chat-history" ref={list} role="log" aria-label="Chat history" tabIndex={0}>
        {messages.length === 0 && <p className="chat-empty">Messages will appear here.</p>}
        {messages.map(message => (
          <article className="chat-message" key={message.id}>
            <div>
              <strong>{message.displayName}</strong>
              <time dateTime={message.sentAtUtc}>{new Date(message.sentAtUtc).toLocaleString()}</time>
            </div>
            <p>{message.text}</p>
          </article>
        ))}
      </div>
      {unreadable && <p className="chat-error" role="status">Some messages could not be decrypted.</p>}
      <form className="form-grid" onSubmit={send}>
        <label>
          Message
          <textarea value={draft} maxLength={2000} rows={2} disabled={sending}
            onChange={event => setDraft(event.target.value)} />
        </label>
        {error && <p className="chat-error" role="alert">{error}</p>}
        <div><button className="primary-button" disabled={sending || !draft.trim() || status !== 'Connected'}>
          {sending ? 'Sending…' : 'Send'}
        </button></div>
      </form>
    </section>
  );
}
