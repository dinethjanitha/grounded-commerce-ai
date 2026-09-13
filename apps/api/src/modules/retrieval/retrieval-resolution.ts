import { agentRetrievalOutcomeSchema, agentRuntimeContractVersion, type AgentRetrievalOutcome } from '@ai-saas/shared';

type EvidenceRecord = Record<string, unknown>;

function normalize(value: string) {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function identity(record: EvidenceRecord) {
  const product = record.product && typeof record.product === 'object' ? record.product as EvidenceRecord : undefined;
  for (const value of [product?.name, product?.title, record.product_name, record.name, record.title, product?.sku, record.sku]) {
    if (typeof value === 'string' && value.trim()) return normalize(value);
  }
  return '';
}

function referenceId(record: EvidenceRecord) {
  for (const value of [record.reference_id, record.source_reference, record.id]) {
    if (typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,120}$/.test(value)) return value;
  }
  return null;
}

function matches(entity: string, candidate: string) {
  const wanted = normalize(entity);
  if (!wanted || !candidate) return false;
  if (candidate.includes(wanted) || wanted.includes(candidate)) return true;
  const wantedTokens = new Set(wanted.split(' ').filter((token) => token.length > 1));
  const candidateTokens = new Set(candidate.split(' ').filter((token) => token.length > 1));
  if (!wantedTokens.size) return false;
  const overlap = [...wantedTokens].filter((token) => candidateTokens.has(token)).length;
  return overlap / wantedTokens.size >= 0.6;
}

/** Classifies retrieval without changing or exposing evidence ownership. */
export function resolveRetrievalOutcome(results: unknown[], requestedEntities: string[] = [], errorCode: string | null = null): AgentRetrievalOutcome {
  const records = results.filter((value): value is EvidenceRecord => Boolean(value) && typeof value === 'object' && !Array.isArray(value));
  const references = records.map(referenceId).filter((value): value is string => Boolean(value));
  if (errorCode) return agentRetrievalOutcomeSchema.parse({ contract_version: agentRuntimeContractVersion, outcome: 'unavailable', requested_entities: requestedEntities.slice(0, 5), evidence_reference_ids: references, alternative_reference_ids: [], exact_match: false, error_code: errorCode });
  if (!records.length) return agentRetrievalOutcomeSchema.parse({ contract_version: agentRuntimeContractVersion, outcome: 'not_found', requested_entities: requestedEntities.slice(0, 5), evidence_reference_ids: [], alternative_reference_ids: [], exact_match: false, error_code: null });

  const exact = requestedEntities.length > 0 && records.some((record) => {
    const candidate = identity(record);
    return requestedEntities.some((entity) => matches(entity, candidate));
  });
  const identities = new Map<string, string>();
  let conflict = false;
  for (const record of records) {
    const key = identity(record);
    if (!key) continue;
    const product = record.product && typeof record.product === 'object' ? record.product as EvidenceRecord : record;
    const facts = JSON.stringify([product.price, product.sale_price, product.currency, product.availability]);
    const previous = identities.get(key);
    if (previous && previous !== facts) conflict = true;
    identities.set(key, facts);
  }
  const alternativeIds = exact ? [] : references.slice(0, 10);
  const outcome = conflict ? 'conflict' : exact ? 'exact' : alternativeIds.length ? 'alternative' : 'partial';
  return agentRetrievalOutcomeSchema.parse({ contract_version: agentRuntimeContractVersion, outcome, requested_entities: requestedEntities.slice(0, 5), evidence_reference_ids: references, alternative_reference_ids: alternativeIds, exact_match: exact, error_code: null });
}
