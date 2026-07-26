const path = require('node:path');
const dotenv = require('dotenv');
const Redis = require('ioredis');

const repositoryRoot = path.resolve(__dirname, '../../..');
dotenv.config({ path: path.join(repositoryRoot, '.env') });

async function verifyRedis() {
  if (!process.env.REDIS_URL) {
    throw new Error('REDIS_URL is required.');
  }

  const authenticated = new Redis(process.env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
  });

  try {
    await authenticated.connect();
    const pong = await authenticated.ping();
    if (pong !== 'PONG') {
      throw new Error(`Unexpected Redis PING response: ${pong}`);
    }
  } finally {
    await authenticated.quit().catch(() => authenticated.disconnect());
  }

  const unauthenticatedUrl = new URL(process.env.REDIS_URL);
  unauthenticatedUrl.username = '';
  unauthenticatedUrl.password = '';
  const unauthenticated = new Redis(unauthenticatedUrl.toString(), {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
  });

  let rejected = false;
  unauthenticated.on('error', (error) => {
    if (String(error.message).includes('NOAUTH')) {
      rejected = true;
    }
  });

  try {
    await unauthenticated.connect();
    await unauthenticated.ping();
  } catch (error) {
    rejected = rejected || String(error.message).includes('NOAUTH');
  } finally {
    unauthenticated.disconnect();
  }

  if (!rejected) {
    throw new Error('Redis accepted an unauthenticated command.');
  }

  console.log('Redis authentication verification passed.');
}

verifyRedis().catch((error) => {
  console.error('Redis verification failed:', error.message);
  process.exit(1);
});
