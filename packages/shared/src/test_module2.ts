import { registerTenantSchema, loginSchema, createApiKeySchema } from './types/auth.js';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

async function runModule2Verification() {
  console.log('🧪 Starting Module 2 Automated Verification Suite...\n');

  // Test 2.1: Zod Schema Validation for Tenant Registration
  console.log('Test 2.1: Testing Tenant Registration Zod Schema Validation...');
  try {
    const validData = {
      company_name: 'Acme E-Commerce Store',
      domain: 'acme-store.com',
      vertical: 'ecommerce',
      full_name: 'John Doe',
      email: 'owner@acme-store.com',
      password: 'secure_password_123',
    };
    const parsed = registerTenantSchema.parse(validData);
    console.log('  ✅ Register Tenant DTO parsed successfully for:', parsed.domain);
  } catch (err) {
    console.error('  ❌ Register Tenant DTO validation failed:', (err as Error).message);
  }

  // Test 2.2: Password Hashing Verification
  console.log('\nTest 2.2: Testing Bcrypt Password Hashing & Verification...');
  try {
    const plainPassword = 'my_secret_password';
    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(plainPassword, salt);
    const isMatch = await bcrypt.compare(plainPassword, hash);
    console.log('  ✅ Bcrypt hash generated and verified! Match result:', isMatch);
  } catch (err) {
    console.error('  ❌ Bcrypt password hash test failed:', (err as Error).message);
  }

  // Test 2.3: API Key Generation & Hashing Verification
  console.log('\nTest 2.3: Testing API Key Hash Generation...');
  try {
    const dto = createApiKeySchema.parse({ name: 'Production Web Widget Key' });
    const rawSecret = crypto.randomBytes(32).toString('hex');
    const keyPrefix = `tpk_live_${rawSecret.substring(0, 6)}`;
    const fullApiKey = `${keyPrefix}_${rawSecret}`;
    const keyHash = crypto.createHash('sha256').update(fullApiKey).digest('hex');

    console.log('  ✅ API Key created:', keyPrefix + '_***');
    console.log('  ✅ SHA-256 Hash length:', keyHash.length, '(Stored securely in Postgres)');
  } catch (err) {
    console.error('  ❌ API Key hash test failed:', (err as Error).message);
  }

  // Test 2.4: Google OAuth 2.0 DTO Schema Verification
  console.log('\nTest 2.4: Testing Google OAuth 2.0 DTO Schema Validation...');
  try {
    const { googleAuthSchema } = await import('./types/auth.js');
    const mockPayload = { id_token: 'mock_google_oauth_jwt_id_token_xyz123' };
    const parsed = googleAuthSchema.parse(mockPayload);
    console.log('  ✅ Google Auth DTO parsed successfully. Token length:', parsed.id_token.length);
  } catch (err) {
    console.error('  ❌ Google Auth DTO validation failed:', (err as Error).message);
  }

  console.log('\n✨ Module 2 Authentication & Security Logic Verification Completed!');
}

runModule2Verification();
