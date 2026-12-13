import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { httpClient } from '../api/httpClient';
import { ChatPage } from './ChatPage';
import { decrypt } from './roomCrypto';

jest.mock('../api/httpClient', () => ({ httpClient: { post: jest.fn() } }));
jest.mock('./roomCrypto', () => ({
  resolveRoomId: jest.fn().mockResolvedValue('room'),
  unlockRoomKey: jest.fn().mockResolvedValue({}),
  decrypt: jest.fn()
}));

test('fetches missed messages from the last cursor when a long poll fails', async () => {
  const previousCrypto = window.crypto;
  Object.defineProperty(window, 'crypto', { configurable: true, value: { subtle: {} } });
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  const post = jest.mocked(httpClient.post);
  const message = (id: number) => ({
    id, clientId: String(id), sentAtUtc: '2026-12-13T00:00:00Z', payload: {}
  });
  post.mockResolvedValueOnce({ data: {} })
    .mockResolvedValueOnce({ data: [message(1)] })
    .mockRejectedValueOnce(new Error('Connection lost'))
    .mockResolvedValueOnce({ data: [message(2)] });
  jest.mocked(decrypt).mockResolvedValueOnce('{"displayName":"First","text":"Before disconnect"}')
    .mockResolvedValueOnce('{"displayName":"Second","text":"While disconnected"}');
  try {
    render(
      <MemoryRouter>
        <ChatPage entry={{ tenantId: 'room', displayName: 'Reader', create: false }} />
      </MemoryRouter>
    );
    fireEvent.change(screen.getByLabelText('Encryption passphrase'), { target: { value: 'shared phrase' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open chat' }));
    await screen.findByText('Before disconnect');
    expect(await screen.findByRole('button', { name: 'Reconnect now' })).toBeEnabled();
    await screen.findByText('While disconnected', {}, { timeout: 3000 });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Connected'));
    expect(post).toHaveBeenNthCalledWith(3, '/api/chat/messages',
      { roomId: 'room', after: 1, wait: true }, expect.anything());
    expect(post).toHaveBeenNthCalledWith(4, '/api/chat/messages',
      { roomId: 'room', after: 1, wait: false }, expect.anything());
    expect(screen.getAllByText('Before disconnect')).toHaveLength(1);
  } finally {
    Object.defineProperty(window, 'crypto', { configurable: true, value: previousCrypto });
  }
});
