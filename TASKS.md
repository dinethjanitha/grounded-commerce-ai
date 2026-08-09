# Master Task Tracker & Build Progress
## AI Customer Service & Sales SaaS Platform

This file is the **permanent task tracking document** for the project. Tasks are grouped by Development Module and updated in real-time as development progresses.

---

## 📊 Overall Development Progress

- [x] **Module 1: Monorepo Foundation & Database Infrastructure** (5/5 Tasks Completed - ✅ COMPLETED)
- [x] **Module 2: Authentication, Tenant Registry & Security API** (6/6 Tasks Completed - ✅ COMPLETED)
- [x] **Module 2.5: Tenant Control Plane & Platform Administration** (7/7 Tasks Completed - ✅ COMPLETED)
- [x] **Module 2.6: Account Security, Recovery & User MFA** (6/6 Tasks Completed - ✅ COMPLETED)
- [x] **Module 2.7: Incremental Dashboard & API Testing UI** (5/5 Parts Completed - COMPLETED)
- [x] **Module 2.8: Production Security Hardening** (7/7 Tasks Completed - COMPLETED)
- [x] **Module 3: Knowledge Ingestion & Domain-Aware Smart Chunking** (6/6 Tasks Completed - COMPLETED)
- [x] **Module 4: High-Accuracy RAG Engine, Sales Prompts & Cost Metering** (5/5 Tasks Completed - COMPLETED)
- [x] **Module 4.6: Conversation Core & Tenant Chat Playground** (7/7 Tasks Completed - COMPLETED)
- [x] **Module 4.7: AI Conversation & Sales Orchestration Core** (10/10 Tasks Completed - COMPLETED)
- [ ] **Module 5: Human Agent Conversation Operations, Routing & Takeover** (4/12 Tasks Completed - IN PROGRESS)
- [ ] **Module 6: Embeddable Web Sales Widget (Shadow DOM SDK)** (0/5 Tasks Completed)
- [ ] **Module 7: Meta WhatsApp Business Cloud API Integration** (0/6 Tasks Completed)
- [ ] **Module 8: Business Admin Dashboard (Next.js 16+)** (1/6 Tasks Completed)

---

## 📌 Module 1: Monorepo Foundation & Database Infrastructure
*Status*: ✅ **COMPLETED**

- [x] **Task 1.1**: Initialize monorepo directory layout (`apps/api`, `apps/rag-service`, `apps/dashboard`, `apps/widget`, `packages/shared`).
- [x] **Task 1.2**: Create environment variable validation (`env.ts` with Zod) that crashes on boot if secrets are missing.
- [x] **Task 1.3**: Create PostgreSQL DDL migration scripts with Row-Level Security (`RLS`) policies for multi-tenant isolation.
- [x] **Task 1.4**: Write Qdrant vector store connection helper with `int8` scalar quantization & tenant payload indexing.
- [x] **Task 1.5**: Create root `docker-compose.yml` configuring Postgres 16, Redis, and Qdrant.
- [x] *Verification*: `npm run verify:module1` passes environment validation, versioned migrations, forced PostgreSQL RLS, cross-tenant foreign keys, Qdrant tenant filtering, Redis authentication, and TypeScript checks.

---

## 📌 Module 2: Authentication, Tenant Registry & Security API
*Status*: ✅ **COMPLETED**

- [x] **Task 2.1**: Implement `POST /api/v1/auth/register` (Tenant onboarding & admin user creation).
- [x] **Task 2.2**: Implement `POST /api/v1/auth/login` (JWT access & refresh token issuance).
- [x] **Task 2.3**: Implement `POST /api/v1/auth/google` (Google OAuth 2.0 1-click Sign-In).
- [x] **Task 2.4**: Implement `POST /api/v1/auth/api-keys` (Client public API keys & hashed secrets).
- [x] **Task 2.5**: Build Auth Middleware verifying JWTs and injecting `req.tenant_id`.
- [x] **Task 2.6**: Build Sliding-Window Redis Rate Limiter enforcing tenant plan limits (`starter`: 60 req/min, `pro`: 300 req/min).
- [x] *Verification*: `npm run verify:module2` passes registration, password/JWT security, refresh rotation and reuse detection, logout flows, Google authentication controls, RBAC, API-key permissions, tenant-plan rate limits, CORS, and the complete Module 1 regression gate.

---

## 📌 Module 2.5: Tenant Control Plane & Platform Administration
*Status*: ✅ **COMPLETED**

- [x] **Task 2.5.1**: Add tenant lifecycle, plan entitlement, invitation, platform-admin, session, and audit-log schema through immutable migrations `0003`, `0004`, `0006`, `0007`, and `0008`.
- [x] **Task 2.5.2**: Enforce live tenant status, user status, role, plan, and authorization-version checks for JWT, refresh-token, and API-key authentication.
- [x] **Task 2.5.3**: Implement tenant profile, settings, entitlement usage, paginated member, and invitation-management APIs.
- [x] **Task 2.5.4**: Implement owner/admin/agent/viewer authorization, final-owner protection, atomic ownership transfer, deactivation, and immediate session revocation.
- [x] **Task 2.5.5**: Implement isolated platform authentication with mandatory TOTP MFA, separate JWTs, refresh rotation, logout, CLI bootstrap for first/recovery root access, and invitation-based staff enrollment.
- [x] **Task 2.5.6**: Implement platform tenant search/detail, plan changes, suspension/reactivation, API-key/session blocking, and administrative audit-log access.
- [x] **Task 2.5.7**: Add forced RLS for invitations/audit logs and cumulative live acceptance tests.
- [x] *Verification*: `npm run verify:module2.5` passes Modules 1 and 2 plus tenant CRUD, entitlements, invitations, member controls, ownership transfer, MFA platform administration, suspension/recovery, audit logging, and database-level cross-tenant isolation.

---

## 📌 Module 2.6: Account Security, Recovery & User MFA
*Status*: ✅ **COMPLETED**

