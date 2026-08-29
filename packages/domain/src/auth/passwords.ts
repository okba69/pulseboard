import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const HASH_ALGORITHM = 'scrypt';
const HASH_VERSION = 'v1';
const SALT_BYTES = 16;
const DERIVED_KEY_BYTES = 64;
export const MAX_PASSWORD_LENGTH = 256;

// N=2^17, r=8, p=1 follows a memory-hard scrypt profile suitable for
// password storage. It uses about 128 MiB per derivation; the explicit
// maxmem leaves headroom for Node's scrypt implementation.
const SCRYPT_OPTIONS = {
  N: 2 ** 17,
  r: 8,
  p: 1,
  maxmem: 256 * 1024 * 1024,
} as const;

const BASE64URL_FIELD = /^[A-Za-z0-9_-]+$/;

type ParsedHash = {
  salt: Buffer;
  hash: Buffer;
};

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, DERIVED_KEY_BYTES, SCRYPT_OPTIONS, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(derivedKey as Buffer);
    });
  });
}

function encodeBase64Url(value: Buffer): string {
  return value.toString('base64url');
}

function decodeField(value: string, expectedBytes: number): Buffer | null {
  if (!BASE64URL_FIELD.test(value)) {
    return null;
  }

  const decoded = Buffer.from(value, 'base64url');
  if (
    decoded.length !== expectedBytes ||
    encodeBase64Url(decoded) !== value
  ) {
    return null;
  }

  return decoded;
}

function parseHash(encoded: string): ParsedHash | null {
  if (typeof encoded !== 'string') {
    return null;
  }

  const parts = encoded.split('$');
  if (parts.length !== 4 || parts[0] !== HASH_ALGORITHM || parts[1] !== HASH_VERSION) {
    return null;
  }

  const salt = decodeField(parts[2], SALT_BYTES);
  const hash = decodeField(parts[3], DERIVED_KEY_BYTES);
  if (salt === null || hash === null) {
    return null;
  }

  return { salt, hash };
}

/**
 * Hash a local-auth password with a random salt using Node's native scrypt.
 *
 * The persisted format is `scrypt$v1$<salt-base64url>$<hash-base64url>`.
 * Version v1 fixes N=2^17, r=8, p=1, a 16-byte salt, and a 64-byte key so a
 * future version can change parameters without misinterpreting old hashes.
 */
export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string');
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new Error('Password must be 256 characters or fewer');
  }

  const salt = randomBytes(SALT_BYTES);
  const hash = await deriveKey(password, salt);

  return `${HASH_ALGORITHM}$${HASH_VERSION}$${encodeBase64Url(salt)}$${encodeBase64Url(hash)}`;
}

/**
 * Verify a password against a supported encoded hash.
 * Malformed hashes, unsupported versions, and derivation errors fail closed.
 */
export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  if (typeof password !== 'string') {
    return false;
  }

  if (password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    return false;
  }

  const parsed = parseHash(encoded);
  if (parsed === null) {
    return false;
  }

  try {
    const derivedKey = await deriveKey(password, parsed.salt);
    return (
      derivedKey.length === parsed.hash.length &&
      timingSafeEqual(derivedKey, parsed.hash)
    );
  } catch {
    return false;
  }
}
