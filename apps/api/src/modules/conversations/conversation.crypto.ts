import crypto from 'node:crypto';
import { env } from '../../config/env.js';

function encryptionKey() {
  if (!env.CONVERSATION_ENCRYPTION_KEY) {
    const error = new Error('Conversation storage is not configured.');
    Object.assign(error, { statusCode: 503 });
    throw error;
  }
  return crypto.createHash('sha256').update(env.CONVERSATION_ENCRYPTION_KEY).digest();
}

export function encryptConversationValue(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptConversationValue(value: string, version = 1): string {
  if (version === 0) return value;
  const [iv, tag, encrypted] = value.split('.');
  if (!iv || !tag || !encrypted) throw new Error('Stored conversation content is invalid.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8');
}

