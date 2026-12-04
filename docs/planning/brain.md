# Project Brain: AI Customer Service & Sales SaaS

> Last repository audit: 2026-08-15
> Current delivery point: Modules 1-4.7, Module 5.1-5.12, and Module 6.1-6.5 are complete and release-verified. The 60-fixture chatbot quality baseline, opt-in live evaluator, and tenant agent-behavior policy/runtime surfaces are implemented; the live gate still requires an isolated tenant, RAG, and OpenRouter credentials. Hybrid behavior is the safe default; agent-led wording remains constrained by grounding, safety, and deterministic fallbacks. Module 7.1-7.6 now provide a WhatsApp text MVP: verified/deduplicated webhooks, tenant-owned encrypted connections, phone routing, channel-neutral inbound conversations, grounded AI replies, Module 5 human takeover/reply/handback reuse, durable Meta delivery retries, and status reconciliation. Templates, media, and live Meta credential acceptance remain follow-up release checks.
> Purpose: durable, token-efficient context for developers and future AI sessions. This file contains no secret values.

## 1. How to Use and Maintain This File

Read this file before planning or changing the project. It records what the system is, what is actually implemented, the decisions that must remain consistent, and the next safe development slice.

After completing a development slice:

1. Update the status, migration list, commands, risks, and next task here.
2. Update `TASKS.md` with the real completion state and acceptance evidence.
3. Update `DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md` with behavior and testing instructions.
4. Treat a feature as complete only after proportional static and live acceptance checks pass.
5. Never record passwords, tokens, private keys, TOTP seeds, connection credentials, or real customer data here.

Keep this document factual and compact. Clearly label proposals as planned; never describe planned work as implemented.

## 2. Evidence and Source-of-Truth Order

When documents disagree, use this order:

1. Current executable code and immutable database migrations.
2. `TASKS.md` for completion state.
3. `DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md` for workflow and acceptance details.
4. `README.md` for setup and product summary.
5. `SYSTEM_ARCHITECTURE_AND_ROADMAP.md` and `Implementation_plan.md` for long-term vision only.

The two older architecture documents contain useful ideas but also stale framework, provider, model, version, API, and schema examples. Confirm every old proposal against current code before implementing it.

## 3. Product Vision

This is a commercial, multi-tenant AI customer-service and sales SaaS for e-commerce businesses, hotels/restaurants, and service providers. A business tenant should be able to:

- Register securely and manage its company, staff, entitlements, sessions, and API keys.
- Add and continuously correct knowledge through simple reviewable workflows.
- Publish versioned FAQs, products, menus, policies, articles, and other business facts.
- Deploy a grounded AI assistant on the web and WhatsApp.
- Return accurate answers, product cards, prices, availability, links, and safe fallbacks.
- Capture leads, hand conversations to humans, and inspect history and usage.
- Eventually run consent-aware follow-up workflows for interested customers without spam.

The platform operator separately manages tenants, plans, lifecycle state, support access, administrators, security, and audit history.

Product principles:

- Accuracy and tenant isolation are more important than rushing feature count.
- Knowledge must be editable, versioned, reviewable, auditable, and reversible through publication of a corrected revision.
- The assistant must not invent unsupported details. Missing evidence should trigger clarification, a safe fallback, or human escalation.
- UI and API are built together in testable slices; the dashboard is not postponed until the end.
- Provider choices remain replaceable so cost and quality can evolve.

## 4. Current Delivery Status

### Complete

- **Module 1** — monorepo foundation, validated environment, PostgreSQL, forced RLS, Redis, Qdrant, Docker infrastructure.
- **Module 2** — tenant registration/login, Google authentication, JWT/refresh flow, API keys, authentication middleware, plan rate limits.
- **Module 2.5** — tenant control plane, members/invitations/ownership, entitlements, platform administration, tenant lifecycle, audit access.
- **Module 2.6** — email verification, recovery, password security, account lockout, sessions, tenant MFA, durable email outbox.
- **Module 2.7** — dashboard foundation and complete authentication, account-security, tenant-management, API-key, and platform-admin testing UI.
- **Module 2.8** — encrypted MFA material, append-only security/audit data, platform recovery and sessions, reliable email delivery, BFF CSRF/origin hardening.
- **Module 3.0** — tenant-isolated, versioned knowledge lifecycle and dashboard/API management.
- **Module 3.1** — hardened internal FastAPI RAG service and deterministic chunk-preview contracts.
- **Module 3.2** — secure S3-compatible upload and document-ingestion registration.
- **Module 3.3** — CSV product catalog parsing, review/correction, confirmation, revision creation, and live MinIO acceptance.
- **Module 3.4** — FAQ parsing, duplicate/conflict review, correction, confirmation, stable revision creation, dashboard workflow, and live MinIO acceptance.
- **Module 3.5** — deterministic PDF/DOCX/TXT/Markdown extraction, hierarchical chunk review, stable document revisions, dashboard workflow, and live MinIO acceptance.
- **Module 3.6** — provider-neutral Voyage/deterministic embeddings, versioned Qdrant collections, durable tenant-isolated index/delete jobs, operational APIs/dashboard, and live replacement/archive acceptance.
- **Module 4.1** - tenant-isolated semantic plus PostgreSQL lexical/exact retrieval, deterministic fusion, lifecycle revalidation, evidence API/BFF/dashboard inspector, and deterministic quality evaluation.
- **Module 4.2** - provider-neutral bounded Voyage/deterministic cross-encoder reranking, exact-code protection, safe fallback, Top-3 evidence contracts, sanitized telemetry, route strategy, dashboard modes, and live quality/fallback acceptance.
- **Module 4.3** - strict grounded generation/response contracts, versioned sales/support prompt policies, product cards, citations, explicit fallback/conflict/handoff states, authenticated safe preparation preview, and deterministic contract validation without an LLM call.
- **Module 4.4** - provider-neutral deterministic/OpenRouter generation, tiered deterministic routing, strict structured output and usage validation, deterministic product-data finalization, safe retries/model fallback, authenticated respond API/BFF, and dashboard generation inspection.
- **Module 4.5** - durable tenant-isolated logical request, quota, budget, attempt-level token/provider-cost metering, reporting APIs/BFF, tenant usage dashboard, and restricted platform cost breakdown.
- **Module 4.6** - encrypted conversation persistence, bounded memory, Redis coordination, retention, usage linkage, and tenant playground.
- **Module 4.7** - controlled AI conversation/sales orchestration, typed tools, intent/policy routing, tenant assistant profiles, sales state, decisions/conversion events, and safe social/clarification/handoff behavior.

### In Progress / Not Started

- **Module 5** — complete through security/lifecycle hardening, deterministic end-to-end acceptance, and typed Flow Builder operation readiness.
- **Module 6** — Tasks 6.1-6.5 are complete on the existing widget/API/dashboard architecture. Migrations 0053-0054 add consent-aware tenant-configurable name/email/phone capture with immutable versioned configuration, encrypted PII, keyed hashes, customer-safe lifecycle actions, role-bound reads, retention/purge, and optional non-blocking widget UI. The flattened final gate passed on 2026-08-12.
- **Module 7** — Meta WhatsApp Cloud API.
- **Module 8** — platform operations foundation, versioned plans/trials/entitlements, overview health, failure inspection, and usage/cost views exist; remaining platform operations and billing readiness remain.
- **Module 9** — agent-runtime foundation contracts and package boundaries are implemented; the conditional agentic runtime, model gateway, cost-step telemetry, and controlled rollout remain.

Do not interpret the completed platform slices as completion of all Module 8 product features. Do not interpret the Module 9 foundation as activation of a new production runtime.

## 5. Architecture and Service Boundaries

| Layer | Current technology | Responsibility |
|---|---|---|
| Dashboard/BFF | Next.js 16.2.12 App Router, React 19.2.8, TypeScript | Browser UI, secure same-origin BFF, HttpOnly auth cookies |
| Core API | Express 4 + TypeScript | Authentication, tenancy, RBAC, platform control, knowledge lifecycle, upload registration |
| RAG/ingestion | Python FastAPI | File parsing, domain chunking, ingestion workers, future embeddings/indexing/retrieval |
| Relational truth | PostgreSQL 16 | Tenants, users, auth, knowledge, revisions, jobs, audits, transactional state |
| Vector index | Qdrant 1.18 | Rebuildable vector representation of published knowledge |
| Cache/work support | Redis 7 | Rate limiting, coordination, queues/cache/pub-sub as modules evolve |
| Object storage | MinIO locally; S3/R2 compatible in production | Private raw knowledge files through presigned operations |
| Email | Durable PostgreSQL outboxes + optional Resend delivery | Verification, recovery, invitation and platform mail |

Important boundaries:

- PostgreSQL is the source of truth. Qdrant is a derived index and must be rebuildable.
- The browser calls Next.js BFF routes. It should not receive or persist backend JWTs.
- The Node API owns tenant/auth/control-plane rules and initiates secure uploads.
- The FastAPI service is internal, authenticated with `RAG_INTERNAL_API_KEY`, and must not become a public tenant API.
- Object storage is private. User-controlled filenames never become trusted object paths.
- Every cross-service operation carries a request ID and an explicit tenant identity where required.

## 6. Repository Map

```text
apps/
  api/                 Express TypeScript API, workers, live verification scripts
  dashboard/           Next.js dashboard, BFF route handlers, UI/unit/E2E tests
  rag-service/         FastAPI ingestion/chunking service and pytest suite
  widget/              Reserved web widget package; product widget not built
packages/
  shared/              Shared Zod types, env validation, DB/Qdrant helpers, migrations
docker-compose.yml     PostgreSQL, Redis, Qdrant, MinIO, FastAPI RAG service
TASKS.md               Permanent build tracker
DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md
                       Behavioral plan and acceptance guide
README.md              Setup and project summary
brain.md               Durable current-system handoff context
```

Key Module 3 files:

- `apps/api/src/modules/knowledge/knowledge.service.ts`
- `apps/api/src/modules/documents/document.service.ts`
- `apps/api/src/modules/documents/storage.service.ts`
- `apps/api/src/modules/documents/catalog.service.ts`
- `apps/api/scripts/verify-module3-csv-live.cjs`
- `apps/api/src/modules/documents/faq.service.ts`
- `apps/api/scripts/verify-module3-faq-live.cjs`
- `apps/rag-service/app/chunking.py`
- `apps/rag-service/app/catalog.py`
- `apps/rag-service/app/catalog_worker.py`
- `apps/rag-service/app/faq.py`
- `apps/rag-service/app/faq_worker.py`
- `apps/rag-service/app/document_parser.py`
- `apps/rag-service/app/document_worker.py`
- `apps/api/src/modules/documents/document-import.service.ts`
- `apps/dashboard/src/components/tenant/document-import-review.tsx`
- `apps/dashboard/src/components/tenant/knowledge-workspace.tsx`
- `apps/dashboard/src/components/tenant/document-upload.tsx`
- `apps/dashboard/src/components/tenant/catalog-import-review.tsx`
- `apps/dashboard/src/components/tenant/faq-import-review.tsx`
- `packages/shared/src/db/migrations/0010_knowledge_lifecycle.sql`
- `packages/shared/src/db/migrations/0011_secure_document_ingestion.sql`
- `packages/shared/src/db/migrations/0012_csv_catalog_ingestion.sql`
- `packages/shared/src/db/migrations/0013_faq_ingestion.sql`
- `packages/shared/src/db/migrations/0014_catalog_tenant_integrity.sql`
- `packages/shared/src/db/migrations/0015_faq_review_hardening.sql`
- `packages/shared/src/db/migrations/0016_hierarchical_document_ingestion.sql`
- `packages/shared/src/db/migrations/0017_document_source_identity.sql`

## 7. Identity, Tenant, and Platform Roles

There are two deliberately separate authentication realms.

### Tenant Realm

Roles: `owner`, `admin`, `agent`, `viewer`.

- **Owner**: company authority, including admin management and atomic ownership transfer.
- **Admin**: manages ordinary company operations and knowledge, but cannot manage owners/admins where owner-only protections apply.
- **Agent**: operational/read access according to route policy; no knowledge mutation.
- **Viewer**: read-only access according to route policy.
- Knowledge, upload, mapping, correction, publish, archive, and confirmation mutations are owner/admin operations.
- Final active owner protections and explicit ownership-transfer workflow must remain intact.
- Deactivation, role change, plan change, suspension, and session revocation must invalidate authorization immediately, not only after JWT expiry.

### Platform Realm

Roles: `superadmin`, `admin`, `support`.

- **Superadmin**: manages platform administrators and invitations, tenant operations, platform security, and audits.
- **Admin**: manages tenants and plans/status but cannot create, edit, deactivate, recover, or otherwise manage platform administrators.
- **Support**: read-focused tenant access; audit access requires a tenant filter; no tenant plan/status mutation or platform staff management.
- Platform accounts are not tenant users. They use separate tables, tokens, cookies, issuer/audience, middleware, and console routes.
- Mandatory TOTP MFA and final-superadmin/self-action protections must remain.

Never weaken a backend permission because the UI hides an action. Server and database enforcement are authoritative.

## 8. Authentication and Security Model

- Tenant and platform access tokens are short-lived; refresh tokens rotate and reuse is detected.
- Sessions are database-backed so revocation invalidates current access immediately.
- Access and refresh tokens use separate secrets. Platform tokens additionally use separate secrets, issuer, audience, and token types.
- Dashboard BFF stores credentials only in secure HttpOnly, SameSite cookies and applies origin/CSRF controls to mutations.
- Passwords use strong hashing; API keys are stored hashed and their secret is shown only once.
- Email verification, password-reset, invitations, and MFA recovery use hashed, expiring, single-use tokens.
- Tenant and platform accounts have lockout, session inventory/revocation, security events, password changes, and recovery workflows.
- TOTP secrets are encrypted at rest using AES-256-GCM. `MFA_ENCRYPTION_KEY` must remain stable; rotating it requires deliberate re-encryption of existing values.
- Audit and authentication-event records are append-only and protected by database triggers/grants.
- Security-sensitive errors should be enumeration-safe and should not leak token validity, account existence, provider details, stack traces, credentials, or object keys.
- Validate request params, query strings, bodies, headers, provider responses, and file metadata at every boundary.
- Use Helmet/CSP/security headers, explicit CORS allowlists, bounded JSON bodies, authenticated Redis/Qdrant, and non-public local infrastructure bindings.

## 9. Database, RLS, and Migration Rules

Current migration sequence:

```text
0000_initial_schema.sql
0001_tenant_relationship_integrity.sql
0002_authentication_security.sql
0003_tenant_control_plane.sql
0004_platform_session_hardening.sql
0005_account_security_recovery.sql
0006_tenant_lifecycle_guards.sql
0007_platform_administrator_ums.sql
0008_platform_audit_search.sql
0009_production_security_hardening.sql
0010_knowledge_lifecycle.sql
0011_0_document_tenant_key_prerequisite.sql
0011_secure_document_ingestion.sql
0012_csv_catalog_ingestion.sql
0013_faq_ingestion.sql
0014_catalog_tenant_integrity.sql
0015_faq_review_hardening.sql
0016_hierarchical_document_ingestion.sql
0017_document_source_identity.sql
0018_embedding_qdrant_indexing.sql
0019_embedding_generation_reconciliation.sql
0020_embedding_job_reconciliation_idempotency.sql
0021_tenant_retrieval_lexical_index.sql
0022_tenant_usage_metering.sql
0023_usage_cascade_trigger_hardening.sql
0024_embedding_stale_generation_job_cleanup.sql
0025_conversation_core.sql
0026_ai_sales_orchestration.sql
0027_orchestration_history_maintenance.sql
0028_agent_operational_profiles.sql
0029_queue_assignment_persistence.sql
0030_assignment_operation_idempotency.sql
0031_handoff_policy_and_trigger_state.sql
0032_automatic_routing_engine.sql
0033_routing_worker_claim.sql
0034_handoff_takeover_state_machine.sql
0035_handoff_takeover_application_acl.sql
0036_assignment_transition_application_acl.sql
0037_human_agent_inbox_indexes.sql
0038_routing_worker_claim_acl.sql
0039_routing_orphan_repair.sql
0040_human_reply_delivery.sql
0041_supervisor_conversation_controls.sql
0042_human_controls_application_acl.sql
0043_realtime_coordination_notifications.sql
0044_realtime_notification_target_guard.sql
0045_realtime_operational_event_normalization.sql
0046_realtime_outbox_health.sql
0047_operational_analytics.sql
0051_widget_foundation.sql
0052_widget_conversation_realtime.sql
```

