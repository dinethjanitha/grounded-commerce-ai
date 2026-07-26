const crypto = require('node:crypto');
const path = require('node:path');
const dotenv = require('dotenv');

const repositoryRoot = path.resolve(__dirname, '../../..');
dotenv.config({ path: path.join(repositoryRoot, '.env') });

const {
  createQdrantClient,
  initializeQdrantCollection,
  VECTOR_COLLECTION_NAME,
  VECTOR_SIZE,
} = require('../dist');

function requireEnvironment(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required.`);
  }
  return value;
}

async function verifyQdrant() {
  const client = createQdrantClient(
    requireEnvironment('QDRANT_URL'),
    requireEnvironment('QDRANT_API_KEY')
  );
  const tenantA = crypto.randomUUID();
  const tenantB = crypto.randomUUID();
  const pointA = crypto.randomUUID();
  const pointB = crypto.randomUUID();
  const vector = Array(VECTOR_SIZE).fill(0);
  vector[0] = 1;

  try {
    await initializeQdrantCollection(client);

    await client.upsert(VECTOR_COLLECTION_NAME, {
      wait: true,
      points: [
        {
          id: pointA,
          vector,
          payload: { tenant_id: tenantA, verification: true },
        },
        {
          id: pointB,
          vector,
          payload: { tenant_id: tenantB, verification: true },
        },
      ],
    });

    const results = await client.search(VECTOR_COLLECTION_NAME, {
      vector,
      limit: 10,
      with_payload: true,
      filter: {
        must: [{ key: 'tenant_id', match: { value: tenantA } }],
      },
    });

    if (
      results.length !== 1 ||
      results[0].id !== pointA ||
      results[0].payload?.tenant_id !== tenantA
    ) {
      throw new Error('Qdrant tenant filter returned a cross-tenant or incomplete result set.');
    }

    console.log('Qdrant tenant-filter verification passed.');
  } finally {
    try {
      await client.delete(VECTOR_COLLECTION_NAME, {
        wait: true,
        points: [pointA, pointB],
      });
    } catch {
      // The collection or test points might not exist if setup failed early.
    }
  }
}

verifyQdrant().catch((error) => {
  console.error('Qdrant verification failed:', error.message);
  process.exit(1);
});
