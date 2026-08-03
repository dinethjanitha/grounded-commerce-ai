import { QdrantClient } from '@qdrant/js-client-rest';

export const VECTOR_COLLECTION_NAME = 'tenant_knowledge_vectors';
export const VECTOR_SIZE = 1536; // Legacy Module 1 connectivity collection; production generations are configuration-driven.

export function physicalCollectionName(logicalName: string, generation: number, configurationChecksum: string) {
  if (!/^[a-z][a-z0-9_]{2,79}$/.test(logicalName) || generation < 1 || !/^[a-f0-9]{64}$/.test(configurationChecksum)) {
    throw new Error('Invalid vector collection generation metadata.');
  }
  return `${logicalName}_g${generation}_${configurationChecksum.slice(0, 12)}`;
}

/**
 * Initializes Qdrant Client connection
 */
export function createQdrantClient(url: string = 'http://localhost:6333', apiKey?: string): QdrantClient {
  return new QdrantClient({
    url,
    apiKey,
  });
}

/**
 * Ensures the multi-tenant vector collection exists in Qdrant with:
 * 1. Payload index on tenant_id (fast filtered vector search).
 * 2. int8 Scalar Quantization (4x-8x RAM reduction).
 */
export async function initializeQdrantCollection(client: QdrantClient): Promise<void> {
  const collections = await client.getCollections();
  const exists = collections.collections.some((c: { name: string }) => c.name === VECTOR_COLLECTION_NAME);

  if (!exists) {
    console.log(`📦 Creating Qdrant collection: "${VECTOR_COLLECTION_NAME}"...`);
    await client.createCollection(VECTOR_COLLECTION_NAME, {
      vectors: {
        size: VECTOR_SIZE,
        distance: 'Cosine',
      },
      quantization_config: {
        scalar: {
          type: 'int8',
          quantile: 0.99,
          always_ram: true,
        },
      },
    });

  }

  let collection = await client.getCollection(VECTOR_COLLECTION_NAME);
  const vectors = collection.config.params.vectors;

  if (!vectors || !('size' in vectors)) {
    throw new Error(`Qdrant collection "${VECTOR_COLLECTION_NAME}" must use a single unnamed vector.`);
  }

  if (vectors.size !== VECTOR_SIZE || vectors.distance !== 'Cosine') {
    throw new Error(
      `Qdrant collection "${VECTOR_COLLECTION_NAME}" has incompatible vector settings. ` +
      `Expected size=${VECTOR_SIZE}, distance=Cosine; received size=${vectors.size}, distance=${vectors.distance}.`
    );
  }

  const quantization = collection.config.quantization_config;
  const scalarQuantization =
    quantization && 'scalar' in quantization
      ? (quantization.scalar as { type?: string })
      : undefined;
  if (scalarQuantization?.type !== 'int8') {
    await client.updateCollection(VECTOR_COLLECTION_NAME, {
      quantization_config: {
        scalar: {
          type: 'int8',
          quantile: 0.99,
          always_ram: true,
        },
      },
    });
  }

  const tenantIndex = collection.payload_schema.tenant_id;
  if (tenantIndex?.data_type !== 'keyword') {
    if (tenantIndex) {
      await client.deletePayloadIndex(VECTOR_COLLECTION_NAME, 'tenant_id', { wait: true });
    }

    await client.createPayloadIndex(VECTOR_COLLECTION_NAME, {
      field_name: 'tenant_id',
      field_schema: 'keyword',
      wait: true,
    });
  }

  collection = await client.getCollection(VECTOR_COLLECTION_NAME);
  if (collection.payload_schema.tenant_id?.data_type !== 'keyword') {
    throw new Error(`Qdrant tenant_id payload index was not created correctly.`);
  }

  console.log(
    `✅ Qdrant collection "${VECTOR_COLLECTION_NAME}" is ready with int8 quantization and tenant_id indexing.`
  );
}