Rules for every schema change:

1. Never edit an applied migration. Add a new immutable, ordered migration.
2. Every tenant-owned table has explicit `tenant_id`, suitable indexes, and forced PostgreSQL RLS.
3. Use tenant-scoped composite foreign keys where needed to prevent cross-tenant relationships, not only read isolation.
4. The running application uses `APP_DB_USER`, a non-superuser role without `BYPASSRLS`.
5. Migrations use `MIGRATION_DATABASE_URL`, never the application connection.
6. Set tenant context transaction-locally before tenant queries and clear it by ending the transaction.
7. Grant the application role only required table, sequence, and function privileges.
8. When adding a table/function, extend migration ACL checks and RLS verification scripts.
9. Preserve append-only rules for audits, auth events, revisions, and other historical/security evidence.
10. Design retries and duplicate calls to be safe through constraints, idempotency keys/checksums, locking, or transactional state transitions.

## 10. Knowledge Lifecycle

Knowledge follows a controlled flow:

```text
create/import -> draft revision -> review/correct -> publish -> index
                                      |                         |
                                      +-> archive/cancel        +-> delete/re-index jobs
```

- A knowledge item is a stable logical identity; revisions hold historical content.
- Published revisions are immutable. Editing published knowledge creates a new revision rather than mutating history.
- Draft, published, and archived lifecycle state is explicit and audited.
- Only published knowledge should become active retrieval evidence.
- Index/delete work is recorded as durable jobs and must tolerate retries.
- Failed indexing must not corrupt the PostgreSQL truth; it should be observable and retryable.
- Correcting wrong business details is a first-class workflow: update draft/revision, review, publish, then replace old vectors safely.
- Knowledge operations are tenant-isolated and owner/admin mutations are checked by the API as well as RLS.

## 11. Secure Upload and Ingestion Workflow

Current document workflow:

1. Owner/admin requests upload initiation from the Node API.
2. API validates entitlement/quota and filename, extension, MIME, and size claims.
3. API creates a UUID-derived private object key and returns a short-lived presigned upload.
4. Browser uploads directly to MinIO/S3/R2 with progress display.
5. Browser calls upload completion.
6. API verifies stored object metadata, signature/magic bytes, size, and SHA-256 checksum before marking it ready.
7. Tenant/checksum idempotency prevents accidental duplicate ingestion.
8. A durable `document_ingestion_jobs` record tracks status, stage, progress, attempts, timing, and safe errors.

Security/reliability constraints:

- Never trust a user filename as an object key or path component.
- Keep buckets/objects private and use presigned operations.
- Enforce bounded file size while downloading and parsing, not only from declared metadata.
- Validate extension, MIME, signature, checksum, row/cell counts, and parser resource limits.
- Do not expose credentials, private object keys, presigned URLs, or raw provider errors in logs/API responses.
- Cancellation/retry/completion must be idempotent and tenant-bound.
- If a browser upload is interrupted after checksum registration, selecting the same file returns a fresh presigned URL only while the document remains in `uploading`; the dashboard resumes completion and refreshes the relevant import queue without exposing the object key. An incomplete record may be reclassified to another compatible import type only when checksum, size, and extension match. Ready/processing/indexed records cannot change type. The UI presents safe backend validation messages rather than generic Axios status text.
- The dashboard CSP must allow the exact `OBJECT_STORAGE_PUBLIC_ORIGIN` in `connect-src`; MinIO health and CORS alone do not permit a browser request that CSP blocks.

## 12. CSV Catalog Workflow (Implemented)

- A leased worker claims jobs safely, supports stale-lease recovery and transient retry scheduling, and marks jobs permanently failed at the bounded attempt limit.
- Downloads are streamed with a hard byte limit.
- Parser detects BOM/encoding, delimiter, quoting, and newline form deterministically.
- Flexible source headers are mapped to the canonical product schema through aliases plus value-pattern scoring.
- Canonical mapping includes brand and sale price; missing optional fields remain optional.
- Uncertain required-name mappings are retained as rejected review rows so an owner/admin can correct the mapping instead of losing the import.
- Mapping confidence and row status are persisted for human review.
- Rows are classified as valid, warning, or rejected; previews neutralize spreadsheet formula injection.
- Owners/admins may change mappings or correct individual rows, which triggers revalidation and audit events.
- Authenticated tenant users may view safe import previews according to current route policy.
- Confirmation is idempotent and cancellation is explicit.
- Stable SKU identifies an existing product; when SKU is absent, a deterministic fallback identity is used.
- Existing products receive new revisions instead of duplicate logical products; published versions are preserved until a corrected revision is published.
- Live acceptance is `npm.cmd run module3:csv-live`; the cumulative gate is `npm.cmd run verify:module3.3`.

## 12.1 FAQ Workflow (Implemented)

- The audited starting work already contained migration `0013`, a parser/worker skeleton, shared DTOs, and an API service, but lacked tenant-scoped FAQ foreign keys, explicit decisions, terminal retry behavior, correct text revalidation, BFF routes, dashboard review, and live acceptance.
- FAQ uploads explicitly use `import_kind='faq'`; completed content cannot switch between catalog, FAQ, and document processing. Only a still-incomplete `uploading` registration can be explicitly reclassified under the strict resume checks above.
- The leased worker supports stale recovery, bounded download/pair/column/content limits, lock/cancellation checks, idempotent reprocessing, retry backoff, and terminal failure on attempt five.
- Deterministic parsing supports question/answer CSV columns, explicit `Q:`/`A:` text, question headings followed by answers, and separated heading/body blocks. Orphan questions or answers are retained as rejected evidence rather than guessed.
- Exact/normalized duplicates, near-duplicate candidates, and conflicting answers carry deterministic warnings, relationships, and confidence. Previews neutralize formula execution and never expose raw source data.
- Owners/admins can correct question, answer, category, tags, and CSV mappings, then explicitly include/exclude flagged or rejected pairs. Conflict counterpart resolution is atomic; all mutations are audited.
- Read routes are available to authenticated tenant roles under existing knowledge policy; mutation routes enforce owner/admin in Express and use secure Next.js BFF handlers with HttpOnly backend credentials.
- Confirmation is transactionally idempotent. Tenant-scoped normalized question identity reuses stable FAQ knowledge items, skips unchanged revisions, creates immutable changed drafts, and keeps the prior `published_version` until explicit publication.
- Owners/admins can choose `Confirm as drafts` or `Confirm & publish`; confirmed imports retain an idempotent `Publish approved FAQs` shortcut. The knowledge library supports page-scoped draft checkboxes, select-all-visible, a confirmation dialog, and batches of up to 100 item IDs. Single-item publication remains available. Missing or cross-tenant IDs are reported as `NOT_FOUND`, archived items fail explicitly, repeated current revisions are `already_published`, and failed selections remain selected in the UI.
- Bulk publication reuses the normal per-item locked publication path, so immutable revisions, audit events, generation-aware index jobs, forced RLS, owner/admin authorization, and idempotency are not bypassed. Import-level publication derives its knowledge IDs server-side rather than trusting browser-submitted IDs.
- Knowledge Center operational cards (Vector Index, Retrieval Inspector, Document Extraction, FAQ Imports, and Catalog Imports) share `CollapsibleKnowledgeSection`. Preferences use per-section `localStorage` keys, controls expose `aria-expanded` and `aria-controls`, and collapsed headers retain status/review/failure summaries. Hooks and polling remain in each parent workflow, so hiding a body does not pause processing. Knowledge Library remains the always-visible primary workspace.
- Migration `0015_faq_review_hardening.sql` corrects the pre-existing `0013` schema through composite tenant job/actor/knowledge/document/import foreign keys and explicit review state without modifying an applied migration.
- Live acceptance is `npm.cmd run module3:faq-live`; the cumulative gate is `npm.cmd run verify:module3.4`.

## 12.2 Hierarchical Document Workflow (Implemented)

- Secure uploads tagged `import_kind='document'` accept only PDF, DOCX, TXT, and Markdown and retain the Module 3.2 metadata, signature, size, and checksum verification boundary.
- `pypdf` extracts bounded page-aware PDF text. Encrypted, malformed, extraction-failed, page-limit, text-limit, empty-page, and image-only/OCR-required cases have explicit safe outcomes.
- DOCX is parsed as an untrusted ZIP/XML container with entry, compressed/uncompressed expansion, path, relationship, macro, embedded-object, block, and timeout limits. Headings, paragraphs, lists, and tables retain document order.
- TXT supports UTF BOMs, UTF-8, and a bounded CP1252 fallback. Markdown preserves headings, paragraphs, lists, blockquotes, tables, links as text, code blocks, and escaped HTML without rendering or execution.
- Deterministic chunks retain content hashes, stable UUIDs, heading ancestry, page/block/source locations, parser version/format, token estimates, warnings, and explicit include/exclude review state. No embeddings or model providers are involved.
- The leased worker claims transactionally, recovers stale leases, heartbeats between download and parsing, retries transient infrastructure errors with backoff, fails terminally after attempt five, and makes parser/security failures immediately reviewable as safe terminal job states.
- Authenticated tenant roles can read safe paginated previews. Owner/admin mutations cover metadata and chunk corrections, decisions, confirmation, cancellation, and retry through secure BFF routes.
- Confirmation is transactional and idempotent. A tenant-scoped stable filename identity updates one logical article/policy, creates immutable revisions only when content changes, and preserves `published_version` until an explicit publish.
- Migrations `0016_hierarchical_document_ingestion.sql` and `0017_document_source_identity.sql` add forced-RLS review/source tables, tenant-scoped composite foreign keys, least-privilege grants, and stable revision identity without changing an applied migration.
- Live acceptance is `npm.cmd run module3:docs-live`; the cumulative gate is `npm.cmd run verify:module3.5`.
- The cumulative gate passed on 2026-08-02 with 19 migrations, forced/auth RLS, 47 dashboard tests plus production build, 39 RAG tests, CSV/FAQ regressions, and live MinIO document acceptance. No provider key was introduced.

## 12.3 Embedding and Qdrant Indexing (Implemented)

- `EmbeddingProvider` is a real testable boundary with `embed_documents`, `embed_query`, and metadata for provider, model, dimension, distance, configuration generation, and input modes. Voyage and deterministic test implementations share the indexing business logic.
- Official Voyage documentation was checked on 2026-08-02. The selected production default is `voyage-4-lite`, 1024 dimensions, cosine distance, with `document` and `query` modes. It supports a 32,000-token per-input context, 256/512/1024/2048 dimensions, at most 1,000 texts, and up to 1M aggregate tokens per request. Project defaults are lower: 64 texts and 100,000 estimated tokens.
- PostgreSQL is authoritative. Physical collections are named `tenant_knowledge_g{generation}_{configuration-checksum-prefix}`. Generation metadata records building/active/draining/failed/retired lifecycle, provider/model/dimension/distance/modes, configuration checksum, and activation/retirement timestamps. A completed new generation atomically becomes active while the prior generation remains draining for rollback and explicit cleanup.
- Product, FAQ, and hierarchical document revisions become provider-neutral chunks and traceable payloads. Deterministic UUID point IDs include tenant, revision, and chunk identity. Payload indexes cover tenant, item, revision, chunk, and generation. Every application count, scroll, update validation, and delete path requires tenant context.
- `knowledge_jobs` now has generation, lease, heartbeat, stale recovery, bounded attempts, backoff, cancellation, retryability, checksums, safe errors, and expected/actual counts. Publication and archive scheduling are idempotent. Replacement uploads and count verification complete before active-revision state changes and obsolete tenant-filtered deletion. Stale revisions are rechecked before commit.
- Migrations `0018_embedding_qdrant_indexing.sql`, `0019_embedding_generation_reconciliation.sql`, and `0020_embedding_job_reconciliation_idempotency.sql` add versioned configuration, forced-RLS indexed revision state, tenant-scoped composite foreign keys, least-privilege grants, and narrow security-definer reconciliation/activation functions. Migration `0024_embedding_stale_generation_job_cleanup.sql` cancels queued/processing/failed jobs for superseded draining/retired/failed generations, clears their leases, and makes every future activation perform the same cleanup.
- Authenticated tenant users can view secret-free provider/model/generation/progress status. Owner/admin APIs and secure BFF routes allow failed-job retry and permitted re-indexing. The dashboard renders loading, empty, active/building, pending, failed, terminal-error, and retry states. Status counts and jobs are scoped to the current `tenant_knowledge` building/active generation, never a draining generation.
- `npm.cmd run module3:embedding-live` uses Voyage only when configured with a key; otherwise it deliberately uses deterministic embeddings. On 2026-08-05 real Voyage acceptance passed tenant-filtered search/count, identical SKU isolation, product/FAQ/policy indexing, safe revision replacement, archive deletion, dimensions/counts, generation-switch cleanup, zero current pending work, and idempotent draining.
- The cumulative `npm.cmd run verify:module3.6` gate passed with 22 migrations, environment validation, forced/auth RLS, Qdrant verification, shared/API checks, 49 dashboard tests plus production build, 47 RAG tests, and CSV/FAQ/document/embedding live regressions.

## 12.4 Tenant-Isolated Retrieval (Implemented)