- [x] **Task 2.6.1**: Add email verification, password-reset, account-lockout, MFA, auth-event, session metadata, and email-outbox schema through immutable migration `0005_account_security_recovery.sql`.
- [x] **Task 2.6.2**: Implement expiring, hashed, single-use email-verification and password-reset tokens with enumeration-safe request endpoints.
- [x] **Task 2.6.3**: Implement password reset/change with authorization-version increments and complete session revocation.
- [x] **Task 2.6.4**: Implement session listing, remote revocation, five-attempt account lockout, and authentication security-event history.
- [x] **Task 2.6.5**: Implement encrypted tenant-user TOTP secrets, setup/confirmation, MFA login challenges, challenge reuse protection, and secure MFA disable.
- [x] **Task 2.6.6**: Implement a durable RLS-protected email outbox with optional Resend provider delivery and invitation-email queuing.
- [x] *Verification*: `npm run verify:module2.6` passes Modules 1, 2, and 2.5 plus enforced email verification, recovery-token reuse rejection, password/session invalidation, lockout, user MFA, security events, email outbox creation, and RLS isolation.

---

## Module 2.7: Incremental Dashboard & API Testing UI
*Status*: COMPLETED (Parts 1 through 5 completed)

- [x] **Part 1 - Frontend foundation**: Upgrade the dashboard to Next.js 16.2.12 and React 19, configure Tailwind CSS 4, Axios, TanStack Query, forms, validation, UI utilities, charts, notifications, unit tests, accessibility/E2E tooling, and a browser-safe shared-package entry point.
- [x] **Part 2 - Design system and layouts**: Build reusable application/auth layouts, navigation, responsive shell, light/dark theme tokens, and core UI primitives.
- [x] **Part 3 - Authentication and account security UI**: Registration, password login, Google credential exchange, verification, recovery, MFA login/setup/disable, protected sessions, password changes, and security-event screens are implemented and provider-tested.
- [x] **Part 4 - Tenant administration UI**: Company settings, entitlements, members, invitations, ownership, and API-key management are complete.
- [x] **Part 5 - Platform administration UI**: Role-aware platform authentication, tenant operations, superadmin-only staff UMS, protected enrollment/MFA recovery, and the full searchable audit workspace are complete.
- [x] *Part 1 verification*: `npm run verify:module2.7:part1` passes TypeScript, ESLint, Vitest, and the Next.js production build.
- [x] *Part 2 verification*: `npm run verify:module2.7:part2` passes typed-route generation, TypeScript, ESLint, component interaction tests, and the optimized Next.js production build for `/dashboard` and `/login`.
- [x] *Part 3 code verification*: `npm run verify:module2.7:part3:code` passes shared/API type safety, 11 dashboard tests, lint, and the production build with all authentication and account-security BFF routes.
- [x] *Part 3 local acceptance*: `npm run module2.7:part3:bff` passes isolated registration, local email verification, password login, non-exposure of JWTs, HttpOnly cookies, protected account access, refresh rotation, tenant rendering, logout, and test-data cleanup.
- [x] *Part 3 provider acceptance*: Google OAuth and Resend verification/reset email delivery were configured and manually accepted against the live providers.
- [x] *Part 4 company slice*: Role-aware company profile/settings and entitlement usage UI, secure BFF routes, signed profile-cookie refresh, 14 dashboard tests, production build, and isolated live tenant acceptance pass.
- [x] *Part 4 team slice*: Member search/pagination, role and lifecycle controls, invitation create/resend/revoke/accept, atomic ownership transfer, browser-safe invitation responses, API authorization hardening, production build, and isolated live acceptance pass.
- [x] *Part 4 API-key slice*: Owner/admin API-key inventory, permission-scoped creation, one-time secret handling, prefix-only storage display, revocation confirmation, 20 dashboard tests, production build, direct API authentication acceptance, revoked-key rejection, and Module 2.5 regression pass.
- [x] *Part 5 authentication slice*: Separate platform cookies and refresh rotation, mandatory TOTP MFA, role-aware console access, protected layout, logout, live BFF acceptance, and Module 2.5 regression pass.
- [x] *Part 5 tenant-directory slice*: Searchable/paginated tenant inventory, operational status and usage fields, read-only tenant details, suspension context, protected BFF routes, 25 dashboard tests, production build, isolated live tenant search/detail/404 acceptance, and Module 2.5 regression pass.
- [x] *Part 5 tenant-lifecycle slice*: Reason-required plan and status controls, domain-confirmed terminal closure, immutable database guards, tenant-scoped recent audit activity, 28 dashboard tests, production build, live JWT/refresh/API-key invalidation and recovery acceptance, closed-tenant bypass rejection, and Module 2.5 regression pass.
- [x] *Part 5 platform-staff UMS slice*: Superadmin-only staff inventory/invitations, superadmin/admin/support roles, single-use activation, password and TOTP enrollment, role/status changes, protected MFA recovery, immediate session invalidation, final-superadmin/self-action guards, immutable accounts, durable email delivery records, and live authorization/audit acceptance.
- [x] *Part 5 audit workspace slice*: Server-side tenant/actor/action/text filtering, pagination, resolved actor and tenant context, reason/request metadata, before/after state inspection, role-aware navigation, component coverage, live BFF acceptance, and production build.
- [ ] *Known upstream dependency risk*: Next.js 16.2.12 currently embeds advisory-affected PostCSS 8.4.31 and Sharp 0.34.5. Do not run `npm audit fix --force`; npm proposes an unsafe downgrade to Next.js 9. Recheck when a patched stable Next.js release is available, and do not process untrusted CSS or enable unnecessary image transformations in the meantime.

---

## Module 2.8: Production Security Hardening
*Status*: COMPLETED - database-backed acceptance passed

