import crypto from 'node:crypto';
import { env } from '../../config/env.js';

function rootKey() {
  if (!env.CONVERSATION_ENCRYPTION_KEY) throw Object.assign(new Error('Contact storage is unavailable.'), { statusCode: 503 });
  return Buffer.from(env.CONVERSATION_ENCRYPTION_KEY, 'utf8');
}

function domainKey(domain: string) {
  return crypto.createHmac('sha256', rootKey()).update(`widget-lead-v1:${domain}`).digest();
}

export function encryptLeadValue(field: 'name'|'email'|'phone', value: string) {
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',domainKey(`encrypt:${field}`),iv);
  const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptLeadValue(field: 'name'|'email'|'phone', value: string) {
  const [iv,tag,encrypted]=value.split('.');
  if(!iv||!tag||!encrypted)throw new Error('Stored contact value is invalid.');
  const decipher=crypto.createDecipheriv('aes-256-gcm',domainKey(`encrypt:${field}`),Buffer.from(iv,'base64url'));
  decipher.setAuthTag(Buffer.from(tag,'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encrypted,'base64url')),decipher.final()]).toString('utf8');
}

export function leadHash(domain: 'email'|'phone'|'operation', value: string) {
  return crypto.createHmac('sha256',domainKey(`lookup:${domain}`)).update(value).digest('hex');
}