- Internal `POST /v1/retrieval/search` accepts a bounded query, limit, exact-match flag, and kind/category/source/language/availability filters. Tenant identity comes only from required `X-Tenant-ID`; `RAG_INTERNAL_API_KEY` and request IDs remain mandatory.
- The semantic branch resolves the single active generation, verifies it matches configured provider/model/dimension/checksum metadata, calls `EmbeddingProvider.embed_query` in Voyage `query` mode, and searches only the active physical collection with mandatory tenant and generation filters. A minimum semantic score prevents unrelated deterministic results from defeating correct empty responses.
- Migration `0021_tenant_retrieval_lexical_index.sql` adds rebuildable `knowledge_lexical_chunks` with forced RLS, composite tenant foreign keys, GIN full-text search, exact lowercased SKU/product-code/name indexes, filter/lifecycle indexes, current-index backfill, and migration-runner ACL verification.
- Existing generation-aware index/delete jobs replace and remove lexical chunks in the same PostgreSQL lifecycle transaction as indexed-revision activation. PostgreSQL remains authoritative; Qdrant and lexical rows are derived state.
- Semantic and lexical candidates use reciprocal rank fusion with `k=60`, an exact SKU/product-code boost of `1.0`, stable revision/chunk deduplication, deterministic tie-breaking, and a default two-chunk per-item cap. PostgreSQL revalidates published version and active indexed-revision eligibility before semantic evidence is returned.
- Imported catalog/FAQ `source` provenance can be structured. Retrieval normalizes it into `source_location`, keeps the public `source` field a bounded string or `null`, and preserves the provenance through lexical/semantic fusion. This prevents valid imported-product results from failing FastAPI response validation.
- Legacy document `hierarchy_path` and `source_location` values can arrive from PostgreSQL/Qdrant as JSON strings. Retrieval decodes them into native list/object response fields, invalid serialized metadata falls back safely, and future vector payloads decode these fields before indexing. A 2026-08-05 live `product warranties` replay returned the expected hierarchy without response validation errors; 73 RAG tests passed.
- Retrieval hydrates catalog product fields from the active PostgreSQL revision after lifecycle validation. PostgreSQL's structured price, URL, image, stock, and description are authoritative even when an older derived chunk contains stale labeled text.
- Authenticated tenant users access retrieval through `POST /api/v1/tenant/retrieval/search` and `POST /api/bff/tenant/retrieval/search`; existing tenant rate limiting applies. The dashboard inspector renders bounded filters, loading/error/empty states, ranked content, revision/source traceability, and semantic/lexical/combined scores. It does not generate an answer.
- `npm.cmd run verify:module4.1` passed on 2026-08-03 with 23 migrations, 54 RAG tests, 52 dashboard tests plus production build, all Module 3 live regressions, and deterministic live evaluation: Recall@5/10 1.0, MRR 1.0, exact hit rate 1.0, empty correctness 1.0, zero leakage, zero stale results, and 182 ms p95. Real Voyage acceptance remains pending because no real key was configured.
- Module 4.2 adds `apps/rag-service/app/reranking.py` with provider-neutral metadata/results, Voyage `rerank-2.5-lite`, deterministic reranking, strict response validation, bounded 20-candidate/3-result inputs, 10-second timeout, three attempts, and concurrency limits. `strategy=reranked` preserves all Module 4.1 scores/ranks, protects strong exact codes, enforces deduplication/per-item caps, and returns safe hybrid fallback metadata on provider failure. No migration or persistent result storage was added.
- `npm.cmd run verify:module4.2` passed on 2026-08-03 with 67 RAG tests, 53 dashboard tests, Module 3/4.1 regressions, and deterministic/configured Voyage/fallback live passes. Live Recall@3/MRR@3/nDCG@3/rank-1 and exact retention were 1.0 with zero leakage/stale results; configured Voyage p95 was 667 ms reranker / 782 ms end-to-end. Voyage official docs currently recommend `rerank-2.5` and `rerank-2.5-lite`, return `relevance_score` (higher is more relevant), support `top_k`, and cap 2.5-model query length at 8,000 tokens, query+document at 32,000, total rerank input at 600K, and documents at 1,000; local bounds are much lower.

## 12.5 Grounded Answer Generation (Implemented)

- `GenerationProvider.generate(request, route)` is the provider-neutral boundary. `OpenRouterGenerationProvider` owns backend-only authentication, strict JSON Schema requests, timeout/retry classification, selected-model retries, one configured fallback-model attempt, response/usage validation, and sanitized errors. `DeterministicGenerationProvider` supports CI and keyless acceptance.
- Deterministic routing selects `primary` for ordinary product/FAQ questions and `complex` for policy/article evidence, comparisons, multiple products, multi-source or long queries, and requests for deeper explanation. Browser clients cannot submit model IDs. Safe routing reasons are returned for testing and telemetry.
- Official OpenRouter documentation and the live model catalog were checked on 2026-08-04. Configurable defaults are `google/gemini-2.5-flash-lite` (primary), `google/gemini-2.5-pro` (complex), and `openai/gpt-oss-20b` (fallback). All three advertise structured outputs. Catalog context/output limits are respectively 1,048,576/65,535, 1,048,576/65,536, and 131,072/131,072 tokens; local generation remains capped at 1,200 output tokens.
- Requests use non-streaming `POST /api/v1/chat/completions`, `response_format.type=json_schema`, strict mode, `provider.require_parameters=true`, low variance, bounded output, versioned Module 4.3 prompt policies, and evidence serialized as explicitly untrusted data. Hidden reasoning is not requested. Optional attribution uses only configured application title/site URL.
- Module 4.3 remains authoritative for product cards and all product facts plus support/fallback/handoff decisions. Generated cards are rejected and discarded. Finalization restores deterministic cards and canonical citations, and rejects unknown references, unsupported numeric/availability/product-code claims, invented URLs, HTML/script injection, internal prompt/reasoning disclosure, invalid JSON/schema, and state/fallback tampering.
- Product evidence sent to generation replaces labeled product lines with authoritative structured card values, and the OpenRouter request includes the exact required fallback and handoff values. Availability validation treats supported `in stock`/`available` wording as equivalent while rejecting opposite states. Safe validation reasons are exposed for diagnosis while unknown errors remain collapsed. A 2026-08-05 live product-details replay of `NS-STAND-410` completed in one OpenRouter attempt with description, `29.99 USD`, stock, SKU, category, approved URL data, and citation `e1`; the prior `GENERATED_OUTPUT_REJECTED` path did not recur.
- `no_evidence`, `conflicting_evidence`, `unsafe_product_data`, and `human_handoff` skip provider calls. Timeout, network, 429, and 5xx failures are retryable; authentication, credit, invalid request/model/schema, and invalid structured output failures are not. Exhausted or invalid generation returns a safe deterministic fallback, so OpenRouter is not a response availability dependency.
- Authenticated routes are `POST /api/v1/tenant/assistant/respond` and `POST /api/bff/tenant/assistant/respond`. Existing authentication, tenant rate limiting, request IDs, and HttpOnly BFF credentials remain in force. Responses include only finalized content and safe provider/model/route/request-ID/token/latency/attempt/fallback metadata.
- The retrieval inspector adds a Generate answer action and completed/skipped/fallback/provider-error/invalid-output presentation with validated answer, approved citations, deterministic cards, route/model, prompt/completion/total tokens, generation/end-to-end latency, attempts, and fallback-model status.
- `npm.cmd run module4:generation-live` passed deterministic provider-contract acceptance and a real configured OpenRouter structured-output call on 2026-08-04. `npm.cmd run verify:module4.4` passed shared/API checks, dashboard typecheck/lint/57 tests/production build, deterministic acceptance, and real OpenRouter acceptance. Requested Module 3.6 and Modules 4.1-4.3 cumulative regressions also passed. No migration or usage/cost persistence was added.

## 12.6 Conversation Memory and Playground (Implemented Module 4.6)

- PostgreSQL is the authoritative durable store for tenant customers/identities, conversations, ordered encrypted messages, summaries, citations, state events, retention deadlines, and Module 4.5 usage-ledger linkage. Migration `0025_conversation_core.sql` is applied and checksum-verified.
- Redis holds only rebuildable TTL hot context, per-conversation generation locks, coordination, and idempotency assistance. Redis loss or restart falls back to PostgreSQL without losing conversation history.
- Qdrant remains the store for published business knowledge. Raw conversation transcripts must not be added to the existing knowledge collection or treated as verified company evidence.
- OpenRouter and future generation providers remain stateless. The application assembles bounded context from a versioned structured rolling summary, approximately 8-12 recent relevant turns within a token ceiling, the current message, and fresh RAG evidence.
- Customer preferences and prior conversational claims are context, not authoritative business facts. Prices, availability, policies, product links, and other company facts must be retrieved again from the current published knowledge revision for every answer.
- Retention is configurable and enforced with explicit expiration timestamps, user-visible archive/reset/delete controls, and an idempotent hard-purge worker that also clears associated Redis state. Archive is not deletion.
- Local encrypted persistence requires the dedicated `CONVERSATION_ENCRYPTION_KEY`; it never reuses MFA or JWT keys. Production must replace the local static-key scheme with per-tenant envelope encryption backed by the deployment KMS/key manager.
- Mem0, Zep, provider-managed threads, a separate semantic memory collection, and cross-conversation personalization are deferred until opt-in consent, inspection, correction, export, deletion, retention, and tenant-isolation requirements are designed and tested.
- Module 4.6 stores and audits `bot_active` / `human_takeover` state and exposes an authenticated tenant playground. Human operations now live in Module 5; public anonymous widget identity remains Module 6 and WhatsApp identity/onboarding remains Module 7.

## 12.7 AI Conversation and Sales Orchestration (Implemented Module 4.7)

- One Express/TypeScript `AgentOrchestrator` owns assistant turns. It combines a bounded intent router, explicit policy, sales state, typed tools, the existing grounded response validator, usage attribution, and append-only decisions/events. No autonomous-agent framework was added.
- Strict shared `assistant-turn-v1` contracts distinguish social, grounded, clarification, action, handoff, and boundary turns. Only grounded turns contain `GroundedResponse`, so citation, product-card, tenant, lifecycle, and hallucination defenses remain authoritative.
- Obvious social/human/product/support/comparison signals use deterministic bounded routing. Greetings skip Voyage, retrieval, and OpenRouter, but still consume the existing one logical monthly quota unit with explicit zero provider cost. Ambiguous messages use a structured low-cost OpenRouter boundary when configured or clarify safely.
- Migration `0026_ai_sales_orchestration.sql` adds forced-RLS assistant profiles, conversation sales/agent state, append-only turn decisions, and append-only conversion events. Migration `0027_orchestration_history_maintenance.sql` permits only established purge/security-maintenance cascade cleanup while preserving normal append-only behavior.
- Customer goals/preferences may be stored only as encrypted `customer_context_only` state. They are never business evidence. Prices, availability, policies, URLs, and product facts continue to require fresh current published knowledge.
- Typed tools are `knowledge.search`, `products.compare`, `handoff.check_availability`, and `handoff.request`. Each has Zod boundaries, role authorization, a timeout, safe errors, idempotent/audit metadata, and logical-turn usage attribution. Tools cannot call arbitrary model-selected URLs or receive credentials.
- `NO_EVIDENCE` now becomes one honest clarification and never changes handling mode. Explicit human requests create a durable unassigned handoff request (`assigned=false`) while the bot stays active; Module 5 now owns live presence, assignment, human replies, and Return to AI.
- Tenant assistant profiles support name, company identity, tone, response length, welcome/goodbye behavior, locales, sales objective, CTA/handoff wording, and enabled capabilities. Owner/admin mutation and audit logging are enforced in API/BFF; other authenticated roles are read-only. Arbitrary system prompts are not supported.
- The playground shows safe intent, sales-stage, next-action, CTA, handoff-requested, usage, and provider diagnostics in collapsible UI, suppresses duplicate fallback text, and retains XSS-safe text rendering and responsive behavior.
- Query-embedding network/temporary-provider failures can fall back to PostgreSQL lexical evidence after the existing tenant/generation/publication validation. Authentication, configuration, and malformed-output embedding errors remain hard failures.
- Final `verify:module4.7` passed on 2026-08-08 in 8m24s with the complete Module 3 and Module 4.1-4.6 regression chain, configured Voyage/OpenRouter, 29 migration files, forced/auth RLS, 74 RAG tests, 71 dashboard tests/build, and deterministic greeting, discovery, recommendation, comparison, CTA, support, complaint, ambiguity, no-evidence, handoff, timeout, idempotency, concurrency, Redis reconstruction, encrypted persistence, decision/conversion integrity, and purge checks.

## 13. RAG and Chunking Decisions

The target is a high-accuracy, manageable RAG system, not a single generic text splitter.

### Domain-Aware Parsing

- **Product/catalog**: one normalized product entity per atomic chunk, preserving SKU, category, price, currency, availability, image and buy link as structured attributes.
- **FAQ**: keep question and answer together as one atomic semantic unit; preserve category/source/revision metadata; detect duplicates/conflicts for review.
- **Policies/articles/docs**: parse to a structural representation and use hierarchical section chunks that preserve heading ancestry and source location. Use bounded overlap only where semantic continuity requires it.
- **Web content, later**: strip boilerplate and split semantically by page/section/heading while retaining canonical URL and freshness metadata.

There is no universally most accurate fixed-size chunking method. The chosen approach is structure-aware, domain-aware, metadata-rich, and evaluated on real questions. Deterministic preview behavior exists in `apps/rag-service/app/chunking.py`; ingestion parsers must reuse or intentionally evolve its contracts.

Each future vector payload should include enough identity and filtering data to trace the answer and safely replace vectors, such as:

```text
tenant_id, knowledge_item_id, revision_id, document_id, chunk_id,
chunk_type, content, source metadata, hierarchy/category/product attributes,
embedding_provider, embedding_model, embedding_dimension, indexed_at
```

Do not put secret or unnecessary sensitive data in Qdrant payloads.

### Retrieval Direction

- Strict tenant filters, active-generation semantic search, lexical/exact retrieval, metadata filters, lifecycle revalidation, traceable evidence, and deterministic quality evaluation are implemented in Module 4.1.
- Cross-encoder/reranker after initial retrieval, followed by a small high-confidence context set, is implemented in Module 4.2.
- Grounded answer generation, approved citations, deterministic product cards, explicit missing-information fallback, and provider/model failure fallback are implemented in Module 4.4.
- Token/cost/latency logging and safe caching only after correctness is established.

## 14. Embedding and Model Provider Rules

Voyage is integrated for production embeddings behind the provider-neutral boundary. The default is `voyage-4-lite` at 1024 dimensions with cosine distance. A deterministic provider is used for tests and keyless local acceptance. OpenRouter is integrated behind the separate Module 4 generation boundary and is not required by Module 3.

Store provider, model, dimension, distance metric, normalization/config version, input modes, and collection generation with indexed records/jobs. Domain/job/Qdrant naming must remain provider-neutral.

Never mix vectors from different embedding models or dimensions in one active Qdrant collection. A provider/model/dimension change requires:

1. Create a new versioned collection or index generation.
2. Embed all currently published revisions with the new configuration.
3. Validate count, tenant filters, retrieval quality, failure recovery, and cost.
4. Atomically switch active collection metadata/config.
5. Retain the old collection for rollback during a bounded period.
6. Remove it only after acceptance and an explicit cleanup decision.

Voyage requires backend-only `VOYAGE_API_KEY`; never place it in `NEXT_PUBLIC_*`, API responses, logs, or Qdrant payloads. Module 4.4 adds backend-only `OPENROUTER_API_KEY`; it must never enter browser bundles, API responses, logs, or stored prompts/provider bodies.

### Usage and Provider Cost Metering

- A required caller-generated UUID `operation_id`, not optional/regenerated `X-Request-ID`, is the logical assistant idempotency key. Provider request IDs add a second uniqueness boundary.
- `usage_request_ledger` is durably reserved before retrieval/provider work. Every accepted logical assistant request consumes one monthly quota unit, including skipped, deterministic, invalid-output, fallback, and provider-error outcomes; the same operation never consumes twice.
- The effective monthly limit is the lower of tenant `monthly_message_quota` and plan `monthly_messages`. Optional `settings.ai_budget_usd` is owner/admin controlled and uses a conservative known-model reservation under the tenant lock to protect concurrent budget checks.
- `usage_logs` is append-only attempt history. It stores tenant/operation/provider/model/status/request identifiers, token counts, latency, failures/fallback, cost status, and pricing snapshot only. It never stores prompts, queries, evidence, answers, vectors, provider bodies, credentials, revenue, invoices, markup, or customer prices.
- Validated OpenRouter-reported cost is `actual`. Otherwise known models use exact `NUMERIC(20,12)` estimates from OpenRouter pricing snapshot `openrouter-2026-08-04-v1`, effective 2026-08-04. Unknown pricing is `unavailable`, never zero; deterministic/skipped work is explicitly `not_applicable`.
- Current Voyage embedding/rerank responses do not expose reliable usage through the service boundary, so no Voyage tokens or costs are invented or persisted.