- [x] **Task 2.8.1**: Encrypt platform administrator, invitation, and MFA-recovery TOTP secrets at rest with AES-256-GCM and migrate legacy plaintext values.
- [x] **Task 2.8.2**: Enforce append-only audit, tenant-auth-event, and platform-auth-event records with database triggers and restricted application-role grants.
- [x] **Task 2.8.3**: Add enumeration-safe platform password recovery, single-use reset tokens, authenticated password changes, and full session invalidation.
- [x] **Task 2.8.4**: Add platform device/session inventory, current-session detection, individual revocation, logout-all, and immediate access-token invalidation.
- [x] **Task 2.8.5**: Add five-attempt platform password/MFA lockout, fresh failure windows after lock expiry, and administrator security-event history.
- [x] **Task 2.8.6**: Add a durable tenant/platform email retry worker with database claiming, stale-lock recovery, bounded exponential delay, and provider failure persistence.
- [x] **Task 2.8.7**: Add BFF same-origin and CSRF mutation protection, CSP, HSTS, referrer/permissions policies, and platform recovery/security UI.
- [x] *Static verification*: Shared/API builds, API and dashboard typechecks, ESLint, 35 dashboard tests, environment validation, and the Next.js production build pass.
- [x] *Database acceptance*: Migration `0009` and `npm.cmd run module2.8:verify` pass, covering lockout, recovery-token reuse rejection, password/session invalidation, device metadata, encrypted secrets, append-only events, and email retry scheduling.

**Production credential requirement**: A stable random `MFA_ENCRYPTION_KEY` of at least 32 characters is configured locally. Store a separate production value in the deployment secret manager and do not rotate it without re-encrypting existing secrets.

---

## 📌 Module 3: Knowledge Ingestion & Domain-Aware Smart Chunking
*Status*: **COMPLETED** - ingestion, review, publication, and tenant-isolated indexing verified

- [x] **Task 3.0**: Add tenant-isolated, versioned knowledge items with draft/published/archived lifecycle, immutable revisions, audit events, and index/delete job records (`0010_knowledge_lifecycle.sql`). Add owner/admin API routes and dashboard workspace for create, edit, publish, archive, filtering, and review.
- [x] **Task 3.1**: Harden the FastAPI RAG service with validated configuration, internal API-key authentication, request IDs, JSON logs, liveness/readiness endpoints, and deterministic FAQ/product/article/policy chunk preview contracts with containerized tests.

- [x] **Task 3.2**: Build secure file upload/storage registration and idempotent document ingestion jobs. Added immutable migration `0011_secure_document_ingestion.sql`, private S3-compatible presigned uploads (MinIO/R2/S3), owner/admin and plan quota enforcement, filename/MIME/signature/size/checksum validation, tenant+checksum idempotency, verification-before-ready processing, ingestion job status/stage/progress/error fields, RLS/grants, secure BFF routes, and dashboard upload progress UI. Interrupted browser uploads can be resumed by selecting the same file: an existing `uploading` record receives a fresh presigned URL, private object keys remain hidden, and the relevant processing list is refreshed after completion. An incomplete record may be explicitly reclassified between compatible import types only when checksum, size, and extension still match; ready/processing/indexed records remain immutable. Upload errors expose safe backend validation messages instead of generic Axios status text. The dashboard CSP explicitly allows only the configured public storage origin for direct PUT requests. Live catalog, FAQ, and document MinIO acceptance passes.
- [x] **Task 3.3**: Build CSV Product Catalog Auto-Header Normalizer (Maps varying CSV headers into standard product schema with images, prices, buy links). Added leased/stale-recoverable CSV workers, bounded streaming download and deterministic dialect/encoding/header detection, confidence-scored mapping, validation/review corrections, safe paginated previews, audit events, idempotent confirmation, stable SKU fallback identities, and knowledge revisions. The 2026-08-02 audit added brand/sale-price fields, a column cap, reviewable missing-name mappings, terminal failure at the retry limit, and immutable tenant-integrity migration `0014_catalog_tenant_integrity.sql`. Live MinIO acceptance and the cumulative `npm.cmd run verify:module3.3` gate pass.
- [x] **Task 3.4**: Build the production FAQ ingestion and review workflow. Existing parser/worker/schema/service work was audited and completed with CSV, explicit `Q:`/`A:`, heading/body, and separated-block parsing; bounded deterministic normalization; orphan/rejected evidence; exact, normalized, near-duplicate, and conflicting-answer review; confidence and safe previews; corrections, CSV mapping, include/exclude decisions, cancellation, and transactionally idempotent confirmation. Stable tenant-scoped FAQ identities create immutable draft revisions while retaining `published_version`. Migration `0015_faq_review_hardening.sql` adds explicit review decisions and tenant-scoped actor/job/knowledge/document/import foreign keys. Owner/admin mutation enforcement, read-only viewer behavior, secure BFF routes, paginated/searchable dashboard review, retry/terminal failure handling, and live MinIO acceptance are complete. The dashboard now supports page-scoped draft selection and bulk publication (up to 100 selected items), plus FAQ `Confirm as drafts`, `Confirm & publish`, and idempotent `Publish approved FAQs` actions. Every item retains the normal immutable revision, audit, index-job, RLS, and role-authorization semantics; partial failures remain selected for correction.
- [x] **Task 3.5**: Build deterministic PDF, DOCX, TXT, and Markdown extraction and hierarchical review. `pypdf` provides bounded page-aware PDF text extraction with explicit encrypted, malformed, empty-page, and image-only outcomes. DOCX ZIP/XML parsing rejects traversal, excessive expansion/entries, macros, embedded objects, external relationships, and malformed archives while preserving headings, paragraphs, lists, and tables. TXT encoding/newline handling and Markdown headings, lists, blockquotes, tables, links, code, and escaped HTML remain data-only. Tenant-isolated review tables, deterministic chunks/source locations, leased worker recovery/retries, pre/post-review cancellation, correction/include-exclude controls, secure BFF/dashboard pagination, stable source revisions, idempotent confirmation, and published-version preservation are implemented by immutable migrations `0016` and `0017`. The cumulative `npm.cmd run verify:module3.5` gate passes with 19 migrations, forced/auth RLS, 39 RAG tests, 47 dashboard tests and production build, CSV/FAQ regressions, and live MinIO document acceptance. No AI provider or provider key was added.
- [x] **Knowledge Center navigation**: Vector Index, Retrieval Inspector, Document Extraction, FAQ Imports, and Catalog Imports use one accessible collapsible card pattern. Expand/collapse preferences persist per browser, operational polling continues while content is hidden, compact state/review/failure summaries remain visible, and the primary Knowledge Library stays open.
- [x] **Task 3.6**: Build the provider-neutral embedding and Qdrant indexing pipeline. Voyage is the production provider boundary with `voyage-4-lite`, 1024 dimensions, cosine distance, and distinct `document`/`query` modes; deterministic embeddings support tests and keyless local acceptance. Versioned physical collections use `tenant_knowledge_g{generation}_{configuration-checksum-prefix}` and never mix incompatible configurations. Durable leased jobs use deterministic tenant/revision/chunk point IDs, bounded batching/concurrency/retries, stale recovery, safe errors, verified expected/actual counts, publication eligibility checks, replacement-after-success, tenant-filtered archive deletion, and generation activation/rollback metadata. Immutable migrations `0018`, `0019`, and `0020` add generation state, forced-RLS indexed revision state, composite tenant foreign keys, job leases/counts/checksums, and narrowly granted reconciliation/activation functions. Migration `0024_embedding_stale_generation_job_cleanup.sql` cancels stranded jobs from superseded draining/retired/failed generations during migration and every future generation activation. Index status is scoped to the current `tenant_knowledge` building/active generation, so historical jobs remain stored without inflating current pending/failed counts. Owner/admin APIs and BFF routes expose retry/re-index controls; all authenticated tenant roles can view secret-free provider/model/progress status in the dashboard.
- [x] *Verification*: On 2026-08-03, `npm.cmd run verify:module3.6` passed with 22 immutable migrations, environment validation, forced/auth RLS, Qdrant tenant filtering, shared/API checks, 49 dashboard tests plus production build, 47 RAG tests, and CSV/FAQ/document/embedding live acceptance. On 2026-08-05, the stale-generation hardening passed migration and forced/auth RLS checks, shared/API builds, Qdrant verification, dashboard typecheck/lint/62 tests/production build, and real Voyage `module3:embedding-live` acceptance. Live acceptance now covers tenant isolation, revision replacement, archive deletion, generation-switch cancellation with cleared leases, current pending count zero, and idempotent draining.

