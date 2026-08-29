import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword, MAX_PASSWORD_LENGTH } from './passwords';

const password = 'pulseboard-test-password';

describe('password hashing', () => {
  it('returns a versioned scrypt hash rather than the password', async () => {
    const encoded = await hashPassword(password);

    expect(encoded).toMatch(/^scrypt\$v1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(encoded).not.toBe(password);
  });

  it('uses a random salt so the same password produces different hashes', async () => {
    const first = await hashPassword(password);
    const second = await hashPassword(password);

    expect(first).not.toBe(second);
  });

  it('verifies the correct password', async () => {
    const encoded = await hashPassword(password);

    await expect(verifyPassword(password, encoded)).resolves.toBe(true);
  });

  it('rejects a wrong password', async () => {
    const encoded = await hashPassword(password);

    await expect(verifyPassword('another-test-password', encoded)).resolves.toBe(false);
  });

  it('returns false for malformed hashes without throwing', async () => {
    const malformedHashes = [
      '',
      'scrypt$v1$',
      'scrypt$v1$not base64$not base64',
      'scrypt$v1$YWJj$YWJj',
      'scrypt$v1$YWJj$YWJj$extra',
    ];

    for (const encoded of malformedHashes) {
      await expect(verifyPassword(password, encoded)).resolves.toBe(false);
    }
  });

  it('returns false for an unknown hash version without throwing', async () => {
    await expect(
      verifyPassword(password, 'scrypt$v999$YWJj$YWJj'),
    ).resolves.toBe(false);
  });

  it('returns false for a password over the maximum before attempting verification', async () => {
    const encoded = await hashPassword(password);

    await expect(verifyPassword('x'.repeat(MAX_PASSWORD_LENGTH + 1), encoded)).resolves.toBe(false);
  });

  it('rejects empty and non-string passwords with a generic error', async () => {
    await expect(hashPassword('')).rejects.toThrow('Password must be a non-empty string');
    await expect(hashPassword(undefined as never)).rejects.toThrow(
      'Password must be a non-empty string',
    );
  });

  it('rejects passwords longer than the shared maximum', async () => {
    await expect(hashPassword('x'.repeat(MAX_PASSWORD_LENGTH + 1))).rejects.toThrow(
      'Password must be 256 characters or fewer',
    );
  });

});