## 15. API and BFF Conventions

- Core API prefix is `/api/v1`.
- Tenant routes live under `/api/v1/tenant`; platform routes under `/api/v1/platform`; authentication/account routes under `/api/v1/auth`.
- Validate DTOs with shared Zod schemas where appropriate and keep browser-safe exports in `packages/shared/src/browser.ts`.
- Route middleware order should authenticate, establish live authorization/tenant context, apply tenant limits, then execute validated business logic.
- Use consistent status codes and safe error bodies. Do not pass database/provider errors directly to clients.
- Generate/forward `X-Request-ID`; logs should eventually be structured JSON with request/trace ID, tenant ID where applicable, status, and duration.
- Dashboard browser code calls `/api/bff/...`, not the Express API directly for authenticated workflows.
- Server-only BFF helpers own token refresh and backend communication; secrets and backend JWTs must not enter client bundles.
- Axios and TanStack Query are used for client calls/cache; React Hook Form and Zod are used for forms/validation.
- After a mutation, invalidate/refetch only relevant query keys and render explicit loading, empty, success, and error states.
- Test authorization directly at the API/BFF boundary; UI visibility is not a security control.

## 16. Frontend and Design Conventions

- Next.js App Router with server/client boundaries kept intentional.
- Tailwind CSS 4 with shared theme tokens in `apps/dashboard/src/app/globals.css`.
- Reusable primitives live under `components/ui`; feature orchestration belongs in feature components, not giant pages.
- Tenant console and platform console remain visually and logically distinct.
- Existing direction is a smooth premium SaaS UI: restrained color, generous spacing, rounded surfaces, clear hierarchy, accessible contrast, responsive navigation, and useful empty/loading/error feedback.
- Preserve light/dark theme support and mobile behavior.
- Use Lucide icons consistently, Sonner for notifications, Recharts for charts, and reusable cards/tables/forms instead of one-off patterns.
- Accessibility remains part of acceptance: semantic controls, labels, focus behavior, keyboard use, and readable states.
- Add focused Vitest/Testing Library coverage next to feature components. Use Playwright when a true browser flow adds value; it is not required for every slice.
- Never expose a secret through a client component, public environment variable, rendered response, test log, or source map.

## 17. Background Job Reliability

All durable workers—email, parsing, embedding, indexing, deletion, and future follow-up—should follow the established reliability pattern:

- Persist state before asynchronous work begins.
- Claim work transactionally, commonly with `FOR UPDATE SKIP LOCKED` or an equivalent single-owner mechanism.
- Use lease owner/time, heartbeat where work may be long, and stale-lease recovery.
- Bound attempts and use exponential backoff with a maximum delay and optional jitter.
- Distinguish retryable infrastructure/provider failures from permanent validation failures.
- Make work idempotent so a crash after an external side effect does not create duplicates.
- Record safe progress stage, attempt count, next attempt time, timestamps, and sanitized error summary.
- Check cancellation and current revision/publication state before committing derived results.
- Use deterministic vector IDs or generation-aware replacement so retries do not duplicate chunks.
- Emit request/job correlation identifiers and metrics without logging payload secrets or customer-sensitive content.
- Provide an operator-visible retry/review path rather than silently losing failed work.

Proactive customer follow-up is a future product capability, not currently built. It requires explicit consent, channel policy/WhatsApp template compliance, frequency caps, quiet hours/time zones, opt-out/suppression, durable scheduling, attribution, and human-visible audit/history before sending any message.

## 18. Environment Configuration

Templates: root `.env.example` and `apps/dashboard/.env.example`. Actual `.env` files are local and must never be printed, committed, copied into prompts, or documented with values.

### Core/API

- `NODE_ENV`, `PORT`, `API_PUBLIC_URL`, `API_INTERNAL_URL`
- `CORS_ORIGINS`, `APP_WEB_URL`, `DEPENDENCY_TIMEOUT_SECONDS`

### PostgreSQL

- `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`
- `APP_DB_USER`, `APP_DB_PASSWORD`, `DATABASE_URL`
- `MIGRATION_DATABASE_URL`

### Redis and Qdrant

- `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_URL`
- `QDRANT_HOST`, `QDRANT_PORT`, `QDRANT_URL`, `QDRANT_API_KEY`

### Authentication and Email

- Tenant: `JWT_SECRET`, `JWT_REFRESH_SECRET`, expiry, issuer, audience
- Platform: `PLATFORM_JWT_SECRET`, `PLATFORM_JWT_REFRESH_SECRET`, expiry, issuer, audience
- `MFA_ENCRYPTION_KEY` — stable secret, minimum 32 characters
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `REQUIRE_EMAIL_VERIFICATION`, `RESEND_API_KEY`, `EMAIL_FROM`

### Dashboard

- `API_INTERNAL_URL`
- `OBJECT_STORAGE_PUBLIC_ORIGIN` - server-only origin added to the dashboard CSP for direct presigned uploads; local development uses `http://127.0.0.1:9000`
- `NEXT_PUBLIC_APP_NAME`
- `NEXT_PUBLIC_GOOGLE_CLIENT_ID` — same Google Web Client ID as backend; this ID is public by design

### RAG and Storage

- `RAG_URL`, `RAG_PORT`, `RAG_INTERNAL_API_KEY`
- `S3_ENDPOINT`, `S3_BUCKET_NAME`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`. Local host-run API development uses `http://127.0.0.1:9000` because Docker publishes MinIO on IPv4 loopback; signing local browser uploads for `localhost` can fail on systems that resolve it to IPv6 first.
- FastAPI worker settings have safe defaults in `apps/rag-service/app/config.py`; production values should be explicit where operational tuning matters.
- Document worker tuning uses `DOCUMENT_WORKER_ENABLED`, poll/stale timing, file/page/text/block/DOCX expansion limits, and `DOCUMENT_PROCESSING_TIMEOUT_SECONDS`. These are operational bounds, not secrets.

### Embedding Provider

- `EMBEDDING_PROVIDER=voyage`, `EMBEDDING_MODEL=voyage-4-lite`, `EMBEDDING_DIMENSION=1024`, and backend-only `VOYAGE_API_KEY` configure production embeddings.
- Bounded operational settings cover texts/tokens per request, concurrency, provider timeout/retries, Qdrant upsert size, chunks per job, and worker poll/stale intervals. Deterministic mode is for tests/keyless acceptance, not production retrieval quality.

### Generation Provider

- `GENERATION_PROVIDER=openrouter` selects production generation; `deterministic` is for tests/keyless acceptance.
- Backend-only `OPENROUTER_API_KEY` authenticates OpenRouter. Configurable model variables are `OPENROUTER_PRIMARY_MODEL`, `OPENROUTER_COMPLEX_MODEL`, and `OPENROUTER_FALLBACK_MODEL`.
- `GENERATION_TIMEOUT_SECONDS`, `GENERATION_MAX_ATTEMPTS`, and `GENERATION_MAX_OUTPUT_TOKENS` bound calls. Optional safe attribution uses `OPENROUTER_APP_NAME` and `OPENROUTER_SITE_URL`.

Use independently generated values for every secret category. Production secrets belong in a secret manager, not source control.

## 19. Local Startup and Shutdown

Prerequisites: Node.js/npm, Docker Desktop, and available ports 3000, 4000, 5432, 6379, 6333/6334, 8000, 9000, and 9001.

First setup or dependency refresh:

```powershell
npm.cmd install
npm.cmd run docker:up
npm.cmd run db:migrate
```

Normal development:

```powershell
# Terminal 1: infrastructure plus RAG/CSV worker
npm.cmd run docker:up

# Terminal 2: Express API
npm.cmd run dev:api

# Terminal 3: Next.js dashboard
npm.cmd run dashboard:dev
```

`dashboard:dev` does not automatically start the API. `docker:up` starts PostgreSQL, Redis, Qdrant, MinIO, and the containerized RAG service; the Express API and dashboard are separate commands.

Shutdown infrastructure:

```powershell
npm.cmd run docker:down
```

Local URLs:

- Dashboard: `http://localhost:3000`
- API: `http://localhost:4000`
- API health: `http://localhost:4000/health`
- RAG service: `http://localhost:8000`
- RAG health: `http://localhost:8000/health`
- MinIO API: `http://localhost:9000`
- MinIO console: `http://localhost:9001`
- Qdrant dashboard: `http://localhost:6333/dashboard`

If a port is occupied, inspect the owning PID before stopping it. Do not assume starting the dashboard owns or should kill backend processes.

## 20. Verification Matrix

Start with the narrowest relevant command, then run the cumulative gate when the slice is ready.

| Scope | Command | Runtime needs |
|---|---|---|
| Environment | `npm.cmd run env:verify` | configured root `.env` |
| Migrations | `npm.cmd run db:migrate` | PostgreSQL |
| General tenant RLS | `npm.cmd run db:verify-rls` | migrated PostgreSQL |
| Auth RLS/ACL | `npm.cmd run db:verify-auth-rls` | migrated PostgreSQL |
| Redis | `npm.cmd run redis:verify` | Redis |
| Qdrant | `npm.cmd run qdrant:verify` | Qdrant |
| Dashboard | `npm.cmd run dashboard:verify` | static; runs typecheck, lint, tests, build |
| Modules 1-2 | `npm.cmd run verify:module2` | Docker services/database |
| Tenant/platform | `npm.cmd run verify:module2.5` | Docker services/database |
| Account security | `npm.cmd run verify:module2.6` | Docker services/database |
| Production security | `npm.cmd run verify:module2.8` | Docker services/database |
| RAG service | `npm.cmd run verify:module3.1` | Docker build/run |
| CSV live acceptance | `npm.cmd run module3:csv-live` | API dependencies, PostgreSQL, MinIO, RAG service |
| Module 3.3 cumulative | `npm.cmd run verify:module3.3` | full local stack |
| FAQ live acceptance | `npm.cmd run module3:faq-live` | API dependencies, PostgreSQL, MinIO, RAG service |
| Module 3.4 cumulative | `npm.cmd run verify:module3.4` | full local stack |
| Document live acceptance | `npm.cmd run module3:docs-live` | API dependencies, PostgreSQL, MinIO, RAG service |
| Module 3.5 cumulative | `npm.cmd run verify:module3.5` | full local stack |
| Embedding live acceptance | `npm.cmd run module3:embedding-live` | PostgreSQL, Redis, Qdrant, MinIO, API, RAG service |
| Module 3.6 cumulative | `npm.cmd run verify:module3.6` | full local stack; deterministic fallback without Voyage key |
| Retrieval live acceptance | `npm.cmd run module4:retrieval-live` | full local stack; deterministic fallback without Voyage key |
| Module 4.1 cumulative | `npm.cmd run verify:module4.1` | full local stack and Module 3 regressions |
| Reranking live acceptance | `npm.cmd run module4:rerank-live` | full local stack; deterministic, configured Voyage, and safe fallback passes |
| Module 4.2 cumulative | `npm.cmd run verify:module4.2` | full local stack and Module 3/4.1 regressions |
| Grounded contract acceptance | `npm.cmd run module4:grounded-live` | static deterministic contract validation; no provider |
| Module 4.3 focused gate | `npm.cmd run verify:module4.3` | shared/API contract build and deterministic validation |
| Generation acceptance | `npm.cmd run module4:generation-live` | deterministic always; real OpenRouter only with backend key and verified model IDs |
| Module 4.4 focused gate | `npm.cmd run verify:module4.4` | shared/API/dashboard plus deterministic and configured real generation acceptance |
| Usage live acceptance | `npm.cmd run module4:usage-live` | PostgreSQL; deterministic fixtures, no provider key |
| Module 4.5 cumulative | `npm.cmd run verify:module4.5` | migrations/RLS/ACL, Module 4.4 regressions, dashboard, usage acceptance |
| Conversation live acceptance | `npm.cmd run module4:conversation-live` | PostgreSQL, Redis, Qdrant, deterministic plus configured OpenRouter conversation turns |
| Module 4.6 cumulative | `npm.cmd run verify:module4.6` | full Module 3/4 regressions, dashboard, provider acceptance, conversation security/retention |
| Agent orchestration acceptance | `npm.cmd run module4:agent-live` | PostgreSQL/Redis plus deterministic and configured OpenRouter turns; restores normal RAG config |
| Module 4.7 cumulative | `npm.cmd run verify:module4.7` | migrations/RLS/Qdrant, shared/API/dashboard, RAG and orchestration acceptance |

Also run `git diff --check` before handoff. Do not claim a live gate passed unless it ran successfully in the current implementation state or the task tracker explicitly records prior acceptance.

## 21. Project Best Practices

- Fix root causes and keep changes focused; do not refactor unrelated code during a feature slice.
- Preserve unrelated dirty-worktree changes and inspect the diff before editing overlapping files.
- Use `apply_patch` for intentional source/document edits.
- Keep TypeScript strict and prefer explicit domain names over clever abstractions.
- Validate untrusted data and external responses; bound memory, time, rows, cells, retries, and payload sizes.
- Keep secrets server-side and redact sensitive logs.
- Enforce authorization in API/service/database layers, not only frontend controls.
- Add RLS, grants, indexes, foreign-key integrity, idempotency, and audit behavior in the same slice as a tenant table.
- Keep migrations immutable and acceptance scripts cumulative.
- Add tests beside existing test patterns; include negative authorization, idempotency, failure, and cross-tenant cases.
- Build UI, BFF, API, persistence, and live acceptance together for user-visible workflows.
- Mention required API keys/configuration exactly when a feature starts needing them.
- Update documentation and task status only to match verified behavior.
- Do not run `npm audit fix --force`.

## 22. Known Risks and Technical Debt

- Next.js 16.2.12 currently embeds advisory-affected PostCSS 8.4.31 and Sharp 0.34.5. npm proposes an unsafe downgrade to Next.js 9 through forced audit remediation. Recheck patched stable releases during dependency maintenance; meanwhile avoid untrusted CSS processing and unnecessary image transformations.
- The repository contains older model/provider/version examples that are no longer authoritative.
- Module 3 real Voyage embedding acceptance has passed, but production-scale quality, latency, provider quota/billing behavior, and failure rates remain deployment risks.
- Module 4.1 retrieval is implemented, but its fixture remains intentionally small; broader tenant-domain evaluation is still required before release.
- Module 4.2 real Voyage acceptance passed with `rerank-2.5-lite`; provider quota/billing behavior and production-scale quality remain deployment risks. The normal pipeline uses safe hybrid fallback for provider failures.
- Module 4.4 real OpenRouter structured generation passed with the configured provider, but production-scale quality, latency, quota, regional availability, model/provider drift, and billing behavior remain deployment risks. Conservative validation can intentionally fall back on legitimate phrasing that introduces unsupported numbers, availability terms, URLs, or product codes.
- One final real-provider regression returned transient invalid JSON after two earlier passes; an immediate retry passed. The application safely classifies and meters such output as `invalid_output`, but provider structured-output consistency remains an operational risk.
- OpenRouter estimates depend on the checked-in versioned pricing snapshot when a validated actual provider cost is absent. Provider price changes require a new pricing version; unknown models remain unavailable. Budget reservations are deliberately conservative and may reject a request whose eventual actual cost would have fit.
- The durable ledger makes an interrupted post-provider write observable and prevents an unsafe duplicate operation, but exact token/cost recovery still depends on the provider returning retrievable usage for that request ID.
- OCR remains out of scope; scanned image-only PDFs fail explicitly and require a future approved OCR workflow.
- Conversation persistence is locally encrypted, but production KMS-backed envelope encryption, key rotation/re-encryption, restore drills, and retention-worker monitoring remain deployment work. Full production observability, consent/follow-up compliance, and real-world/native-speaker response-quality evaluation remain future risks; the in-process quality gate and one-repair path are implemented.
- Module 4.7 intent classification uses conservative deterministic signals and a low-cost structured provider for ambiguity. Production multilingual evaluation, intent drift monitoring, classifier pricing/version tracking, tool latency SLOs, and broader domain conversation fixtures remain necessary.
- Local development uses MinIO; production S3/R2 permissions, encryption, lifecycle/retention, CORS, and recovery must be deployment-tested.