---

## 📌 Module 4: High-Accuracy RAG Engine, Sales Prompts & Cost Metering
*Status*: **COMPLETED** - retrieval, grounded generation, and tenant-isolated provider cost metering verified

- [x] **Task 4.1**: Build tenant-isolated hybrid retrieval without answer generation. `POST /v1/retrieval/search` embeds queries through the active generation's provider in `query` mode, searches only its physical Qdrant collection with mandatory tenant/generation/metadata filters, performs PostgreSQL full-text and exact SKU/product-code/name retrieval, revalidates publication/index eligibility, and applies deterministic reciprocal-rank fusion, a strong exact-code boost, stable-chunk deduplication, and a two-chunk per-item cap. Migration `0021_tenant_retrieval_lexical_index.sql` adds a rebuildable generation-aware lexical table with forced RLS, composite tenant foreign keys, GIN/exact/filter/lifecycle indexes, current-index backfill, and application ACL verification. Index/delete jobs maintain lexical and vector state together. Authenticated tenant roles can use the Express route and secure BFF; the knowledge dashboard exposes bounded filters and ranked evidence with source/revision and branch-score traceability.
- [x] *Task 4.1 verification*: On 2026-08-03, `npm.cmd run verify:module4.1` passed environment validation, 23 migrations, forced/auth RLS, Qdrant filtering, shared/API checks, dashboard typecheck/lint/52 tests/production build, 54 containerized RAG tests, CSV/FAQ/document/embedding regressions, and deterministic retrieval live acceptance. The evaluation measured Recall@5=1.0, Recall@10=1.0, MRR=1.0, exact SKU/product-code hit rate=1.0, empty-result correctness=1.0, cross-tenant leakage=0, stale-result rate=0, and p95=182 ms. Real Voyage acceptance remains pending because no real key was configured; no real-provider claim is made.
- [x] *Task 4.1 document-metadata regression*: On 2026-08-05, retrieval began normalizing legacy JSON-serialized document hierarchy and source-location metadata from PostgreSQL/Qdrant into native response structures, while future vector payloads decode those fields before indexing. Containerized RAG acceptance passed with 73 tests. A live tenant-scoped `product warranties` replay returned HTTP 200 with the expected two-level hierarchy instead of FastAPI `ResponseValidationError`.
- [x] *Task 4.1 structured-source hardening*: On 2026-08-05, imported catalog/FAQ provenance objects were normalized into `source_location` while the response `source` remains a bounded string or `null`. This prevents FastAPI response validation from turning valid product results into a 503, and lexical fusion no longer discards structured provenance when no display source exists. All 69 containerized RAG tests passed, and a replay against the reported uploaded catalog returned five valid product results with HTTP 200.
- [x] **Task 4.2**: Integrate provider-neutral bounded cross-encoder reranking with Voyage `rerank-2.5-lite` initially, deterministic keyless mode, exact SKU/product-code protection, stable deduplication/per-item limits, Top-3 context selection, safe hybrid fallback, sanitized telemetry, API/BFF strategy selection, dashboard hybrid/reranked inspector, and live quality/fallback acceptance. No migration was required.
- [x] *Task 4.2 verification*: `npm.cmd run verify:module4.2` passed on 2026-08-03. The gate covered 23 migrations, forced tenant/auth RLS, Qdrant filtering, shared/API checks, dashboard 53 tests and production build, 67 containerized RAG tests, all Module 3 live regressions, Module 4.1 retrieval acceptance, and Module 4.2 live deterministic/Voyage/fallback passes. Completed live quality was Recall@3/MRR@3/nDCG@3/rank-1 = 1.0, exact retention = 1.0, leakage/stale rate = 0, and p95 reranker/end-to-end = 667/782 ms. Voyage official docs verified `rerank-2.5` and `rerank-2.5-lite`; this implementation defaults to `rerank-2.5-lite`, sends only query/documents, and uses documented `relevance_score` semantics. Real-provider acceptance ran with the configured key; deterministic and missing-credential fallback acceptance also ran.
- [x] **Task 4.3**: Build grounded response contracts and sales-response formatting without an LLM call. Shared strict Zod schemas cover generation requests, evidence references, structured responses, product cards, citations, fallbacks, channels, and support states. Versioned `4.3.0` sales/support prompt policies are externalized under `packages/shared/src/prompts`. The deterministic builder consumes only reranked Top-3 evidence, preserves revision/chunk/source traceability, detects conflicting SKU details, rejects tenant/lifecycle mismatches when present, sanitizes tenant brand data, validates URLs, never invents product fields, disables incomplete buy cards, and provides stable no-evidence/conflict/incomplete/handoff fallbacks. Authenticated API/BFF preparation routes and the retrieval inspector expose safe metadata, cards, citations, warnings, and fallbacks without exposing system prompts or raw evidence blocks. No migration, provider call, secret, or configuration was added.
- [x] *Task 4.3 verification*: On 2026-08-04, environment, 23 migrations, tenant/auth RLS, Qdrant isolation, shared build, API typecheck, `npm.cmd run dashboard:verify` (54 tests, lint, typecheck, production build), the full `npm.cmd run verify:module4.2` cumulative regression gate, `npm.cmd run verify:module4.3`, deterministic `npm.cmd run module4:grounded-live`, and `git diff --check` passed. Contract acceptance covers product price/sale fields, missing price/link, invalid URLs, citation allowlisting, cross-tenant/lifecycle rejection, brand escaping, no evidence, conflicting product records, and human handoff.
- [x] **Task 4.4**: Add provider-neutral grounded answer generation with deterministic routing and OpenRouter structured outputs. Ordinary product/FAQ requests route to `primary`; policy/article, comparison, multi-product, multi-source, long, and explanation-depth requests route deterministically to `complex`; retryable selected-model failures may use the configured `fallback` model. Current configurable defaults verified against OpenRouter's official model catalog on 2026-08-04 are `google/gemini-2.5-flash-lite`, `google/gemini-2.5-pro`, and `openai/gpt-oss-20b`; all advertise structured-output support and have context/output limits above local bounds. `GenerationProvider` has OpenRouter and deterministic implementations, strict response/usage parsing, sanitized retryable errors, bounded timeout/attempts/output, and optional safe attribution headers. Finalization rejects unknown citations/product sources, model product cards, unsupported numeric/availability/product-code claims, invented URLs, HTML/script content, internal reasoning/prompt disclosure, invalid JSON/schema, and deterministic state/fallback tampering. Module 4.3 remains authoritative for cards, product facts, citations, and fallback/handoff state. No-evidence, conflict, unsafe-product, and handoff states skip generation. Authenticated Express/BFF respond routes and the dashboard inspector expose only finalized responses and safe operational metadata. No migration, usage persistence, cost persistence, conversation storage, or streaming was added.
- [x] *Task 4.4 verification*: On 2026-08-04, `npm.cmd run module4:generation-live` passed deterministic provider-contract acceptance and a real configured OpenRouter structured-output call. The suite covers primary/complex routing, structured request shape and authorization without key logging, prompt-injection isolation, citation/product-card/numeric/URL/HTML validation, timeout/network/429/5xx retries, non-retryable authentication/JSON/schema failures, fallback model selection, usage totals, skip-generation states, deterministic provider failure fallback, tenant/lifecycle rejection, and API/BFF authorization structure. `npm.cmd run verify:module4.4` passed shared/API checks, dashboard typecheck/lint/57 tests/production build, deterministic acceptance, and real OpenRouter acceptance. The requested environment, 23-migration, tenant/auth RLS, Qdrant, Module 3.6, Module 4.1, Module 4.2, Module 4.3, and `git diff --check` regressions also passed. Module 4.2 replay preserved perfect fixture quality with zero leakage/stale results and exercised deterministic, real Voyage, and safe fallback modes.
- [x] *Task 4.4 product-generation regression*: On 2026-08-05, retrieval was hardened to hydrate authoritative product fields and URLs from the active PostgreSQL revision before grounding. Product evidence now replaces stale labeled product lines with canonical structured values, OpenRouter receives the exact required fallback/handoff state, approved URLs tolerate sentence punctuation, equivalent supported availability wording (`in stock`/`available`) is accepted while opposite states remain rejected, and safe validation codes remain observable. The `NS-STAND-410` live product-details replay returned description, `29.99 USD`, stock, SKU, category, its approved URL, and a one-attempt validated OpenRouter answer with citation `e1`. Shared/API checks, 70 RAG tests, grounded/deterministic generation acceptance, and `git diff --check` passed.
- [x] **Task 4.5**: Build tenant-isolated usage, quota, budget, token, and provider-cost metering. Immutable migrations `0022_tenant_usage_metering.sql` and `0023_usage_cascade_trigger_hardening.sql` add a durable logical request ledger, append-only attempt history, forced RLS, tenant-scoped foreign keys, provider-request and operation idempotency, exact `NUMERIC(20,12)` USD storage, actual/estimated/unavailable/not-applicable cost states, versioned pricing snapshots, reporting indexes, and superadmin/admin-only platform reporting. A required UUID `operation_id` is the idempotency boundary because `X-Request-ID` alone is optional/regenerated correlation data. Every accepted logical assistant request consumes one monthly quota unit, including skipped, deterministic, invalid-output, fallback, and provider-error results; retrying the same operation consumes none. Owner/admin tenant settings may set `ai_budget_usd`; conservative known-model reservations reject avoidable calls safely under concurrency. OpenRouter tokens and validated reported cost are persisted when present; otherwise known models use pricing snapshot `openrouter-2026-08-04-v1`. Unknown models remain unavailable, never zero. Voyage embedding/rerank usage is not invented or persisted because current service responses expose no reliable provider usage.
- [x] *Task 4.5 APIs/UI*: Authenticated tenant summary and owner/admin budget APIs plus secure BFF routes drive real dashboard cost, quota/budget progress, 7/30/90-day trends, tokens, failures, fallbacks, latency, and provider/model views. Platform superadmins/admins receive platform cost and per-tenant breakdowns; support and tenant users cannot access platform-wide financial data. Usage storage contains no prompts, queries, evidence, answers, vectors, provider bodies, credentials, revenue, invoices, markup, or customer prices.
- [x] *Task 4.5 verification*: On 2026-08-04, `npm.cmd run verify:module4.5` passed environment validation, 25 immutable migrations, tenant/auth forced-RLS and usage ACL checks, shared/API type checks, Module 4.4 regressions including real configured OpenRouter generation, 60 dashboard tests/lint/production build, deterministic `module4:usage-live`, and `git diff --check`. Focused acceptance covered cross-tenant isolation, append-only history, exact decimal estimates/rounding, all cost states, unknown pricing, logical/provider idempotency, retry/fallback attribution, concurrent quota boundaries, monthly rollover, budget rejection, and support denial for platform financial data.

