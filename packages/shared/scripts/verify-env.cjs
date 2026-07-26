const path = require('node:path');
const dotenv = require('dotenv');

const repositoryRoot = path.resolve(__dirname, '../../..');
dotenv.config({ path: path.join(repositoryRoot, '.env') });

const { envSchema } = require('../dist');

function expectRejected(environment, label) {
  if (envSchema.safeParse(environment).success) {
    throw new Error(`${label} was accepted unexpectedly.`);
  }
}

const validEnvironment = { ...process.env };
if (!envSchema.safeParse(validEnvironment).success) {
  throw new Error('Current environment configuration is invalid.');
}

for (const requiredKey of ['DATABASE_URL', 'QDRANT_API_KEY', 'REDIS_PASSWORD', 'REDIS_URL']) {
  const missingEnvironment = { ...validEnvironment };
  delete missingEnvironment[requiredKey];
  expectRejected(missingEnvironment, `Missing ${requiredKey}`);
}

expectRejected({ ...validEnvironment, POSTGRES_PORT: 'not-a-port' }, 'Invalid PostgreSQL port');
expectRejected({ ...validEnvironment, REDIS_URL: 'http://localhost:6379' }, 'Invalid Redis protocol');

console.log('Environment validation verification passed.');