## 23. Module 5.3 Handoff Policy and Triggers

Modules 5.1, 5.2, and 5.3 are complete. Migration `0031_handoff_policy_and_trigger_state.sql` adds forced-RLS tenant policy and bounded trigger state. Deterministic, versioned decisions cover explicit requests, repeated low confidence/no evidence/provider failures, complaints, sensitive actions, and authorized manual requests. They select only an active compatible queue, expose aggregate effective availability, reuse unresolved requests by operation ID, preserve safe events, audit cancellation, and keep conversations `bot_active` with no assignment or takeover. Policy APIs are `/api/v1/tenant/handoff-policy` and conversation handoff/cancel routes; the authenticated console is `/dashboard/handoff-policy`. Verify with `npm.cmd run verify:module5.3`. Automatic routing, assignment acceptance, takeover, inbox, realtime, widget, WhatsApp, and Flow Builder remain deferred.

## 24. Module 5.4 Eligibility and Automatic Routing Engine
The worker's cross-tenant claim primitive is the separate immutable migration `0033_routing_worker_claim.sql`.

Module 5.4 is complete while Module 5 remains incomplete. Immutable migration `0032_automatic_routing_engine.sql` adds `routing_queue_cursors` with forced RLS, assignment `routing_strategy`/bounded metadata/reservation units, handoff reassignment attempt/backoff state, and routing indexes. `RoutingService` is provider-neutral and runs inside `withTenantContext`; pending requests are locked with `FOR UPDATE SKIP LOCKED`, ordered urgent/high/normal/low then deadline, enqueue time, and stable ID. Eligibility requires active tenant user/profile, agent role and assignment opt-in, active queue membership, compatible channel and locale, required skills, available presence, fresh PostgreSQL heartbeat (Redis remains acceleration only), configured timezone working hours, and capacity. Least-loaded compares active workload/capacity ratios with preferred-skill and ID tie-breaks. Round-robin persists a tenant/queue cursor across restarts and Redis loss. Offers are idempotent, reserve one workload unit, create bounded safe operational metadata and acceptance leases, and never switch `conversations.handling_mode` to `human_takeover`; expired offers decrement reservations, append an immutable event, requeue with capped exponential backoff, and remember the previous agent. `RoutingWorker` uses `ROUTING_WORKER_ENABLED`, `ROUTING_POLL_SECONDS`, and `ROUTING_BATCH_SIZE`, catches cycle errors, and has graceful stop behavior. Authenticated owner/admin routing diagnostics and one-shot routes are exposed under `/api/v1/tenant`; the existing `(console)/dashboard/queues` workspace shows eligible, queued, offer, and strategy counts. Verification: `npm.cmd run module5.4:verify --workspace=apps/api`, shared/API/dashboard typechecks, and `git diff --check` passed. Full `verify:module5.4` also runs cumulative 5.1-5.3 and local database/dashboard gates when dependencies are available. No new secret was introduced.

Routing ACL follow-up: immutable migration `0038_routing_worker_claim_acl.sql` grants the bounded `claim_routing_tenants(INTEGER)` SECURITY DEFINER function to the application role, and bootstrap ACL reconciliation preserves the grant. Migration `0039_routing_orphan_repair.sql` removes unreachable tenant-owned rows left by historical live-test cleanup and hardens tenant claiming with a tenant-registry join. Module 5.5/5.6 live cleanup now deletes all fixture rows explicitly before tenant rows while triggers are disabled, preventing new orphans.

## 25. Module 5.5 Handoff and Takeover State Machine

Module 5.5 is complete while Module 5 remains incomplete. `TakeoverStateMachineService` owns the authoritative transactional takeover projection and authenticated transitions. Strict shared contracts cover takeover state, safe reason codes, accept/decline, snooze/resume, transfer, resolve/reopen, handback, and customer-safe status. Operation UUIDs are required and persist immutable fingerprints plus original results. Acceptance preserves the routing reservation and is limited to the offered profile's active tenant user; decline/expiry requeue with one release; atomic transfer records intent before replacing the accepted assignment; resolve releases work; reopen never restores history; handback releases the owner, adds an encrypted bounded non-authoritative summary and customer-visible system event, and returns to `bot_active`.

Migration `0034_handoff_takeover_state_machine.sql` adds state/version fields, forced-RLS transition replay, transfer intent, and encrypted handback memory. Live testing found the application ACL did not include new state tables and that Module 5.2 had denied assignment updates despite requiring status transitions. Immutable follow-ups `0035_handoff_takeover_application_acl.sql` and `0036_assignment_transition_application_acl.sql`, plus bootstrap ACL reconciliation, correct this while deletes remain denied and the `0030` terminal-history trigger remains active. No applied migration was modified and no new environment variable was added.

AI suppression persists customer messages but bypasses context retrieval, RAG, orchestration, provider calls, and quota reservation when takeover is already active. Finalization revalidates handling mode and suppresses late output while preserving actual provider metering. Handback context is encrypted with `CONVERSATION_ENCRYPTION_KEY`, bounded within the existing memory budget, excluded from internal notes, removed by conversation purge, and never replaces fresh published-knowledge retrieval. The existing `(console)/dashboard/playground` displays safe handling state and remains writable during takeover. No duplicate dashboard route/layout, inbox, human reply delivery, WebSocket, or forced supervisor workflow was created.

Focused static and live acceptance is `npm.cmd run module5.5:verify --workspace=apps/api`; cumulative verification is `npm.cmd run verify:module5.5`.

## 26. Module 5.6 Human-Agent Inbox and Conversation Workspace

Module 5.6 is complete while Module 5 remains incomplete. `InboxService` centrally defines assigned-to-me, offered-to-me, unassigned, waiting, active, snoozed, resolved, and archived views from authoritative conversation, handoff, assignment, queue, and takeover state. Strict shared Zod contracts bound filters, page size, opaque cursor, summaries, history, diagnostics, customer identity, and workspace detail. PostgreSQL performs filtering and pagination before authorized decryption; list responses never load transcripts. Immutable migration `0037_human_agent_inbox_indexes.sql` adds state, queue, snooze, assignee, handoff-wait, and tag indexes plus the application read grant needed for summaries/citations. No applied migration was edited and no environment variable was added.

Authorization is enforced in the API. Owners/admins receive tenant operational detail without agent impersonation. Assigned and actively offered agents receive their authorized workspace; eligible unassigned agents receive redacted queue metadata; unrelated agents and cross-tenant requests are concealed; viewers are metadata-only and read-only. The existing message, note, and tag routes now call the same authorization boundary, closing a legacy bypass. Transcript, rolling summary, customer context, handback memory, and notes decrypt only after authorization and only in bounded responses.

The only inbox page is `apps/dashboard/src/app/(console)/dashboard/inbox/page.tsx`. It inherits the existing DashboardLayout/AppShell and navigation, uses React Query and same-origin BFF routes, and provides compact master-detail desktop layout, list-first mobile navigation, filters/reset, stale refresh, loading/error/empty/load-more states, literal plain-text message rendering, citations/product summaries, role-safe details, notes, and Module 5.5 actions. Each visible action creates one UUID at the user-action boundary and carries it unchanged through the request; no optimistic transition is fabricated. There is no human reply composer, claim, WebSocket, Redis pub/sub, typing/read receipt, force action, or analytics work.

Focused static and live PostgreSQL acceptance is `npm.cmd run module5.6:verify --workspace=apps/api`; cumulative verification is `npm.cmd run verify:module5.6`. The live fixture covers views, filters, stable cursor pages, assigned/offered access, eligible/viewer redaction, unrelated/cross-tenant concealment, encrypted notes/summaries, literal XSS payloads, and a 60-message transcript boundary. Module 5.7 is the next slice.

## 27. Archived Module 5.7 Agent Actions and Human Reply Delivery Prompt

```text
You are continuing development of the repository at D:\01 TrpleWLabs\chatbot.

First read brain.md completely. Then inspect the current code, TASKS.md, and DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md. Treat current code and immutable migrations as the source of truth. Preserve all unrelated dirty-worktree changes and never expose any .env values or secrets.

Current state: Modules 1-4.7 and Modules 5.1-5.6 are complete. Module 5 remains incomplete. Module 5.6 added the centralized `InboxService`, immutable migration `0037_human_agent_inbox_indexes.sql`, strict inbox/filter/cursor/workspace contracts, role-redacted tenant authorization, paginated transcript access, encrypted summaries/notes/handback display, assignment/handoff history, same-origin BFF routes, and the single inherited `/dashboard/inbox` workspace. `TakeoverStateMachineService` remains the only takeover mutation boundary. Verify the baseline with `npm.cmd run verify:module5.6`.

Implement Module 5.7 only: Agent Actions and Human Reply Delivery. Extend the existing inbox under `apps/dashboard/src/app/(console)/dashboard/inbox/page.tsx`; do not create another dashboard route, layout, AppShell, navigation, or inbox. Reuse the current authorization, pagination, message rendering, notes/tags, BFF, and React Query boundaries.

Add an atomic, tenant-isolated claim operation for eligible unassigned work. Competing claims must lock authoritative rows, allow exactly one winner, validate active membership/profile/queue eligibility/capacity, reserve workload exactly once, create immutable assignment/operational history, enter human takeover through `TakeoverStateMachineService`, and support replay with a caller UUID operation ID. Owners/admins must not claim by impersonating an agent. Viewers, platform credentials, unrelated agents, stale sessions, inactive users, and suspended tenants are denied and cross-tenant existence is concealed.

Add full human reply persistence and channel-neutral delivery contracts. Only the active accepted assignment owner may send. Persist encrypted ordered `human` messages transactionally with a client-generated UUID operation ID, strict bounded text input, retention linkage, deterministic sequence allocation, and duplicate replay. AI must remain suppressed. Define durable outbound delivery state, attempt history, safe failure codes, retry/backoff, and provider-neutral adapter boundaries without implementing the public widget or WhatsApp provider. PostgreSQL is authoritative; Redis may coordinate but must be rebuildable. Never hold a database transaction open during network delivery.

Expose inbox controls for accept, claim, decline, send, transfer, snooze/resume, resolve/reopen, and explicit Return to AI as authorized. Every action must retain one operation ID across automatic retries, prevent double submission, show pending and safe recoverable failure states, invalidate list/detail/messages consistently, and never optimistically fake a completed transition. Human replies must appear through the existing paginated transcript renderer. Preserve Module 5.5 handback memory, capacity release, fresh-retrieval behavior, and customer-safe system events.

Add strict shared Zod contracts, authenticated Express APIs, secure same-origin BFF routes, immutable migration(s) only where required, forced RLS, tenant-scoped foreign keys, least-privilege application grants, retention/purge propagation, and safe diagnostics. Never expose ciphertext, provider payloads, prompts, raw evidence, vectors, secrets, hidden reasoning, internal notes, or internal transfer/decline reasons to customers.

Test competing claims, idempotent claim replay, capacity accounting, wrong/ineligible agent denial, concurrent human sends, stable message ordering, duplicate send replay, encrypted-at-rest content, large transcript pagination, delivery success/retry/permanent failure, no network call inside a transaction, AI suppression, transfer ownership, resolve/reopen, Return to AI continuity, session revocation/deactivation/suspension, viewer/platform denial, cross-tenant concealment, XSS-safe rendering, stable UI operation IDs, and Modules 5.1-5.6 regressions. Create `npm.cmd run verify:module5.7` and run environment, migration, RLS/auth-RLS, shared/API/dashboard typechecks and builds, dashboard lint/tests/production build, relevant live PostgreSQL acceptance, `verify:module5.1` through `verify:module5.7`, and `git diff --check`.

Explicitly defer WebSockets, Redis pub/sub notifications, typing indicators, delivery/read receipts in real external channels, supervisor force actions, SLA analytics, widget, WhatsApp, Flow Builder, lead CRM, and autonomous agent frameworks. When finished, update TASKS.md, DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md, and brain.md; mark only Module 5.7 complete; keep Module 5 overall incomplete; report every changed file and command result; confirm no applied migration changed and no duplicate dashboard shell/route was created; and provide the exact Module 5.8 prompt. Never run `npm audit fix --force`.
```

## 28. Modules 5.7 and 5.8 Agent Delivery and Supervisor Controls

Modules 5.7 and 5.8 are complete while Module 5 remains incomplete. Migration `0040_human_reply_delivery.sql` adds forced-RLS, tenant-scoped, immutable claim/send replay records plus authoritative delivery and attempt ledgers. `TakeoverStateMachineService.claim` is agent-role-only and locks the full queue/assignment/profile/capacity graph before reserving one workload unit and accepting ownership. `HumanMessageService` permits only the current accepted agent owner, encrypts bounded text through the conversation AES-GCM boundary, allocates `next_sequence` under the conversation lock, links retention, records only safe metadata, and performs delivery only after the persistence transaction ends. Playground delivery is deterministic and appears through the existing transcript polling; future web and WhatsApp adapters are typed but unimplemented. AI retrieval/generation/provider work is absent and suppression remains active.

Migration `0041_supervisor_conversation_controls.sql` adds the separate forced-RLS, append-only supervisor replay ledger. `SupervisorConversationService` is owner/admin-only and never impersonates an agent. Assign/reassign/force takeover/force resolve/force Return to AI/recovery plus queue, priority, and deadline changes require UUID idempotency, bounded reason codes, an encrypted internal audit reason, same-tenant active agent targets, eligibility and capacity, row locks, immutable history, exact workload release/reservation, and customer-safe events. Old assignment owners lose reply authority atomically. Existing `/dashboard/inbox`, `/dashboard/queues`, `/dashboard/team`, and `/dashboard/handoff-policy` remain the only UI surfaces; no dashboard shell or page was duplicated.

Live acceptance exposed that deny-by-default bootstrap ACL reconciliation removed the `0040`/`0041` grants. Immutable follow-up `0042_human_controls_application_acl.sql` plus the reconciler now preserve exact claim/reply/delivery/supervisor permissions; applied migrations `0040` and `0041` were not edited. Final verification evidence: `npm.cmd run verify:module5.8` passed in 309.8 seconds and included the complete 5.7 chain, environment validation, all 44 migration files, forced/auth RLS, shared/API/dashboard typechecks and builds, Modules 5.1-5.6 live regressions, live competing claims/encrypted concurrent sends/delivery and live supervisor ownership/recovery/force actions, dashboard lint, 72 tests, production route build, and `git diff --check`. No new secret or environment variable was added. Real external-channel delivery, WebSockets, Redis pub/sub, typing, notifications, SLA analytics, widget, WhatsApp, Flow Builder, lead CRM, and autonomous agent frameworks remain deferred.

## 29. Exact Module 5.9 Realtime Coordination Prompt