---

## Module 4.6: Conversation Core & Tenant Chat Playground
*Status*: **COMPLETED (2026-08-07)**

- [x] **Task 4.6.1 - Contracts and persistence**: Immutable `0025_conversation_core.sql` adds tenant-scoped customer/identity/conversation/message/citation/summary/event persistence, forced RLS, composite tenant foreign keys, indexes, least-privilege grants, monotonic sequences, explicit retention, and lifecycle/handling state. PostgreSQL is durable truth.
- [x] **Task 4.6.2 - Identity and lifecycle APIs**: Authenticated playground identity plus create/list/read/archive/reset/delete, paginated message history, and lifecycle/status APIs are available through Express and same-origin BFF routes. `web` and `whatsapp` remain contract-only channels.
- [x] **Task 4.6.3 - Bounded memory service**: Versioned rolling summaries and bounded recent turns feed provider-neutral context. Redis supplies TTL cache, locks, and coordination only; PostgreSQL reconstruction is verified after cache loss.
- [x] **Task 4.6.4 - Grounded orchestration integration**: Customer messages persist before retrieval/generation; every turn runs fresh RAG, grounded finalization, canonical citations/cards/fallbacks, safe provider metadata, and Module 4.5 usage-ledger linkage.
- [x] **Task 4.6.5 - Concurrency, status, and retention**: Tenant-operation idempotency, one active generation, ordered assistant completion, progress states, configurable deadlines, archive/delete distinction, and bounded idempotent hard purge are implemented.
- [x] **Task 4.6.6 - Tenant Chat Playground**: Responsive dashboard playground includes conversation/history workflows, lifecycle actions, status polling, cards, citations, fallback/handoff presentation, channel/locale controls, safe usage/cost diagnostics, accessible states, and read-only role behavior.
- [x] **Task 4.6.7 - Security and acceptance**: Encrypted payload persistence, cross-tenant concealment, role controls, XSS-safe text rendering, ordering, duplicate/concurrent operations, cache reconstruction, summary rollover, usage linkage, fallback persistence, purge, deterministic flow, and configured OpenRouter flow are covered.
- [x] **Memory decision**: PostgreSQL is authoritative, Redis is rebuildable hot state, and Qdrant remains published knowledge only. Mem0, Zep, provider threads, and cross-conversation semantic memory remain deferred pending privacy design.
- [x] **Security configuration**: Local persistence uses a dedicated backend-only `CONVERSATION_ENCRYPTION_KEY`, never MFA/JWT keys. Production requires KMS-backed per-tenant envelope encryption and rotation procedures.
- [x] *Verification*: On 2026-08-07, `npm.cmd run verify:module4.6` passed environment, 27 migration-file checksum/RLS/ACL checks, Qdrant, 73 RAG tests, Module 3 live ingestion/embedding regressions, retrieval/rerank deterministic/real-Voyage/fallback acceptance, Module 4 generation/usage regressions, 69 dashboard tests/lint/production build, deterministic conversation acceptance, configured OpenRouter conversation acceptance, hard purge, and `git diff --check`.

