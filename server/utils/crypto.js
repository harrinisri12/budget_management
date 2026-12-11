import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const PREFIX = 'enc:v1';

/**
 * Derives a 32-byte AES-256 key from GOOGLE_TOKEN_ENCRYPTION_KEY.
 * Accepts a 64-char hex string, a base64-encoded 32-byte key, or a passphrase
 * (hashed via SHA-256). Fails closed if the env var is missing.
 */
function getEncryptionKey() {
  const raw = String(process.env.GOOGLE_TOKEN_ENCRYPTION_KEY || '').trim();
  if (!raw) {
    throw new Error(
      'Server configuration error: GOOGLE_TOKEN_ENCRYPTION_KEY is not configured.'
    );
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  try {
    const b64 = Buffer.from(raw, 'base64');
    if (b64.length === 32 && b64.toString('base64').replace(/=+$/, '') === raw.replace(/=+$/, '')) {
      return b64;
    }
  } catch {
    // Fall back to SHA-256 derivation
  }

  if (raw.length < 16) {
    throw new Error(
      'Server configuration error: GOOGLE_TOKEN_ENCRYPTION_KEY must be at least 16 characters (recommended: 64-char hex).'
    );
  }

  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function encryptSecret(plaintext) {
  if (!plaintext || typeof plaintext !== 'string') {
    throw new Error('Cannot encrypt an empty secret.');
  }

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${PREFIX}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload) {
  if (!payload || typeof payload !== 'string') {
    throw new Error('Cannot decrypt an empty payload.');
  }

  const parts = payload.split(':');
  if (parts.length !== 5 || `${parts[0]}:${parts[1]}` !== PREFIX) {
    throw new Error('Invalid encrypted secret format.');
  }

  const [, , ivHex, tagHex, cipherHex] = parts;
  const key = getEncryptionKey();
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(tagHex, 'hex');
  const encrypted = Buffer.from(cipherHex, 'hex');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

export function generateSecureToken(byteLength = 32) {
  return crypto.randomBytes(byteLength).toString('hex');
}