```text
You are continuing development of D:\01 TrpleWLabs\chatbot.

Implement Module 5.9: Realtime Coordination and Notifications. First read brain.md, TASKS.md, and DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md completely, then inspect the actual Modules 5.1-5.8 code and immutable migration ledger. Current code and migrations are authoritative. Preserve unrelated worktree changes, leave .claude/ untouched, never expose secrets or .env values, and never modify an applied migration.

Current state: Modules 1-4.7 and Modules 5.1-5.8 are complete; Module 5 remains incomplete. Module 5.7 added agent-only atomic claim, encrypted ordered human replies, PostgreSQL-authoritative delivery/attempt state, deterministic playground delivery, and the existing inbox composer through migration 0040_human_reply_delivery.sql. Module 5.8 added the separate owner/admin SupervisorConversationService, encrypted immutable supervisor reasons/replay, assignment/reassignment/force/recovery controls, and the existing inbox supervisor modal through migration 0041_supervisor_conversation_controls.sql. Immutable migration 0042_human_controls_application_acl.sql preserves the exact application grants after deny-by-default bootstrap reconciliation. TakeoverStateMachineService remains the normal agent transition boundary. PostgreSQL remains authoritative; Redis is rebuildable coordination only.

Add authenticated, tenant-scoped realtime coordination for the existing dashboard inbox. Use WebSockets for browser delivery and Redis pub/sub only for cross-process fan-out. Never make Redis or a socket event authoritative. Every client must fetch or reconcile current PostgreSQL state after connect, reconnect, missed sequence, authorization change, or Redis loss. Use bounded event envelopes with contract version, tenant-safe event type, conversation/entity ID where authorized, monotonically useful cursor/version metadata, safe timestamps, and no transcript content unless the authenticated recipient is currently authorized for that conversation.

Publish safe events after committed mutations for human/customer messages, delivery-state changes, queue entry/change, offers, claim/accept/decline, assignment/reassignment, takeover, transfer, snooze/resume, resolve/reopen, Return to AI, supervisor recovery, and agent presence/heartbeat changes. Do not publish before commit. Do not hold PostgreSQL transactions open for socket or Redis work. Duplicate, delayed, reordered, or lost events must be harmless. Add an outbox or equivalent durable post-commit publication boundary if required; include it in retention, tenant deletion, reset, purge, forced RLS, composite tenant foreign keys, and least-privilege grants.

Authenticate the WebSocket handshake with the existing tenant session security model without exposing JWTs to browser JavaScript. Revalidate tenant status, user status, role, authorization version, and session revocation at connect and periodically or before sensitive subscription changes. Conceal cross-tenant resources. Platform credentials must never enter tenant realtime channels. Owners/admins receive authorized tenant operational events; agents receive only owned/offered/eligible queue metadata consistent with InboxService redaction; viewers remain read-only and receive no sensitive transcript or mutation-only payloads. Immediately disconnect or downgrade revoked, deactivated, role-changed, removed, or suspended sessions.

Extend only the existing apps/dashboard/src/app/(console)/dashboard/inbox/page.tsx workspace and existing AppShell. Do not create another dashboard route, layout, header, navigation, inbox, queue, team, or handoff-policy page. Reuse React Query, Axios/BFF helpers, InboxWorkspace, transcript renderer, badges, toasts, and Lucide icons. Realtime events should invalidate/refetch precise list/detail/message/delivery queries and preserve cursor pagination. Show a compact connection/reconnecting state and safe notification toasts. Do not optimistically mark unsaved messages or uncommitted transitions complete.

Add dashboard notifications first for new offers, assignments, human/customer messages, transfer, supervisor reassignment/recovery, resolve, and Return to AI. Notifications must be bounded, deduplicated, accessible, role-redacted, and link only to conversations the current user can still open. Recheck authorization on navigation. Do not implement email, push, public widget, or WhatsApp notifications yet.

Typing indicators may be implemented only as ephemeral bounded Redis/socket signals with rate limits, short TTLs, no persistence, no message content, and no security or workflow authority. Presence fan-out may accelerate display but PostgreSQL heartbeat/profile state remains authoritative. If typing cannot be completed without weakening boundaries, explicitly defer it and document the deferral.

Create npm.cmd run verify:module5.9 and make it include verify:module5.8. Test tenant isolation, handshake authentication, session revocation, tenant suspension, role changes, viewer/platform denial, subscription authorization, reconnect reconciliation, missed/out-of-order/duplicate events, Redis outage and restart, multi-process fan-out, publish-after-commit, no network/pubsub inside transactions, event redaction, offer/claim races, reassignment blocking old owners, message/delivery updates, Return to AI, exact React Query invalidation, notification deduplication, existing inbox pagination, and all Modules 5.1-5.8 regressions. Run env:verify, db:migrate, db:verify-rls, db:verify-auth-rls, shared/API/dashboard typechecks and builds, dashboard lint/tests/production build, verify:module5.1 through verify:module5.9, and git diff --check.

Explicitly defer real external-channel delivery/read receipts, public widget, WhatsApp, SLA analytics, Flow Builder, lead CRM, and autonomous agent frameworks. After verification, update TASKS.md, DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md, and brain.md; mark only Module 5.9 complete if its independent gate passes; keep Module 5 overall incomplete; list every migration and changed file; report commands and skipped live checks honestly; confirm no applied migration or duplicate dashboard shell/page was created; and provide the exact Module 5.10 prompt. Never run npm audit fix --force.
```

## 30. Module 5.9 Realtime Coordination and Notifications

Module 5.9 is complete while Module 5 remains incomplete. The existing Express HTTP server now owns maintained WebSocket upgrades. The dashboard BFF exchanges its HttpOnly-cookie session for a 30-second opaque single-use ticket; PostgreSQL binds and consumes it atomically against tenant, user, refresh session, role, user/tenant authorization versions, and expiry. Connections are periodically revalidated and bounded per user, tenant, subscription count, input rate/size, idle time, heartbeat, and buffered output. Platform credentials are rejected.

Migrations `0043_realtime_coordination_notifications.sql` through `0046_realtime_outbox_health.sql` are immutable and applied. They add forced-RLS tickets, a safe transactional outbox, durable user notifications, unique IDs/cursors, processing leases, attempts, retry scheduling, stale recovery, terminal failure, retention/purge, tenant cascades, exact grants, active-human notification targeting, realtime naming that preserves the established operational-history labels, and sanitized backlog health. PostgreSQL remains authoritative. Redis channels are internal HMAC-derived tenant names and contain bounded envelope metadata only.

The existing inbox never mutates paginated data from socket payloads. It invalidates precise list/detail/message/agent/notification keys, detects duplicate/out-of-order/gapped cursors, refetches on connect/reconnect/degradation, and polls every ten seconds when realtime is unavailable. The existing AppShell bell now displays accessible per-user notifications with read/dismiss state; conversation navigation performs a fresh authorization check. Dashboard CSP configuration validates `REALTIME_PUBLIC_ORIGIN`, converts `http`/`https` to `ws`/`wss`, and adds only the configured WebSocket origin; development also permits the two explicit loopback API origins on port 4000. No duplicate page, layout, AppShell, header, or navigation was created.

Final `npm.cmd run verify:module5.9` passed in 446.2 seconds and included Modules 5.1-5.8, 47 migrations, environment, forced/auth RLS, shared/API/dashboard builds, dashboard lint, 72 tests, production routing, live rollback silence, committed outbox, ticket replay rejection, session revocation, notification targeting, two-subscriber fan-out, and `git diff --check`. A controlled real Redis stop preserved Module 5.8 PostgreSQL workflows; Redis restart, authentication verification, and Module 5.9 fan-out recovery passed. Follow-up local browser acceptance on 2026-08-09 confirmed the inbox changes from red `degraded` to connected after the CSP WebSocket origin fix and dashboard restart. Typing is explicitly deferred because there is no authenticated customer socket/session surface yet. Actual public widget, WhatsApp, external delivery/read receipts, email/push notifications, SLA analytics, Flow Builder, lead CRM, and autonomous-agent frameworks remain deferred.

## 31. Exact Module 5.10 SLA and Operational Analytics Prompt

~~~text
You are continuing development of D:\01 TrpleWLabs\chatbot.

Implement Module 5.10 only: SLA and Operational Analytics. First read brain.md, TASKS.md, and DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md completely, then inspect the actual Modules 5.1-5.9 implementation, immutable migration ledger, PostgreSQL conversation/queue/handoff/assignment/message/delivery/operational-event state, InboxService authorization, dashboard BFF, and existing usage/reporting patterns. Current code and applied migrations are authoritative. Preserve unrelated worktree changes, leave .claude/ untouched, never expose secrets or .env values, never modify an applied migration, and never run npm audit fix --force.

Current state: Modules 1-4.7 and Modules 5.1-5.9 are complete; Module 5 remains incomplete. Module 5.9 added authenticated tenant WebSockets on the existing Express server, short-lived single-use realtime tickets, periodic session/role/version revalidation, a forced-RLS transactional outbox, internal tenant Redis fan-out, durable dashboard notifications, precise inbox invalidation, reconnect/polling reconciliation, and migrations 0043-0046. PostgreSQL remains authoritative and Redis loss does not break HTTP, messaging, assignment, takeover, delivery, or notification persistence.

Add tenant-isolated SLA measurement and operational analytics for queue wait, first human response, subsequent human response time, resolution time, abandonment, AI containment, takeover, reassignment, missed SLA, and agent workload/capacity. Define each metric precisely from authoritative committed timestamps and immutable state transitions. Do not infer business metrics from socket delivery time, Redis presence, browser state, or decrypted transcript text. Handle reopen, transfer, reassignment, snooze, Return to AI, retries, duplicate operations, late events, retention, deletion, tenant time zones, and historical policy/target changes explicitly.

Use a durable PostgreSQL projection or event-derived aggregation boundary with forced RLS, tenant-scoped composite foreign keys, idempotent recomputation, bounded leases/retries if asynchronous work is required, retention/tenant deletion behavior, and least-privilege application grants. Add only new immutable migrations beginning after the current ledger. Preserve append-only operational history and existing takeover/assignment/message authority. Analytics failure must never roll back or block customer/human messages, routing, claims, delivery, supervisor actions, realtime publication, or normal HTTP workflows.

Expose bounded authenticated APIs and same-origin BFF routes. Owner/admin receive tenant operational analytics; agents receive only their authorized personal/team-safe workload metrics; viewers receive explicitly permitted read-only redacted aggregates; platform credentials cannot enter tenant analytics. Prevent small-cohort or filter combinations from exposing customer identity, transcript content, internal notes, encrypted reasons, credentials, provider payloads, or another tenant. Define stable date range, timezone, queue, channel, priority, agent, and lifecycle filters plus pagination/export bounds where applicable.

Extend the existing operational dashboard surfaces only. Reuse DashboardLayout, AppShell, existing queue/inbox/team patterns, React Query, Axios/BFF helpers, charts, badges, tables, accessible loading/error/empty states, and responsive layout. Do not create another dashboard route group, layout, AppShell, header, navigation system, inbox, queue configuration page, or files under apps/dashboard/src/app/dashboard. Show metric definitions in accessible labels/tooltips, distinguish incomplete/in-progress cohorts from completed observations, and never present estimated or unavailable values as exact zero.

Add safe structured telemetry for projection backlog, lag, recomputation, failures, and query latency without customer details or transcript data. Realtime may invalidate analytics queries after committed changes, but analytics remains PostgreSQL-backed and must reconstruct after Redis/API restarts.

Create npm.cmd run verify:module5.10 and make it include verify:module5.9. Test exact metric definitions, boundary timestamps, duplicate/reordered events, reopen/transfer/reassignment/snooze/Return-to-AI behavior, missed-SLA transitions, containment and abandonment rules, concurrent updates, idempotent recomputation, retention/deletion, timezone and DST boundaries, cross-tenant denial, owner/admin/agent/viewer/platform authorization, small-cohort redaction, bounded filters, Redis outage/restart, realtime invalidation, and Modules 5.1-5.9 regressions. Run env:verify, db:migrate, db:verify-rls, db:verify-auth-rls, shared/API/dashboard typechecks and builds, dashboard lint/tests/production build, verify:module5.1 through verify:module5.10, and git diff --check.

Explicitly defer the full Module 5.11 security/lifecycle audit, Module 5.12 end-to-end release acceptance, real external-channel delivery/read receipts, public widget, WhatsApp, email/push notifications, Flow Builder, lead CRM, revenue/profit reporting, and autonomous agent frameworks. After verification, update TASKS.md, DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md, and brain.md; mark only Module 5.10 complete; keep Module 5 overall incomplete; list every migration and changed file; report every command and skipped live check honestly; confirm PostgreSQL remains authoritative, Redis loss remains non-blocking, no applied migration changed, and no duplicate dashboard shell/page was created; and provide the exact Module 5.11 prompt.
~~~

## 32. Module 5.10 SLA, Financial and Operational Analytics

Module 5.10 is complete while Module 5 remains incomplete. Shared `operational-analytics-v1` definitions specify authoritative events, cohorts, incomplete/reopen behavior, target snapshots, units, aggregation, and unavailable semantics for queue wait, first/subsequent human response, outcome-specific resolution, and AI containment.

Immutable migration `0047_operational_analytics.sql` adds a forced-RLS per-handoff episode projection and original queue, priority, queue-entry, SLA-target, and assignment-capacity snapshots. Composite tenant foreign keys and cascade retention/tenant deletion apply. The projection stores no transcript content, ciphertext, customer identity, notes, or encrypted reasons. PostgreSQL handoffs, assignments, message metadata, operational events, conversations, profiles, and the Module 4.5 usage ledger remain authoritative; Redis, WebSockets, browser state, delivery timing, and notifications are never analytics inputs.

Authenticated overview, SLA, queue, agent, containment, cost, and health APIs plus same-origin BFF routes enforce a 90-day maximum, inclusive start/exclusive end, validated IANA timezones, agent self-scope, owner/admin health access, tenant-auth platform denial, and a minimum viewer cohort of five. Exact costs stay decimal strings with actual, estimated, unavailable, and not-applicable states separated. `/dashboard/analytics` exists only under the established `(console)/dashboard` layout and reuses the current AppShell/navigation.

Final `npm.cmd run verify:module5.10` passed in 565.7 seconds. It included Modules 5.1-5.9 live regressions, environment validation, all 49 immutable migration files, forced/auth RLS, shared/API/dashboard typechecks and builds, dashboard lint, 72 tests, production routes, realtime/socket acceptance, deterministic analytics fixtures, live PostgreSQL projection, and `git diff --check`. No new secret or environment variable was introduced.

## 33. Exact Module 5.11 Security and Lifecycle Hardening Prompt