## Module 4.7: AI Conversation & Sales Orchestration Core
*Status*: **COMPLETED (2026-08-08)**

- [x] **Task 4.7.1 - Versioned contracts**: Added strict shared `AssistantTurnResult` envelopes for social, grounded, clarification, action, handoff, and boundary turns, preserving `GroundedResponse` for grounded turns plus intent, confidence, sales stage, next action, tools, policy, handoff, conversion, and safe diagnostics schemas.
- [x] **Task 4.7.2 - Persistence**: Added immutable forced-RLS migration `0026_ai_sales_orchestration.sql` for tenant assistant profiles, conversation agent/sales state, append-only turn decisions, and append-only conversion events. `0027_orchestration_history_maintenance.sql` preserves append-only behavior while allowing the existing privileged cleanup context.
- [x] **Task 4.7.3 - Controlled orchestration**: Added deterministic intent fast paths, provider-neutral low-cost classification boundary, policy routing, sales-stage tracking, typed tool registry, honest handoff requests, and no-evidence clarification without automatic takeover.
- [x] **Task 4.7.4 - Memory and evidence boundaries**: Customer preferences remain encrypted non-authoritative context; every business turn retrieves fresh published evidence, and temporary embedding outages use tenant/lifecycle-validated lexical-only fallback.
- [x] **Task 4.7.5 - Profile APIs and authorization**: Added owner/admin profile update API, authenticated read API, secure same-origin BFF route, audit logging, structured controls, and viewer/agent read-only behavior.
- [x] **Task 4.7.6 - Conversation integration**: Existing send APIs remain compatible, one quota unit and `operation_id` idempotency remain authoritative, decisions/events are persisted, and handling stays `bot_active` until a future live-agent assignment.
- [x] **Task 4.7.7 - Playground**: Added profile controls, intent/stage/next-action diagnostics, CTA and handoff-requested presentation, collapsible usage diagnostics, duplicate fallback suppression, accessible states, and XSS-safe rendering.
- [x] **Task 4.7.8 - Operational health**: API health now surfaces safe orchestration stage readiness; deterministic Docker verification restores the normal environment-resolved RAG service after tests.
- [x] **Task 4.7.9 - Verification**: RAG tests pass with lexical fallback coverage; dashboard lint, 71 tests, typecheck, and production build pass; database migration, forced-RLS, auth-RLS, and Module 4.7 live acceptance pass with configured OpenRouter.
- [x] **Task 4.7.10 - Scope guard**: No agent framework, arbitrary URL tool, credential exposure, raw transcript evidence, live presence/assignment, public widget, WhatsApp delivery, payments, or destructive business action was added.
- [x] *Verification*: Final `npm.cmd run verify:module4.7` passed on 2026-08-08 in 8m24s. It covered Module 3 ingestion/indexing, real Voyage embedding/retrieval, reranking/fallback, grounded and real OpenRouter generation, usage, 29 migrations, forced/auth RLS, Qdrant isolation, 74 RAG tests, 71 dashboard tests/build, and the expanded orchestration scenarios plus `git diff --check`.

