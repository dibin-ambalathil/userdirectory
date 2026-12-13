export interface Envelope {
  nonce: string;
  ciphertext: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const verificationText = 'UserDirectory room key v1';
const legacyRoomId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const legacyKey = /^[a-f0-9]{64}$/i;
const passphraseVerification = 'verify-passphrase-v2';

function encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function decode(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

export async function resolveRoomId(tenantId: string): Promise<string> {
  if (legacyRoomId.test(tenantId)) {
    return tenantId.toLowerCase();
  }

  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(
    JSON.stringify(['userdirectory-tenant-id-v1', tenantId])
  ));
  const bytes = new Uint8Array(digest, 0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

async function importLegacyKey(value: string): Promise<CryptoKey> {
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  try {
    return await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } finally {
    bytes.fill(0);
  }
}

async function deriveRoomKey(passphrase: string, roomId: string, nonce: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const input = encoder.encode(passphrase);
  try {
    const material = await crypto.subtle.importKey('raw', input, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey({
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations: 600_000,
      // The verification nonce is random per room and travels with the existing envelope.
      salt: encoder.encode(JSON.stringify(['userdirectory-room-passphrase-v2', roomId, encode(nonce)]))
    }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  } finally {
    input.fill(0);
  }
}

export async function createRoomVerification(passphrase: string, roomId: string): Promise<Envelope> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveRoomKey(passphrase, roomId, nonce);
  return seal(key, roomId, passphraseVerification, verificationText, nonce);
}

export async function unlockRoomKey(passphrase: string, roomId: string, verification: Envelope): Promise<CryptoKey | undefined> {
  const key = await deriveRoomKey(passphrase, roomId, decode(verification.nonce));
  const text = await decrypt(key, roomId, passphraseVerification, verification).catch(() => undefined);
  if (text === verificationText) return key;
  if (!legacyKey.test(passphrase.trim())) return undefined;

  // Earlier rooms accepted a raw 256-bit key in hexadecimal.
  const oldKey = await importLegacyKey(passphrase.trim());
  const oldText = await decrypt(oldKey, roomId, 'verify', verification).catch(() => undefined);
  return oldText === verificationText ? oldKey : undefined;
}

function parameters(nonce: Uint8Array<ArrayBuffer>, roomId: string, purpose: string): AesGcmParams {
  return {
    name: 'AES-GCM',
    iv: nonce,
    additionalData: encoder.encode(JSON.stringify(['userdirectory-chat-v1', roomId, purpose]))
  };
}

async function seal(key: CryptoKey, roomId: string, purpose: string, text: string, nonce: Uint8Array<ArrayBuffer>): Promise<Envelope> {
  const ciphertext = await crypto.subtle.encrypt(parameters(nonce, roomId, purpose), key, encoder.encode(text));
  return { nonce: encode(nonce), ciphertext: encode(new Uint8Array(ciphertext)) };
}

export function encrypt(key: CryptoKey, roomId: string, purpose: string, text: string): Promise<Envelope> {
  return seal(key, roomId, purpose, text, crypto.getRandomValues(new Uint8Array(12)));
}

export async function decrypt(key: CryptoKey, roomId: string, purpose: string, payload: Envelope): Promise<string> {
  const plaintext = await crypto.subtle.decrypt(
    parameters(decode(payload.nonce), roomId, purpose), key, decode(payload.ciphertext)
  );
  return decoder.decode(plaintext);
}