```text
You are continuing development of D:\01 TrpleWLabs\chatbot.

Implement Module 5.11 only: Security and Lifecycle Hardening. First read brain.md, TASKS.md, and DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md completely, then inspect the actual Modules 5.1-5.10 code, all applied migrations through 0047_operational_analytics.sql, the deny-by-default ACL reconciler, authentication/session middleware, conversation retention worker, routing/realtime workers, InboxService authorization, encrypted conversation boundaries, operational analytics projection, BFF routes, and dashboard role behavior. Current code and applied migrations are authoritative. Preserve unrelated worktree changes, leave .claude/ untouched, never expose .env values or secrets, never modify an applied migration, and never run npm audit fix --force.

Audit and harden forced RLS, tenant-scoped composite foreign keys, least-privilege table/function/sequence grants, owner/admin/agent/viewer/platform authorization, cross-tenant concealment, session revocation, membership/role/version changes, tenant suspension/closure, encrypted transcript/note/handback/supervisor-reason boundaries, append-only histories, operation-id replay, rate and payload limits, and safe error/log behavior across Modules 5.1-5.10. Add only immutable migrations after 0047 where a database correction is required.

Verify lifecycle recovery for stale presence, expired offers, routing leases, transfer intents, inactive/deactivated agents, workload reservations, human-delivery attempts, realtime outbox leases/tickets/notifications, analytics recomputation, retention expiry, conversation reset/deletion, and tenant deletion. PostgreSQL must remain authoritative; Redis, WebSockets, Qdrant, and browser state must remain rebuildable or non-authoritative. Security/lifecycle failures must not corrupt assignments, revive terminal history, leak another tenant, or leave permanent capacity reservations. Do not weaken an existing business transaction by adding network work inside it.

Confirm retention and deletion remove or cascade every Module 5 row, including handoffs, assignments, replay ledgers, notes/tags, delivery state, supervisor operations, realtime state, notifications, and operational analytics, without retaining transcript content or customer identity in aggregate stores. Verify purge/rebuild idempotency, bounded batches, stale recovery, retry/terminal visibility, and restoration after API/Redis restarts. Document production KMS/envelope-encryption, key rotation, backup/restore, monitoring, and incident-response gaps honestly; do not claim those controls are complete without live evidence.

Keep the dashboard architecture unchanged. Reuse the existing `(console)/dashboard` layout, AppShell, inbox, queue, team, handoff-policy, analytics, React Query, BFF, and role-aware components. Do not create another dashboard route group, layout, shell, header, navigation, inbox, queue, team, or analytics page. Platform credentials must not enter tenant routes. Ordinary agents must not see another agent's private metrics or unauthorized conversation data; viewer aggregates must preserve small-cohort suppression.

Create `npm.cmd run verify:module5.11` and make it include `verify:module5.10`. Test RLS/no-context/cross-tenant writes, composite-FK rejection, exact ACLs, revoked sessions, role changes, suspension/closure, agent inactivity and recovery, competing retries, append-only mutation denial, encrypted-at-rest boundaries, operation replay conflicts, payload/rate limits, retention/reset/tenant deletion, stale worker leases, Redis outage/restart, API restart reconstruction, analytics deletion/rebuild, dashboard role redaction, and Modules 5.1-5.10 regressions. Run env verification, migrations, forced/auth RLS, shared/API/dashboard typechecks and builds, dashboard lint/tests/production build, every Module 5 verifier through 5.11, and git diff --check.

Explicitly defer Module 5.12 final end-to-end acceptance, public widget, WhatsApp, external delivery/read receipts, email/push notifications, Flow Builder, lead CRM, employee labor cost, revenue/profit reporting, and autonomous agent frameworks. After verification, update TASKS.md, DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md, and brain.md; mark only Module 5.11 complete; keep Module 5 overall incomplete; report every migration/file/command and skipped live check; confirm no applied migration changed and no duplicate dashboard shell/page was created; and provide the exact Module 5.12 prompt.
```

## 34. Handoff Checklist

## 35. Module 5 Completion (2026-08-10)

Module 5.11 security and lifecycle hardening and Module 5.12 deterministic end-to-end acceptance are complete. `npm.cmd run verify:module5.11` passed the cumulative Module 5.1-5.10 chain plus migration, RLS/auth-RLS, shared/API/dashboard checks, lifecycle security acceptance, and diff checks. `npm.cmd run verify:module5.12` is the final cumulative gate and adds the typed Flow Operation Registry and the deterministic two-tenant live lifecycle fixture.

Immutable migrations `0048_module5_security_lifecycle_hardening.sql`, `0049_module5_retention_purge_compatibility.sql`, and `0050_handoff_policy_application_acl.sql` add bounded reconciliation and delivery claims, append-only delivery-attempt enforcement, purge compatibility for Module 5 histories, and the missing application policy ACL. No applied migration was edited. PostgreSQL remains authoritative for conversations, assignments, delivery, realtime outbox/notifications, and analytics; Redis loss only removes acceleration/fan-out state and is reconstructed through HTTP/worker reconciliation.

Flow Builder readiness is complete only at the typed server-operation boundary: strict versioned contracts and registry entries cover availability, request, queue routing, assignment, non-blocking queue wait, takeover, and Return to AI. There is no Flow Builder UI, generic executor, or public generic operation endpoint. Production KMS/envelope-key rotation, external channel delivery/read receipts, the public widget, WhatsApp, email/push, CRM, billing, and autonomous execution remain deferred. The exact next module is Module 6: the embeddable web widget.

## 36. Module 6.1 Secure Widget Foundation (2026-08-11)

Immutable migration `0051_widget_foundation.sql` adds forced-RLS tenant widget installations and anonymous sessions with composite tenant foreign keys, hashed publishable/session credentials, exact normalized origin arrays, immutable tenant ownership, lifecycle cascades, narrow fixed-search-path SECURITY DEFINER resolvers, and exact application grants. Public discovery and bootstrap accept no tenant ID and return no internal tenant/plan/prompt/allowed-origin data. Owner/admin management is integrated into the existing company page and audit log; agents/viewers cannot mutate and platform credentials cannot enter the tenant route.

The existing `apps/widget` workspace now emits one deterministic minified `dist/widget.js` IIFE. `triplew-chat-widget-v1` registers defensively, uses a closed Shadow DOM, constructable stylesheets, bounded launcher/status DOM, keyboard focus, forced-colors and reduced-motion support, safe text-only configuration, and no React/dashboard runtime, eval, remote font, arbitrary API URL, `innerHTML`, or `localStorage`. The measured artifact is 6,505 bytes raw and 2,705 bytes gzip.

Anonymous bootstrap creates one Module 4.6 customer and `web` identity per installation/origin/bootstrap ID without creating a conversation. Sessions have 30-minute idle and 24-hour absolute lifetimes, rotate with a 30-second replay grace, store hashes only, and are revalidated against session, installation, exact origin, allowlist, and tenant lifecycle. Chromium can use the `Secure; HttpOnly; SameSite=None; Partitioned` cookie. Because Safari blocks third-party cookies broadly and Firefox partitions cross-site storage, the widget also retains the anonymous-only rotated bearer in `sessionStorage`; it is visible to embedding-page JavaScript but cannot access staff APIs or select another tenant. Firefox/WebKit were not installed for local browser verification, and HTTP localhost cannot prove Secure-cookie behavior.

Module 6.2 is complete. Migration `0052_widget_conversation_realtime.sql` adds forced-RLS, one-use customer realtime tickets bound to installation/session/origin/conversation. Public widget routes now lazily start/reuse `web` conversations, send through encrypted Module 4.7 orchestration with existing Module 5 suppression/takeover behavior, page customer-safe history, mint tickets, and recover committed outbox events. No tenant ID or staff credential is accepted. The 6.2 proof UI was closed-Shadow-DOM, text-only, keyboard-safe, reduced-motion/forced-colors compatible, and 3.5 KB gzip before the 6.3 presentation extension. Focused static/live scripts exist; the final cumulative gate remains `verify:module6.2`.

## 37. Module 6.3 Production Presentation (2026-08-11)

Task 6.3 is complete without a migration. The existing closed-Shadow-DOM widget now has a header, tenant-safe theme variables, greeting, responsive mobile drawer, focus restoration, keyboard Escape/Enter behavior, RTL logical positioning, reduced-motion and forced-colors handling, and hostile-host isolation. Assistant/human/customer messages render via `textContent`; grounded product cards use validated contract fields and HTTPS media/links; citations are expandable source labels; fallback and failed responses remain customer-safe.

The public history response now includes citations and a PostgreSQL-backed `customer_status`; `GET /api/v1/public/widget/conversations/:conversationId/status` is a narrow status route. It exposes only `ai_active`, `waiting_for_team`, `human_active`, or `resolved`, a safe message, queue phase, assignment boolean, and AI suppression boolean. Existing Module 5 transitions, including Return to AI, are observed rather than duplicated. `/events?after_cursor=` is polled and followed by bounded history/status reload; operation UUIDs remain stable across retries. No tenant IDs, staff identity/credentials, prompts, provider/model fields, ciphertext, notes, or diagnostics are public.

Changed files include the existing widget, widget/conversation services/controllers, shared conversation contract, focused verifier scripts, and package scripts. No applied migration changed; migrations 0051-0052 remain authoritative. `module6.3:verify` is direct, `module6.3:live` checks the built artifact and gzip budget, and `verify:module6.3` includes `verify:module6.2` once. Firefox/WebKit and fully provisioned live queue-transition fixtures were not run locally.

## 38. Exact Module 6.3 Prompt

```text
You are continuing development of D:\01 TrpleWLabs\chatbot. Implement Module 6.3 only: production-quality widget presentation, grounded response rendering, and customer-visible handoff/queue state on top of completed Modules 6.1-6.2. First read brain.md, TASKS.md, DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md, MODULE5_SECURITY_AND_LIFECYCLE.md, migrations 0051-0052, and all current widget/API/shared code. Current code and applied migrations are authoritative. Preserve unrelated dirty-worktree changes, leave .claude/ untouched, never expose secrets, never edit an applied migration, and never run npm audit fix --force.

Extend the existing Web Component only. Render customer-safe assistant replies, product cards, citations, fallback, queue/handoff, assigned-human, resolved, and Return-to-AI states using the existing shared contracts and Module 5 state machine. Keep PostgreSQL authoritative and reuse existing outbox/reconnect recovery; do not duplicate conversation, assignment, routing, delivery, or realtime state. Add no tenant-selected fields, staff credentials, prompts, model/provider details, ciphertext, notes, or private diagnostics to public responses.

Preserve closed Shadow DOM, hostile-host CSS isolation, strict CSP, keyboard/focus accessibility, reduced-motion, forced-colors, mobile/RTL readiness, duplicate-load protection, no localStorage/innerHTML/eval/remote fonts/arbitrary URLs, no React/dashboard runtime, and the 25 KB gzip budget. Defer lead capture, rich attachments, typing indicators, final branding editor, and WhatsApp. Reuse the existing dashboard layout and BFF only if a narrowly scoped customer-safe status contract requires it.

Create focused `module6.3:verify` and `module6.3:live` commands without nested cumulative reruns, and final `verify:module6.3` including `verify:module6.2`. Test rendering and redaction, handoff/queue/takeover/Return-to-AI transitions, reconnect/gap recovery, retry/idempotency, CSP/hostile CSS, keyboard/mobile/RTL/reduced-motion/forced-colors, browser coverage, bundle size, and all prior regressions. Update TASKS.md, DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md, and brain.md; mark only Task 6.3 complete and keep Module 6 incomplete.

```

Before ending any future development slice, answer these in the handoff and update this file:

- What user-visible and backend behavior is now implemented?
- Which migrations were added, and are they immutable/RLS/grant verified?
- Which authorization and cross-tenant negative cases were tested?
- Which static and live commands actually passed?
- Were new secrets/provider keys introduced, and were only variable names documented?
- What retry/idempotency/failure behavior exists?
- What known risks or deferred cases remain?
- What is the exact next smallest complete slice?
- Do `brain.md`, `TASKS.md`, and `DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md` agree with the code?

## 39. Multilingual Conversation Core (2026-08-13)

The existing conversation engine now supports English, Sinhala script, Romanized Sinhala (`si-Latn`), Tamil script, and Romanized Tamil (`ta-Latn`). `packages/shared/src/types/language.ts` is the authoritative browser-safe locale, style, detection, base-language, and generation-instruction boundary. Romanized styles use BCP 47 script tags rather than misusing a region tag.

Migration `0055_conversation_locale_script_tags.sql` is required and immutable. It replaces the older locale check, which accepted only two-letter region subtags and caused PostgreSQL `23514` when the orchestrator persisted `si-Latn` or `ta-Latn`.

Migration `0056_conversation_customer_locale_script_tags.sql` completes that correction for `conversation_customers.locale`. The orchestrator updates conversation and customer locale in one transaction, so both constraints must stay aligned.

Language detection is deliberately conservative. Native Sinhala/Tamil scripts are detected deterministically; Romanized messages use multiple vocabulary signals or one distinctive signal such as `meka`/`intha`. Every message uses its detected style for the reply; a detected locale is persisted to the conversation and customer only when the tenant enabled it and confidence is at least `0.7`, so ambiguous short turns inherit the last confirmed style. The model never controls tenant selection or language authorization.

OpenRouter grounded generation receives a locale-specific output instruction and must preserve product names, SKUs, prices, currencies, URLs, and citations. Retrieval tries base-language evidence first, then removes the filter when no evidence exists so multilingual Voyage embeddings can bridge English knowledge and Sinhala/Tamil questions. Human queues and agents match by base language, allowing Sinhala agents to handle Romanized Sinhala and Tamil agents to handle Romanized Tamil.

The existing playground, assistant profile, widget installation editor, and widget were extended in place. The widget customer chooses from tenant-enabled languages before conversation creation; browser locale only suggests a default. No migration or new secret was introduced. Focused verification is `npm.cmd run multilingual-chat:verify --workspace=apps/api`; widget tests/build and dashboard production build also pass. Real multilingual retrieval/generation evaluation, native-speaker review, Romanized spelling corpora, and locale-level quality/cost monitoring remain production risks.

Contact Capture management is also hardened: the dashboard uses the dedicated installation lead-capture BFF/API route and removes the response-only `version` field before sending a strict write payload. Authenticated widget-management failures now preserve actionable messages, while public widget failures remain opaque by design. Module 6.5 live acceptance covers the encrypted save, idempotent retry, correction, withdrawal, deletion, and purge lifecycle.

## 40. Conversational Understanding and Generation Hardening (2026-08-14)

The existing Module 4.7 conversation path now combines provider-backed semantic intent routing with deterministic safety boundaries. The classifier understands broken English, typos, Sinhala/Singlish, Tamil/Tanglish, introductions, names, product references, follow-ups, request scope, and canonical retrieval rewrites. It receives bounded recent turns and encrypted customer context, but that context is never authoritative for prices, availability, policy, URLs, or other business facts. Published tenant retrieval remains mandatory for factual answers.

Customer context stores only bounded name, active-product, request-focus, and clarification state through the existing encrypted sales-state boundary. Social fast paths and policy precedence remain deterministic for predictable greetings, thanks, goodbye, explicit language changes, handoff, authorization, and safety. No phrase-by-phrase list is used as the conversational brain.

The grounded contract boundary normalizes legacy retrieval metadata such as object/string hierarchy values into safe typed structures. Explicit product requests are resolved conservatively; if the requested product is not present in published evidence, the response is `no_evidence` with no unrelated product cards or citations.

Grounded OpenRouter output still passes the existing strict schema, citation, URL, numeric, product-code, availability, state, and prompt-disclosure checks. A single bounded OpenRouter repair attempt may follow a semantic rejection using the same evidence and deterministic fields. Repair usage and attempts are metered; deterministic providers never retry semantic output, and failed repair returns the verified safe fallback. Unexpected turn failures clear active generation ownership, mark the customer message visibly failed with retry-safe diagnostics, and append a tenant-scoped `message_failed` event.

Focused checks: `npm.cmd run agent-conversation:verify --workspace=apps/api`, `npm.cmd run multilingual-chat:verify --workspace=apps/api`, API/shared/dashboard/widget typechecks, and the local deterministic portion of `verify-module4-generation.cjs`. The real OpenRouter acceptance remains dependent on network access and configured credentials; native-speaker evaluation and broader broken-language corpora remain open quality risks.

## 41. Agent Runtime Foundation (2026-08-14)