---

## 📌 Module 5: Human Agent Conversation Operations, Routing & Takeover
*Status*: **IN PROGRESS - Modules 5.1-5.8 complete; Module 5.9 is next**

### Current Slice: Modules 5.7-5.8 - Agent Delivery and Supervisor Controls
*Status*: **COMPLETE (2026-08-09) - Modules 5.7 and 5.8 only; Module 5 remains incomplete**

- [x] Define a tenant-scoped operational agent profile without changing the existing membership role model.
- [x] Add presence states: `available`, `busy`, `away`, and `offline`.
- [x] Add automatic-assignment opt-in, supported languages, supported channels, skills/departments, working hours, timezone, and maximum concurrent conversations.
- [x] Add durable heartbeat/last-activity metadata and a bounded workload counter.
- [x] Keep PostgreSQL as durable truth; use Redis only for expiring presence/heartbeat/cache coordination.
- [x] Enforce tenant isolation, forced RLS, composite tenant foreign keys, least-privilege grants, and owner/admin/agent/viewer authorization.
- [x] Ensure inactive, deactivated, suspended, or expired-heartbeat agents cannot be considered available.
- [x] Add authenticated tenant APIs and secure same-origin BFF routes for reading/updating profiles and presence.
- [x] Add dashboard controls for an agent's own presence and owner/admin management of operational profiles.
- [x] Add deterministic presence-expiry and workload/capacity acceptance tests.
- [x] Add migration, RLS, API authorization, dashboard, Redis, and cross-tenant regression verification.
- [x] Update `brain.md` and `DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md` with the Module 5.1 contract and test commands.

- [x] **Task 5.1 - Agent presence and routing profile**: Added migration `0028_agent_operational_profiles.sql`, tenant-isolated APIs/BFF routes, Redis-TTL heartbeat handling with PostgreSQL fallback, capacity-safe workload updates, audit events, and dashboard controls. Verified with `npm.cmd run verify:module5.1`.
- [x] **Task 5.2 - Queue and assignment persistence**: Migrations `0029_queue_assignment_persistence.sql` and `0030_assignment_operation_idempotency.sql` add forced-RLS queues, eligible operational profiles, idempotent handoff requests, append-only assignment leases/history, tenant-wide operation compatibility, conversation priority/deadline state, encrypted notes, tags, and append-only safe operational events. Management APIs/BFF routes, internal transactional offer/accept/release primitives, and the owner/admin queue screen are implemented. Automatic routing, takeover transitions, and the inbox remain deferred.
- [x] **Task 5.3 - Handoff policy and triggers**: Added migration `0031_handoff_policy_and_trigger_state.sql`, bounded tenant policy contracts, deterministic triggers, compatible queue selection, effective availability summaries, idempotent request reuse, audited cancellation, safe wording, policy APIs/BFF, and `/dashboard/handoff-policy`. Conversations remain `bot_active`; no agent is selected or assigned. Focused verification passes with `npm.cmd run verify:module5.3`.
- [x] **Task 5.4 - Eligibility and automatic routing engine**: Immutable migration `0032_automatic_routing_engine.sql` adds forced-RLS durable round-robin cursors, routing metadata, bounded reassignment state, reservation units, and lease indexes. Tenant-scoped deterministic routing filters active membership/profile, presence, fresh PostgreSQL heartbeat, capacity, timezone-aware working hours, channel/locale, skills, and permissions; least-loaded normalized workload and durable round-robin strategies use stable tie-breaking and priority/deadline ordering. Offers reserve capacity while conversations remain `bot_active`; bounded expiry releases reservations, records safe events, requeues with backoff, and avoids the previous agent when alternatives exist. Configurable worker, diagnostics, authenticated routing controls, shared contracts, queue dashboard health, and focused acceptance are implemented. Full local-stack cumulative verification is `npm.cmd run verify:module5.4`.
- [x] **Task 5.4 ACL/fixture repair**: Immutable migrations `0038_routing_worker_claim_acl.sql` and `0039_routing_orphan_repair.sql` grant the bounded tenant-claim function to the application role, reconcile that grant during bootstrap, remove unreachable historical live-test fixture rows, and require the claim function to join the tenant registry. Module 5.5/5.6 live cleanup now removes tenant-scoped fixtures explicitly before deleting test tenants.
- [x] **Task 5.5 - Handoff state machine**: One transactional service now owns `bot_active -> handoff_requested -> queued -> assigned -> human_takeover -> resolved`, identity-bound accept/decline, bounded snooze/resume, atomic transfer, resolve/reopen, and explicit encrypted-memory handback. UUID operation replay is durable, workload reservations release exactly once, terminal assignment history stays immutable, and AI work is skipped or late output suppressed during takeover. Migrations `0034_handoff_takeover_state_machine.sql`, `0035_handoff_takeover_application_acl.sql`, and `0036_assignment_transition_application_acl.sql` add state versions, replay records, transfer intent, handback memory, forced RLS, least-privilege ACLs, and the controlled assignment-update grant. The existing playground remains usable during takeover and shows customer-safe handling state. No inbox, human reply composer, WebSockets, or supervisor force action was added. Verify with `npm.cmd run verify:module5.5`.
- [x] **Task 5.6 - Human agent inbox and conversation workspace**: Added centralized assigned-to-me, offered-to-me, unassigned, waiting, active, snoozed, resolved, and archived views; bounded validated filters and stable cursors; tenant/role-aware metadata redaction and workspace authorization; paginated encrypted transcripts; assignment/handoff history, summaries, notes, tags, citations/cards, diagnostics, responsive console UI, and Module 5.5-backed controls with stable client operation IDs. Immutable migration `0037_human_agent_inbox_indexes.sql` adds only proven inbox indexes and the required summary/citation read grant. The legacy transcript/note/tag routes now enforce the same authorization boundary. No reply composer, claim, realtime, or force action was added. Verify with `npm.cmd run verify:module5.6`.
- [x] **Task 5.7 - Agent actions and human reply delivery**: Immutable migration `0040_human_reply_delivery.sql` adds forced-RLS claim/send replay ledgers and authoritative delivery/attempt state; immutable ACL follow-up `0042_human_controls_application_acl.sql` preserves least-privilege access through bootstrap reconciliation. Agent-only claims lock conversation, handoff, assignment, queue, user/profile, eligibility, and capacity state; replies are accepted-owner-only, encrypted, ordered, retention-linked, idempotent, AI-suppressed, and delivered locally for playground after the persistence transaction. Typed future web/WhatsApp adapter boundaries, bounded retry/stale recovery, API/BFF routes, and the existing inbox composer are implemented. `npm.cmd run verify:module5.7` passed live on 2026-08-09.
- [x] **Task 5.8 - Supervisor and tenant controls**: Immutable migration `0041_supervisor_conversation_controls.sql` adds a forced-RLS, append-only replay/audit ledger with encrypted internal reasons; `0042` preserves its application ACL. A separate owner/admin service and route implement assignment, reassignment, forced takeover/resolve/Return to AI, inactive-agent recovery/requeue, and queue/priority/deadline changes without agent impersonation. Active same-tenant agent eligibility/capacity, atomic workload ownership, old-owner reply denial, safe customer events, and a role-gated existing-inbox confirmation modal are enforced. Existing queue/team/handoff-policy configuration screens remain authoritative. Final `npm.cmd run verify:module5.8` passed live in 309.8s on 2026-08-09 and includes 5.7 regressions.
- [ ] **Task 5.9 - Real-time coordination and notifications**: Use tenant-scoped WebSocket events and Redis fan-out for messages, queue changes, assignment, presence, typing, takeover, transfer, and handback. Add dashboard notifications first and reconstruct state after reconnect or Redis loss.
- [ ] **Task 5.10 - SLA and operational analytics**: Track first response, queue wait, human response, resolution, abandonment, AI containment, takeover, reassignment, missed SLA, and agent workload without exposing transcript content in aggregate reports.
- [ ] **Task 5.11 - Security and lifecycle hardening**: Enforce tenant isolation, role authorization, encrypted content, retention/deletion propagation, presence expiry, lease recovery, inactive-agent unassignment, session revocation behavior, rate limits, bounded notes/tags, and append-only assignment history.
- [ ] **Task 5.12 - End-to-end acceptance**: Verify explicit and policy handoff, no-agent queueing, automatic assignment, competing claims, capacity transitions, timeout/reassignment, human messaging with AI suppression, transfer, resolve/reopen, **human-to-AI handback with memory continuity**, Redis reconstruction, cross-tenant denial, inactive-agent recovery, and usage/cost attribution.
- [ ] *Flow Builder readiness*: Expose typed operations for `check availability`, `request handoff`, `route to queue`, `assign agent`, `wait in queue`, `human takeover`, and `return to AI`; future no-code flows must use these policy-governed operations.

