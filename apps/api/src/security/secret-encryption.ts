import crypto from 'node:crypto';
import { env } from '../config/env.js';

function key(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptSecret(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(env.MFA_ENCRYPTION_KEY || env.JWT_SECRET), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptWithKey(value: string, configuredKey: string): string {
  const [iv, tag, encrypted] = value.split('.');
  if (!iv || !tag || !encrypted) throw new Error('Encrypted secret is invalid.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(configuredKey), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8');
}

export function decryptSecret(value: string): string {
  const configuredKey = env.MFA_ENCRYPTION_KEY || env.JWT_SECRET;
  try {
    return decryptWithKey(value, configuredKey);
  } catch (error) {
    // Values encrypted before MFA_ENCRYPTION_KEY was introduced used JWT_SECRET.
    // Keep them readable during the controlled key migration; new writes always use MFA_ENCRYPTION_KEY.
    if (env.MFA_ENCRYPTION_KEY && env.JWT_SECRET !== env.MFA_ENCRYPTION_KEY) {
      try { return decryptWithKey(value, env.JWT_SECRET); } catch { /* preserve the current-key error */ }
    }
    throw error;
  }
}