LangGraph.js is now installed in the API workspace as the opt-in policy-governed agent runtime. `AGENT_RUNTIME=legacy` is the default. `AGENT_RUNTIME=langgraph` runs a bounded graph with input validation, encrypted customer-context and sales-stage loading, semantic understanding, typed policy-constrained planning, legacy-orchestrator execution, and grounded citation verification; this preserves all current RAG, tenant isolation, handoff, usage, retention, and response contracts while the runtime is expanded node by node.

The runtime rejects malformed tenant/conversation/operation context before execution, never receives direct database or connector access, and emits no customer content. Existing service boundaries remain authoritative. A graph plan may propose only an allowlisted knowledge, comparison, or handoff operation; the existing policy and typed tool registry authorize and execute it. Grounded completion is rejected when its response does not retain citations linked to returned evidence.

The conversation fallback now separates `help_request` from `wellbeing`, handles polite assistance declines, recognizes common frustration as complaint/support instead of repeating a generic clarification, and preserves discovery/support routing during classifier outages. Focused checks are `npm.cmd run agent-runtime:verify --workspace=apps/api`, `npm.cmd run agent-conversation:verify --workspace=apps/api`, and `node apps/api/scripts/verify-grounded-contract.cjs`. `AGENT_RUNTIME=langgraph` passed the existing Module 4.7 live conversation acceptance with configured OpenRouter on 2026-08-14; the opt-in runtime remains out of default production traffic until provider failure-injection, load, multilingual, and tenant-canary gates pass.

## 42. Exact Module 6.4 Prompt

```text
You are continuing development of D:\01 TrpleWLabs\chatbot.

Implement Module 6.4 only: deterministic grounded Product Card presentation and interaction on top of completed Modules 6.1-6.3. First read brain.md, TASKS.md, DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md, MODULE5_SECURITY_AND_LIFECYCLE.md, migrations 0051-0052, and the current widget/API/shared code. Current code and applied migrations are authoritative. Preserve unrelated dirty-worktree changes, leave .claude/ untouched, never expose secrets, never edit an applied migration, and never run npm audit fix --force.

Extend the existing closed-Shadow-DOM Web Component only. Reuse productCardSchema, grounded response/citation contracts, safe HTTPS URL validation, and existing customer-safe history/reconnect/status routes. Make cards deterministic and accessible with image fallback, title, SKU, regular/sale price, currency, availability, warnings, approved product link, keyboard activation, loading/error states, and RTL/mobile/forced-colors/reduced-motion behavior. Never invent missing product data; never expose tenant IDs, prompts, model/provider details, ciphertext, internal notes, diagnostics, or staff credentials. Do not duplicate conversation, routing, assignment, delivery, or realtime state. Keep strict CSP, hostile-host isolation, no innerHTML/eval/localStorage/remote fonts/arbitrary URLs/React, and the 25 KB gzip budget. Defer lead capture, rich attachments, typing indicators, final branding editor, and WhatsApp.

Create focused module6.4:verify and module6.4:live commands without nested cumulative reruns, and final verify:module6.4 including verify:module6.3. Test product-card redaction/validation, duplicate cards, missing prices/images/links, unsafe URL rejection, citation linkage, keyboard/mobile/RTL/reduced-motion/forced-colors/CSP/hostile CSS behavior, browser coverage, bundle size, retry/reconnect, and all Module 6.1-6.3 regressions. Update TASKS.md, DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md, and brain.md; mark only Task 6.4 complete and keep Module 6 incomplete.
```

## 43. Response Quality Evaluation and Repair (2026-08-15)

The grounded generation path now includes a provider-neutral response-quality gate in `apps/api/src/modules/generation/response-quality.ts`. After strict schema/citation/safety finalization, it checks whether the answer prose reflects supplied evidence and the current request goal, answers directly when evidence is available, follows the requested language/script, avoids unnecessary clarification, and does not repeat the previous assistant answer. This gate is intentionally conservative and does not authorize tools, alter tenant policy, or treat customer context as business evidence.

An OpenRouter response gets at most one additional repair request for quality failures, shared with the existing schema/safety repair budget. The repair instruction contains only bounded failure codes and asks the provider to use the same evidence and deterministic fields. The repaired response must pass the existing finalizer and quality gate. Deterministic providers and failed repairs return the verified safe fallback with `OUTPUT_QUALITY_REJECTED`; successful repairs report `OUTPUT_QUALITY_REPAIRED`. Attempt usage remains in the existing Module 4.5 ledger, and sanitized `response_quality_evaluated` diagnostics never include customer text, evidence content, prompts, or secrets.

Focused acceptance is `npm.cmd run response-quality:verify`; it covers direct product answers, generic-answer rejection, evidence reflection, Romanized Sinhala style mismatch, and exactly one repair attempt. Production work still required: real-provider quality evaluation, native-speaker review, broader broken-language fixtures, and locale-specific quality/latency/cost monitoring. No migration or secret was added.

## 44. Verified Alternative Resolution (2026-08-28)

The channel-neutral grounded contract now includes a bounded `resolution_context` with `exact`, `alternative`, `partial`, `not_found`, and `clarification` outcomes. For a specific product request, exact name/SKU matches remain authoritative. If no exact product matches, up to three related product results may be retained as alternatives using product identity metadata and retrieval relevance; irrelevant results remain `no_evidence`. Normal specific requests use `offer_mode: ask_permission`: mention one relevant alternative by name and ask before showing details. Explicit recommendation/options requests use `show_details` and may show the bounded cards. Warranty and support requests do not use product substitution to manufacture missing policy evidence. Product-card evidence stays mapped by `source_reference`, so skipped or malformed product records cannot shift score ownership.

OpenRouter receives the resolution context as server guidance, not evidence. For `alternative`, it must naturally acknowledge the requested entity, say in plain language that it was not found in the current catalog, and name only the supplied alternatives. Internal terms such as `exact verified catalog match`, `resolution context`, `grounded response`, and `retrieval evidence` are rejected by the response-quality gate. In `ask_permission`, it must not disclose price, stock, availability, specifications, or a card-like list. The final validator continues to own citations, numbers, URLs, product codes, state, cards, and availability claims. The absence statement is deliberately scoped to the current verified catalog; explicit stock or availability claims still require supplied evidence.

The provider-neutral quality gate now requires the prose itself to reflect evidence; deterministic cards no longer let a generic sentence pass. Alternative answers must mention both the requested entity and at least one server-selected alternative, otherwise the existing single repair budget applies. A bounded encrypted `pending_alternative` customer-context record carries only verified identity fields for one turn; an acknowledgement triggers fresh retrieval for that alternative and clears the record, preventing stale or unapproved detail disclosure. If generation remains invalid or unavailable, the deterministic fallback preserves the exact-versus-alternative distinction. No product names, customer phrase lists, migrations, secrets, or separate widget/playground/WhatsApp logic were added.

Offline acceptance passed with `module4:grounded-live`, `response-quality:verify`, the 60-fixture `chatbot-quality:verify`, shared/API/dashboard typechecks, and `git diff --check`. The deterministic portion of `module4:generation-live` passed; its optional configured OpenRouter call ended with `NETWORK_ERROR` in the restricted environment and must be rerun where provider access is available.

## 45. Product-to-Policy Context Continuity (2026-08-29)

A verified or accepted product remains in the bounded encrypted sales context as `active_product`. On a later support question, the LLM-backed semantic router resolves references such as the selected item and emits a support/warranty decision; it does not authorize facts. The deterministic retrieval planner combines the verified product name/SKU with policy search terms, and support retrieval stably prioritizes policy, FAQ, and article results ahead of product records.

The grounded contract keeps product evidence available for identity and citation traceability but requires policy-like evidence for warranty, return, refund, repair, support, shipping, and delivery claims. Support and warranty responses never display product cards, and the generation prompt avoids repeating unrelated price, stock, specifications, media, or purchase links. Finalization validates durations against policy/FAQ/article evidence and monetary claims against product evidence; unsupported durations and cross-class numeric claims fail closed, while bracketed citation markers are not treated as business numbers. Server-owned state, citations, tenant isolation, handoff, retention, and channel-neutral behavior remain unchanged.

## 46. Module 8.1 Platform Overview and Service Health (2026-08-29)

Added a platform-authenticated `/api/v1/platform/overview` contract and same-origin BFF route. It returns aggregate tenant totals, 24-hour request completion/failure/average latency, and sanitized health for API, retrieval, realtime, realtime outbox, and Module 5 lifecycle workers. The existing platform landing page uses React Query with 30-second refresh and safe loading/error/degraded states. No transcript content, prompts, provider bodies, credentials, or tenant secrets are exposed. Focused acceptance: `npm.cmd run module8.1:verify --workspace=apps/api`; cumulative Module 8 acceptance remains pending.

### Module 8.2 First Slice: Plans, Pricing, and Entitlements

Added immutable `0062_platform_plan_catalog.sql` with platform-only RLS commercial plan metadata and effective-dated price history. Technical limits remain in `plan_entitlements`; commercial catalog fields include display name, description, lifecycle visibility, trial days, feature flags, monthly/annual prices, currency, and ordering. Superadmin-only creation and platform-role list APIs plus the protected BFF route and existing platform-console Plans & Pricing page are implemented. Duplicate tiers are rejected, prices/quotas/currency are bounded, historical prices are not overwritten, and payment collection is deferred. Focused acceptance: `npm.cmd run module8.2:verify --workspace=apps/api`.

Focused acceptance passed with `module4:grounded-live`, `response-quality:verify`, `agent-conversation:verify`, and the 60-fixture `chatbot-quality:verify`. No migration, secret, product-specific production rule, customer phrase list, or channel-specific implementation was added.

### Module 8.3 First Slice: Tenant Operations

Tenant plan assignment now reads active options from the versioned platform catalog through the protected BFF, rather than hardcoded tier names. Archived plans are excluded and loading, error, and empty states are explicit; existing lifecycle authorization, credential revocation, and audit guarantees remain unchanged.

## 46. Module 8 Revised Delivery Checklist (2026-08-29)

Deliver Module 8 one slice at a time: platform overview/service health; plans, pricing, and entitlements; tenant operations; usage/quota/budget/provider-error/cost operations; tenant knowledge, assistant policy, sandbox, leads, conversations, inbox/handoff, widget, language, and WhatsApp; staff/audit/security/incident operations; then provider-neutral billing readiness. Payment collection remains deferred. Use `(platform-console)/platform` for platform pages and `(console)` for tenant pages. Existing `starter`, `pro`, and `enterprise` rows are technical entitlements, not a commercial pricing catalog; commercial prices require immutable versioned data, effective dates, forced RLS, and append-only history.

## 47. Module 9.1-9.4 Agent Runtime Foundation (2026-09-08)

Module 9 adopts a bounded-agent architecture: the model may understand conversation, propose an allowlisted tool, and compose language; the platform remains authoritative for tenant identity, authorization, evidence, tool execution, confirmation, idempotency, handoff state, quotas, budgets, auditing, and retention. This is an incremental replacement, not a second conversation stack.

`packages/shared/src/types/agent-runtime.ts` is the versioned `agent-runtime-v1` boundary. It defines strict runtime modes, decisions, tool metadata/requests/results, observations, drafts, verification, run state, step telemetry, safe diagnostics, and cost summaries. Payloads are bounded and cannot represent chain-of-thought or raw provider responses. The existing assistant-turn contracts remain unchanged for channel compatibility.

New assistant subdirectories separate `domain`, `context`, `models`, `policy`, `tools`, `response`, `telemetry`, and `runtime`. The concrete services provide conservative context budgeting, an authority-labelled durable context envelope over encrypted conversation/sales state, channel/state/entitlement-aware tool authorization, duplicate-safe tool registration, response-draft validation, safe diagnostics, purpose-based model routing, bounded model calls/timeouts, and a compatibility facade over the current LangGraph executor. Tool handlers receive immutable execution context. No controller, database, RAG, generation, usage, handoff, widget, playground, or WhatsApp traffic path changed.

The active environment contract remains `AGENT_RUNTIME=legacy|langgraph`; the planned `agent_v2_shadow|agent_v2_canary|agent_v2` modes are shared contracts only until Task 9.0 configuration/ADR and later rollout work are complete. Do not add these values to runtime environment validation prematurely.

Focused acceptance is `npm.cmd run agent-runtime-foundation:verify --workspace=apps/api` plus `npm.cmd run agent-context-model:verify --workspace=apps/api`. Shared/API builds pass, and the verifiers cover schema consistency, bounded/authority-labelled memory, duplicate tool registration, channel/state authorization, provider-purpose routing, timeout/call limits, and compatibility execution. Dashboard typecheck currently fails in generated `.next/dev/types/link.d.ts` before source checking; no dashboard source changed. No migration or secret was added.

Tasks 9.5 and 9.6 are now implemented as opt-in compatibility foundations. The bounded graph runs `decide → authorize → execute → observe → compose → verify`, caps tool iterations at three and recursion at 24 steps, and validates typed state/results. The policy-governed gateway enforces channel, conversation-state, entitlement, confirmation metadata, and write-idempotency checks before delegating to existing domain tools. Production traffic remains on `legacy|langgraph`; per-tenant budgets, circuit breakers, provider failover, usage-ledger persistence, hardening, and canary rollout remain future slices.

Tasks 9.7 and 9.8 add the next compatibility boundaries: retrieval results are classified into typed exact/alternative/partial/not-found/conflict/unavailable outcomes while preserving server-owned evidence IDs, and `AgentResponseComposer` reuses the grounded generation validator for natural responses, deterministic safety checks, and one bounded repair attempt. No production channel is switched to the new runtime yet.

Tasks 9.9 and 9.10 add bounded run-step telemetry/cost summaries and an authenticated runtime operations workspace in the existing `(console)/dashboard/playground` route. Telemetry separates provider/tool calls and cost status for reconciliation with the existing usage ledger; the UI exposes safe runtime capabilities and limits while tenant usage/budget and platform usage/cost workspaces remain authoritative. No production channel or new route group was introduced.

Tasks 9.11 and 9.12 add hardening and rollout foundations: migration 0069 provides forced-RLS append-only run/step telemetry and stale-run recovery; security helpers isolate injection text, sanitize tool output, expire confirmations, and support cancellation/idempotency. The deterministic rollout gate enforces quality, safety, recovery, latency, and cost floors and falls back to `legacy` on failure. Migration 0069 is now applied and can be checked with `npm.cmd run agent-runtime-migration:live --workspace=apps/api`. Full provider-backed, shadow, canary, retention, and lifecycle acceptance is still required before activation.

The initial shadow slice is implemented as a sampled semantic-routing probe behind `AGENT_RUNTIME_SHADOW_ENABLED` and `AGENT_RUNTIME_SHADOW_SAMPLE_RATE` (both disabled by default). It persists bounded decision-step telemetry and safe production-vs-shadow agreement diagnostics without executing tools or changing the authoritative customer response. This is not yet full v2 shadow execution; the bounded decide/authorize/execute/observe/compose/verify graph still requires non-mutating provider adapters and evaluation before canary rollout.

Shadow persistence initially surfaced PostgreSQL `permission denied for table agent_runtime_runs`: the migration runner's global least-privilege reconciliation omitted the new telemetry tables. Its grant list now includes both tables, grants runs INSERT/UPDATE and steps INSERT only, and the live migration check verifies those privileges.

Task 9.0 is now documented in ADR 0009 (`docs/adr/0009-bounded-agent-runtime-rollout.md`) with staged runtime modes, measurable release floors, and configuration-only rollback. Migration `0069` has a dedicated static verification gate; it must be applied with the normal migration runner before telemetry persistence is enabled.