---

## 📌 Module 6: Embeddable Web Sales Widget (Shadow DOM SDK)
*Status*: **NOT STARTED**

- [ ] **Task 6.1**: Build encapsulated Web Component Shadow DOM host (`widget.js` < 25KB).
- [ ] **Task 6.2**: Connect the widget to the conversation core and Module 5 queue/takeover lifecycle with reconnect-safe real-time delivery.
- [ ] **Task 6.3**: Build floating chat, header/logo, themes, message states, typing/presence, queue/assignment status, and accessible mobile drawer.
- [ ] **Task 6.4**: Build deterministic Product Card UI with image, title, regular/sale price, stock state, and approved product link.
- [ ] **Task 6.5**: Build consent-aware tenant-configurable lead capture for name, email, and phone.
- [ ] *Verification*: Embed `widget.js` on a test page and verify CSS isolation, mobile behavior, conversation recovery, grounded cards/citations, AI-to-human takeover, human messaging, and return to AI.

---

## 📌 Module 7: Meta WhatsApp Business Cloud API Integration
*Status*: **NOT STARTED**

- [ ] **Task 7.1**: Build WhatsApp webhook verification endpoint (`GET /api/v1/integrations/whatsapp/webhook`).
- [ ] **Task 7.2**: Validate webhook signatures (`X-Hub-Signature-256`) and support secret rotation.
- [ ] **Task 7.3**: Add fast acknowledgment and Redis `wam_id` deduplication (respond under 500 ms).
- [ ] **Task 7.4**: Build multi-tenant phone-number routing and tenant-owned WhatsApp connection management.
- [ ] **Task 7.5**: Build bounded outbound delivery, status reconciliation, retries, templates, and safe failure persistence.
- [ ] **Task 7.6**: Reuse Module 5 queues, assignments, agent inbox, human takeover, and return-to-AI behavior for WhatsApp.
- [ ] *Verification*: Simulate signed webhooks and verify fast acknowledgment, deduplication, tenant routing, grounded AI response, human assignment, human reply delivery, return to AI, and retry/status handling.

---

## 📌 Module 8: Business Admin Dashboard (Next.js 16+)
*Status*: 🚧 **IN PROGRESS** (foundation completed through Module 2.7 Part 1)

- [x] **Task 8.1**: Set up the Next.js 16 App Router dashboard foundation with Tailwind CSS and reusable UI tooling (completed in Module 2.7 Part 1).
- [ ] **Task 8.2**: Build Knowledge Base Management UI (Upload PDF/CSV, view parsing status, FAQ editor).
- [ ] **Task 8.3**: Build Interactive Bot Simulator Sandbox.
- [ ] **Task 8.4**: Build Leads & Chat History Transcript Viewer.
- [ ] **Task 8.5**: Build Widget Customizer & Script Tag Generator (Change colors, logo, greeting text, copy script tag).
- [ ] **Task 8.6**: Build API Usage & Cost Progress Bar Widget + Super-Admin Profit Margin Dashboard.
- [ ] *Verification*: Perform complete end-to-end admin workflow test (Signup, Upload CSV, Test in Sandbox, Customizer, Usage Check).
