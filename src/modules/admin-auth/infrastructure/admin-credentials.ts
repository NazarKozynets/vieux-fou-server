import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { AdminCredentials } from '../application/admin-auth';

const HASH_PREFIX = 'scrypt$v1';
const HASH_PATTERN = /^scrypt\$v1\$([0-9a-f]{32})\$([0-9a-f]{128})$/;
const SCRYPT_OPTIONS = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, SCRYPT_OPTIONS, (error, derivedKey) => {
      if (error) {
        reject(error);
      } else {
        resolve(derivedKey);
      }
    });
  });
}

export async function createAdminPasswordHash(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `${HASH_PREFIX}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export function readAdminCredentials(encoded: string | undefined): AdminCredentials | undefined {
  const match = encoded?.match(HASH_PATTERN);
  if (!match) {
    return undefined;
  }

  const salt = Buffer.from(match[1], 'hex');
  const key = Buffer.from(match[2], 'hex');
  return {
    verify: async (password) => timingSafeEqual(key, await deriveKey(password, salt)),
    createToken: () => randomBytes(32).toString('base64url'),
    // Key the digest to this credential so password rotation invalidates existing sessions.
    hashToken: (token) => createHmac('sha256', key).update(token).digest('hex'),
  };
}
