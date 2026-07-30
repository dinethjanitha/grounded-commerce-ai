const path = require('node:path');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
const postgres = require('postgres');
const bcrypt = require('bcryptjs');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

function argument(name) {
  const prefix = `--${name}=`;
  return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length);
}

function base32(bytes) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  let output = '';
  for (let index = 0; index < bits.length; index += 5) output += alphabet[parseInt(bits.slice(index, index + 5).padEnd(5, '0'), 2)];
  return output;
}

function encryptSecret(value) {
  const configuredKey = process.env.MFA_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!configuredKey || configuredKey.length < 32) throw new Error('MFA_ENCRYPTION_KEY or JWT_SECRET with at least 32 characters is required.');
  const key = crypto.createHash('sha256').update(configuredKey).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

async function bootstrap() {
  if (!process.env.MIGRATION_DATABASE_URL) throw new Error('MIGRATION_DATABASE_URL is required.');
  const email = argument('email')?.trim().toLowerCase();
  const password = process.env.PLATFORM_ADMIN_PASSWORD || argument('password');
  const fullName = argument('name')?.trim();
  const suppliedSecret = (process.env.PLATFORM_ADMIN_MFA_SECRET || argument('mfa-secret'))?.trim().toUpperCase();
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Use --email=admin@example.com.');
  if (!password || password.length < 16 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw new Error('Set PLATFORM_ADMIN_PASSWORD or use --password= with at least 16 characters containing letters and numbers.');
  }
  if (!fullName || fullName.length < 2) throw new Error('Use --name="Platform Administrator".');
  const mfaSecret = suppliedSecret || base32(crypto.randomBytes(20));
  const protectedMfaSecret = encryptSecret(mfaSecret);
  const passwordHash = await bcrypt.hash(password, 12);
  const sql = postgres(process.env.MIGRATION_DATABASE_URL, { max: 1 });
  try {
    const existing = await sql`SELECT id FROM platform_admins WHERE LOWER(email) = LOWER(${email})`;
    if (existing.length) {
      await sql`
        UPDATE platform_admins SET password_hash = ${passwordHash}, full_name = ${fullName},
          mfa_secret = ${protectedMfaSecret}, is_active = TRUE, auth_version = auth_version + 1,
          mfa_reset_required = FALSE,
          failed_login_attempts = 0, locked_until = NULL, password_changed_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP WHERE id = ${existing[0].id}
      `;
      console.log(`Updated platform administrator ${email}.`);
    } else {
      await sql`
        INSERT INTO platform_admins (email, password_hash, full_name, role, mfa_secret)
        VALUES (${email}, ${passwordHash}, ${fullName}, 'superadmin', ${protectedMfaSecret})
      `;
      console.log(`Created platform administrator ${email}.`);
    }
    console.log(`MFA secret (store securely and add to an authenticator): ${mfaSecret}`);
  } finally { await sql.end(); }
}

bootstrap().catch((error) => { console.error('Platform administrator bootstrap failed:', error.message); process.exit(1); });
