# Master Development Plan & Modular Testing Guide
## AI Customer Service & Sales SaaS Platform

This document serves as the **authoritative step-by-step build blueprint**. Every module is broken down into explicit **Development Goals**, a **Functional Feature Checklist**, and an **Automated & Manual Testing Verification Plan**. 

No module is marked complete until every test item in its verification plan passes 100%.

---

## 🛡️ Real-World Production Engineering Standards

Every line of code written across all 9 modules must strictly comply with these 6 production engineering standards:

1. **Strict Type Safety & Boundary Validation**:
   - All inbound HTTP request bodies, headers, and query parameters MUST be validated at the controller boundary using `Zod` or `class-validator`.
   - Environment variables MUST be validated at startup (`env.ts` with Zod schema). Application MUST crash immediately on boot if any required secret is missing.
2. **Migration-Driven Database Schema Management**:
   - Zero manual database edits in production or local environments.
   - All DDL changes MUST be versioned SQL migrations managed via `Drizzle ORM` / `Prisma`.
   - Multi-step operations MUST be wrapped in atomic PostgreSQL transactions (`BEGIN ... COMMIT`).
3. **Resilience, Retries & Circuit Breakers**:
   - All external LLM, Embedding, Reranker, and Meta Webhook API calls MUST implement automatic exponential backoff retries (3 attempts).
   - Graceful fallback responses MUST execute if external AI providers or vector databases time out.
4. **Asynchronous Task Queue & Idempotency**:
   - Long-running document parsing (PDF, DOCX, CSV) MUST run asynchronously via `BullMQ` + `Redis` workers.
   - File uploads MUST be idempotent (re-uploading the same file updates existing vector chunks without duplicating embeddings).
5. **Prompt Template Separation & Context Guardrails**:
   - Prompt templates MUST be externalized into template files (`/prompts/*.prompt.ts`), never hardcoded in inline code.
   - Context token counts MUST be measured and pruned before passing to LLMs.
6. **Structured JSON Telemetry & Traceability**:
   - All logs MUST output structured JSON (`Winston`/`Pino`) containing `timestamp`, `level`, `tenant_id`, `trace_id`, and `duration_ms`.
   - Every HTTP request MUST generate/propagate a unique `X-Request-ID` header.

---

## 🏗️ Master Module Roadmap Overview

```
+-----------------------------------------------------------------------------------+
|                            DEVELOPMENT MODULE PIPELINE                            |
+-----------------------------------------------------------------------------------+
| Module 1: Monorepo Foundation & Multi-Tenant PostgreSQL/Qdrant Setup              |
| Module 2: Authentication, Tenant Registry & Security API                          |
| Module 2.7: Incremental Dashboard & API Testing UI                                |
| Module 3: Knowledge Ingestion & Domain-Aware Smart Chunking (PDF/CSV/FAQ)         |
| Module 4: High-Accuracy RAG, Sales Prompt Engine & API Cost Metering              |
| Module 4.6: Conversation Core & Tenant Chat Playground                            |
| Module 5: Human Agent Conversation Operations, Routing & Takeover                 |
| Module 6: Embeddable Web Sales Widget (Shadow DOM SDK & Streaming UI)             |
| Module 7: Meta WhatsApp Business Cloud API Integration                            |
| Module 8: Platform Operations and Business Administration                          |
| Module 9: Policy-Governed Agentic Runtime, Quality and AI Economics                |
+-----------------------------------------------------------------------------------+
```

---

## 📌 Module 1: Monorepo Foundation & Database Infrastructure

**Status: ✅ COMPLETED** — verified by `npm run verify:module1`.

### 1.1 Development Goals
Establish the repository structure, database environment configs, PostgreSQL database migrations with Row-Level Security (RLS), and Qdrant vector database initialization scripts.

### 1.2 Functional Checklist
- [x] Initialize workspace directory structure (Node.js API, Python FastAPI RAG Service, Next.js Admin UI, widget, and shared package).
- [x] Create `.env.example` with validated database, JWT, Redis, Qdrant, and provider configuration.
- [x] Execute versioned PostgreSQL migrations creating the core schema and migration ledger.
- [x] Configure forced PostgreSQL Row-Level Security (RLS) policies and cross-tenant foreign-key protection.
- [x] Set up and live-test the Qdrant collection with `tenant_id` payload indexing and int8 quantization.

### 1.3 Verification & Testing Plan
* **Test 1.1 (DB Schema Verification)**: Run database migration script and verify all tables, primary keys, foreign keys, and indexes exist.
* **Test 1.2 (RLS Data Isolation Test)**:
  * Insert test record for `Tenant A` and `Tenant B`.
  * Execute query under `Tenant A` session context (`SET app.current_tenant_id = 'tenant_a_uuid'`).
  * **Expected Result**: Database returns ONLY `Tenant A` rows. `Tenant B` rows are completely invisible.
* **Test 1.3 (Qdrant Vector Store Connection)**: Run connection script to ping Qdrant and verify collection creation with `int8` scalar quantization.

---

## 📌 Module 2: Authentication, Tenant Registry & Security API

**Status: ✅ COMPLETED** — verified by `npm run verify:module2`.

### 2.1 Development Goals
Build tenant signup, secure user login with Google OAuth 2.0 & Email/Password, JWT token issuance, API key hashing, sliding-window Redis rate-limiting per plan tier, and role-based access control.

### 2.2 Functional Checklist
- [x] `POST /api/v1/auth/register`: Tenant registration endpoint (Creates tenant + admin user).
- [x] `POST /api/v1/auth/login`: User login endpoint returning signed JWT access token & refresh token.
- [x] **Google OAuth 2.0 Endpoint (`POST /api/v1/auth/google`)**: 1-click Google Sign-In for business owners creating/logging into tenant accounts.
- [x] `POST /api/v1/auth/api-keys`: API key generator generating public client keys (`tpk_live_...`) and hashed secrets.
- [x] Auth Middleware: Express/NestJS middleware verifying JWTs and setting `req.tenant_id` context.
- [x] **Sliding-Window Redis Rate Limiter**: Enforces monthly and per-minute request limits based on tenant plan (`starter`: 60 req/min, `pro`: 300 req/min).

### 2.3 Verification & Testing Plan
* **Test 2.1 (Tenant Signup & Password Hashing)**: Register a test business. Verify password is hashed using bcrypt/argon2 in Postgres.
* **Test 2.2 (JWT Auth Middleware)**: Make API call with missing or expired JWT. Verify API returns `401 Unauthorized`.
* **Test 2.3 (API Key Hash Verification)**: Send request with `X-Tenant-Key` header. Verify system resolves correct `tenant_id`.
* **Automated Acceptance Gate**: Run `npm run verify:module2` to execute the complete Module 1 regression suite followed by Module 2 authentication and security integration tests.

---

## 📌 Module 2.5: Tenant Control Plane & Platform Administration

**Status: ✅ COMPLETED** — verified by `npm run verify:module2.5`.

### 2.5.1 Development Goals
Provide the production control plane required before tenant-owned documents are ingested: company lifecycle, profile/settings, members, invitations, ownership, plans and entitlements, platform-superadmin controls, immediate authorization revocation, and immutable audit trails.

### 2.5.2 Functional Checklist
- [x] Tenant lifecycle states (`onboarding`, `active`, `suspended`, `closed`) with live enforcement across JWT, refresh-token, and API-key authentication.
- [x] Tenant profile/settings and plan-entitlement usage APIs.
- [x] Paginated company-member management with `owner`, `admin`, `agent`, and `viewer` roles.
- [x] Hashed, expiring, single-use invitations with resend/revoke/accept workflows.
- [x] Final-owner protection and atomic ownership transfer with session invalidation.
- [x] Platform-superadmin authentication with mandatory single-use TOTP MFA challenges, separate platform JWT issuer/audience, and refresh-token reuse detection.
- [x] Tenant search/detail, plan management, suspension/reactivation, and session/API-key blocking.
- [x] Auditing of tenant updates, invitations, members, ownership, plans, and lifecycle changes.
- [x] Forced PostgreSQL RLS for new tenant-bound tables.

### 2.5.3 Verification & Testing Plan
* **Test 2.5.1 (Tenant Isolation)**: Verify invitation and audit rows are invisible without tenant context and across foreign tenant contexts.
* **Test 2.5.2 (Member Security)**: Verify invitation token reuse fails, agents cannot manage members, deactivation invalidates active sessions, and ownership transfer invalidates both affected sessions.
* **Test 2.5.3 (Platform Security)**: Verify password login only creates an MFA challenge, invalid TOTP is rejected, and platform access tokens are isolated from tenant tokens.
* **Test 2.5.4 (Tenant Lifecycle)**: Verify plan changes invalidate stale tenant tokens and suspension blocks login, JWTs, refresh tokens, and API keys.
* **Automated Acceptance Gate**: Run `npm run verify:module2.5`; it executes the complete Module 1 and Module 2 suites before Module 2.5 tests.

### 2.5.4 API Groups
* Tenant management: `/api/v1/tenant`, `/api/v1/tenant/entitlements`, `/api/v1/tenant/members`, and `/api/v1/tenant/invitations`.
* Platform administration: `/api/v1/platform/auth/*`, `/api/v1/platform/tenants/*`, and `/api/v1/platform/audit-logs`.
* Use `npm run platform-admin:bootstrap -- --email=... --name=...` only for first/recovery root access, with `PLATFORM_ADMIN_PASSWORD` supplied from a trusted secret source. Additional platform staff are enrolled through superadmin-issued single-use invitations.

---

## 📌 Module 2.6: Account Security, Recovery & User MFA

**Status: ✅ COMPLETED** — verified by `npm run verify:module2.6`.

### 2.6.1 Development Goals
Complete the end-user account security lifecycle before business data ingestion: verified email ownership, safe password recovery, password changes, account lockout, visible/revocable sessions, tenant-user MFA, security-event history, and transactional email delivery.

### 2.6.2 Functional Checklist
- [x] Enumeration-safe verification resend and forgot-password requests.
- [x] Hashed, expiring, single-use email-verification and password-reset tokens.
- [x] Configurable mandatory email verification for protected tenant APIs.
- [x] Password reset/change with immediate access-token and refresh-session invalidation.
- [x] Five-failure account lockout with a 15-minute lock period.
- [x] Session listing and remote session revocation.
- [x] Encrypted TOTP secrets, setup/confirmation, MFA login challenge, single-use challenge enforcement, and MFA disable.
- [x] Authentication security-event history.
- [x] RLS-protected durable email outbox with optional Resend API delivery.

### 2.6.3 Verification & Testing Plan
* **Test 2.6.1 (Email Ownership)**: Verify unverified tokens cannot access protected routes, verification succeeds once, and resend does not expose account existence.
* **Test 2.6.2 (Password Recovery)**: Verify reset tokens are single-use, old passwords fail, and all previous sessions are revoked.
* **Test 2.6.3 (Account Protection)**: Verify five failed logins lock the account and a correct password remains blocked during the lock period.
* **Test 2.6.4 (User MFA)**: Verify MFA-enabled password login returns only a challenge, invalid codes fail, valid codes issue tokens, and challenges cannot be reused.
* **Test 2.6.5 (Email/RLS)**: Verify verification/reset messages enter the outbox and outbox rows are invisible without tenant context.
* **Automated Acceptance Gate**: Run `npm run verify:module2.6`; it executes every earlier module gate before the Module 2.6 suite.

---

## Module 2.7: Incremental Dashboard & API Testing UI

**Status: IN PROGRESS** — Parts 1 through 4 are complete. Authentication, account security, tenant administration, Google OAuth, transactional email, and tenant API-key workflows passed acceptance.

### 2.7.1 Development Goals
Develop the dashboard alongside backend modules so authentication, tenant administration, and platform administration can be tested through real user workflows before the full Module 8 product UI.

### 2.7.2 Part 1 Foundation Checklist
- [x] Next.js 16.2.12 App Router and React 19 foundation.
- [x] Tailwind CSS 4, Axios, TanStack Query/Table, React Hook Form, Zod, Radix-based UI utilities, charts, notifications, and QR support.
- [x] Browser-safe shared-package export and typed public environment configuration.
- [x] Vitest/Testing Library unit-test setup and Playwright/axe accessibility test setup.
- [x] TypeScript, ESLint, unit-test, and optimized production-build verification gate.

### 2.7.3 Dependency Security Note
The vulnerable UUID chain was removed by upgrading `google-auth-library` to 10.9.1. The latest stable Next.js 16.2.12 still embeds advisory-affected PostCSS 8.4.31 and Sharp 0.34.5. npm's forced audit fix incorrectly proposes downgrading Next.js to 9.3.3, so it must not be used. Until a patched stable Next.js release is available, avoid untrusted CSS processing and unnecessary image transformations, and re-run `npm audit --omit=dev` during dependency updates.

### 2.7.4 Part 2 Design System and Layout Checklist
- [x] Production-oriented light and dark design tokens with accessible focus, status, surface, border, sidebar, and typography styles.
- [x] Reusable buttons, badges, cards, inputs, labels, separators, skeletons, page headers, brand elements, and statistic cards.
- [x] Responsive tenant application shell with desktop sidebar, mobile navigation, workspace switcher, header actions, user identity, and footer.
- [x] Separate responsive authentication layout with security messaging and a sign-in layout preview.
- [x] Dashboard overview preview with readiness, security activity, navigation states, and responsive metric cards.
- [x] Component interaction coverage for buttons, theme persistence, active/disabled navigation, and mobile-menu behavior.

### 2.7.5 Part 3 Authentication and Account Security
- [x] Next.js BFF boundary with access/refresh JWTs stored only in HttpOnly, SameSite cookies.
- [x] Refresh-token rotation with single-flight protection and an HMAC-bound display profile.
- [x] Company registration, password login, MFA login challenge, logout, and protected dashboard routing.
- [x] Email verification/resend, enumeration-safe forgot password, and single-use password reset UI.
- [x] Security profile, password change, session listing/revocation, logout-all, TOTP setup/confirmation/disable, and security-event history.
- [x] Local BFF acceptance covering registration through logout with isolated test-data cleanup.
- [x] Real Google OAuth acceptance using matching API/dashboard Web Client IDs and an authorized local JavaScript origin.
- [x] Real transactional-email acceptance covering delivered email-verification and password-reset links through Resend.

### 2.7.6 Part 4 Tenant Administration
- [x] Role-aware company profile, industry, timezone, and locale settings with signed session-profile refresh after updates.
- [x] Live plan details, capability visibility, and user, API-key, document, and storage entitlement meters.
- [x] Secure tenant BFF routes and isolated live acceptance covering reads, updates, persistence, tenant rendering, and cleanup.
- [x] Member directory, search, pagination, role controls, activation, and deactivation.
- [x] Invitation creation, resend, revocation, public acceptance, token non-exposure, and reuse rejection.
- [x] Atomic ownership transfer with explicit confirmation, session invalidation, and forced re-login.
- [x] Owner/admin API-key inventory, permission-scoped creation, one-time secret display, secure-storage acknowledgement, prefix-only listing, status visibility, and revocation.
- [x] API-key acceptance covering BFF creation/listing/revocation, raw-secret non-exposure after creation, direct API authentication, revoked-key rejection, production build, and Module 2.5 regression.

### 2.7.7 Part 5 Platform Administration
- [x] Isolated platform login, mandatory TOTP MFA, role-aware platform identity establishment, and logout.
- [x] Dedicated HttpOnly platform cookies, signed display profile, refresh rotation, protected layout, and complete tenant-session separation.
- [x] Live acceptance covering challenge/token non-exposure, invalid MFA rejection, protected routing, refresh rotation, logout cleanup, and superadmin/admin/support authorization boundaries.
- [x] Tenant search, pagination, status/plan visibility, and read-only tenant detail workspace with usage, settings, and suspension context.
- [x] Isolated live acceptance covering tenant search, exact detail resolution, missing-tenant handling, protected page rendering, and test-tenant cleanup.
- [x] Reason-required plan changes, suspension/reactivation, domain-confirmed terminal closure, immediate state refresh, and tenant-scoped recent audit activity.
- [x] Immutable terminal-state database guards preventing closed-tenant reactivation, closed-tenant plan changes, and no-op authorization-version churn.
- [x] Live lifecycle acceptance covering JWT/refresh invalidation, login blocking, API-key revocation, safe reactivation, terminal closure, direct bypass rejection, audit reasons, and isolated cleanup.
- [x] Superadmin-only platform staff UMS with single-use invitations, password setup, mandatory MFA enrollment, role/status controls, protected MFA recovery, immediate session invalidation, self-action safeguards, final-superadmin protection, and no hard deletion.
- [x] Administrative audit-log workspace with tenant lookup, server-side actor/action/text filtering, pagination, resolved actor/tenant context, reasons, request metadata, and before/after state inspection.

### 2.7.8 Next Slice
Module 2.7 is complete. Module 2.8 production security hardening was implemented before starting Module 3.

### 2.8 Production Security Hardening

Implementation now includes encrypted platform MFA/invitation/recovery secrets, database-enforced append-only security records, platform password recovery/change, device-aware sessions with immediate revocation, lockout and security events, durable email retries, and browser BFF origin/CSRF/security-header protection. The platform console exposes recovery pages and a security workspace for every platform role.

Static verification passes: shared and API builds, API/dashboard typechecks, ESLint, 35 Vitest tests, environment validation, and the optimized Next.js build.

Database acceptance passed locally. The completed procedure is:

1. Add a stable random `MFA_ENCRYPTION_KEY` with at least 32 characters to the root `.env`. Store the production value in the deployment secret manager. Do not rotate it without re-encrypting existing secrets.
2. Start PostgreSQL and Redis with `npm.cmd run docker:up`.
3. Apply migration `0009_production_security_hardening.sql` with `npm.cmd run db:migrate`.
4. Run `npm.cmd run module2.8:verify`.
5. Run the cumulative regressions before release: `npm.cmd run module2.6:verify`, `npm.cmd run module2.7:part5:ums`, and the platform BFF acceptance commands.

The Module 2.8 live verifier passes and covers expired lockout reset, five-attempt lockout, password reset and token reuse rejection, password change, two-device inventory, individual session invalidation, logout-all, encrypted database values, append-only event rejection, and email retry scheduling.

### 2.8.1 Next Slice
Module 2.8 is complete. Proceed with Module 3 knowledge ingestion while continuing to use the dashboard for incremental API acceptance.

---

## 📌 Module 3: Knowledge Ingestion & Domain-Aware Smart Chunking

**Status: COMPLETED** - versioned ingestion, review, publication, provider-neutral embeddings, and tenant-isolated Qdrant indexing are implemented and cumulatively verified.

### 3.1 Development Goals
Build a versioned, reviewable knowledge workflow first, then parse raw PDFs, DOCX, CSV product catalogs/menus, and FAQs into domain-specific vector embeddings in Qdrant tagged with `tenant_id`.

### 3.2 Functional Checklist
- [x] **Knowledge lifecycle foundation**: Tenant-isolated knowledge items, immutable revisions, draft/published/archived states, audit records, and queued index/delete jobs exposed through owner/admin APIs and the dashboard workspace.
- [x] **Ingestion service foundation**: Internal-only FastAPI service with strict environment validation, API-key authentication, request IDs, JSON request logs, liveness/readiness endpoints, and containerized tests.
- [x] **Domain chunk preview contracts**: FAQ pairs remain intact, products remain one structured chunk per item, and article/policy chunks preserve section headings with deterministic IDs and content hashes.
- [x] **Secure upload and job registration**: Register tenant-scoped documents, enforce plan limits/checksums, store objects privately through presigned S3-compatible uploads, verify object metadata/signatures before processing, and enqueue idempotent ingestion work in `document_ingestion_jobs`. A repeated checksum resumes an interrupted `uploading` record with a fresh presigned URL. An incomplete record can change to another compatible import type only when checksum, size, and extension match; completed/processing records cannot be reclassified. Object keys are never returned, the dashboard refreshes the matching import queue after completion, and safe backend validation errors replace generic Axios status messages. `OBJECT_STORAGE_PUBLIC_ORIGIN` adds the exact browser-reachable storage origin to the dashboard `connect-src` CSP; local development uses IPv4 loopback because Docker publishes MinIO on `127.0.0.1`.
- [x] **CSV Auto-Header Normalizer**: The RAG worker claims CSV jobs with `SKIP LOCKED`, recovers stale leases, retries transient failures, downloads private MinIO/S3 objects with file/row/cell limits, detects BOM/encoding/delimiter/quoting/newlines, scores flexible mappings using aliases and value patterns, validates rows, neutralizes formula values in previews, and persists an explicit `awaiting_review` import.
- [x] **CSV review and catalog confirmation**: Owner/admin mapping changes and row corrections revalidate in place; authenticated tenant users can read safe previews; mapping changes, corrections, confirmation and cancellation are audited. Confirmation is idempotent, creates one product draft per stable SKU/fallback identity, preserves published versions, and creates revisions for catalog updates.
- [x] **FAQ ingestion and review**: FAQ-tagged secure uploads are claimed by a leased worker and parsed from CSV question/answer columns, explicit `Q:`/`A:` text, Markdown-style question headings, and separated heading/body blocks. The parser retains orphan content as rejected review evidence, applies bounded encoding/row/block/column/content handling, produces formula-safe previews, and flags exact/normalized/near duplicates and conflicting answers with deterministic reasons and confidence. Owner/admin users can map CSV fields, edit question/answer/category/tags, include or exclude flagged/rejected pairs, cancel, and either confirm drafts or confirm and publish in one action; confirmed imports expose an idempotent publish-all shortcut. The knowledge library also supports page-scoped selection and publication of up to 100 drafts while retaining single-item publication. Authenticated read-only roles can inspect but not mutate. Confirmation uses tenant-scoped stable FAQ identity, is idempotent, skips unchanged revisions, and preserves the prior published revision while a changed draft awaits publication.
- [x] **Knowledge Center panel ergonomics**: Vector Index, Retrieval Inspector, Document Extraction, FAQ Imports, and Catalog Imports share an accessible chevron collapse control with `aria-expanded`/`aria-controls`, browser-persisted preferences, and visible collapsed summaries. Collapsing a panel only hides its body; background query polling and processing continue. The primary Knowledge Library remains visible.
- [x] **Hierarchical Document Parser**: Bounded PDF, DOCX, TXT, and Markdown extraction preserves headings, ancestry, page/block locations, content types, parser metadata, stable chunk IDs, token estimates, and explicit warnings. Owners/admins can correct metadata/content, include/exclude chunks, cancel, retry, and confirm through tenant-scoped APIs and secure BFF routes; authenticated read-only roles can inspect previews only. Confirmation reuses a stable tenant/filename identity, creates immutable draft revisions, is idempotent, and never changes a published revision in place.
- [x] **Embedding Pipeline**: A testable `EmbeddingProvider` boundary implements document/query methods and metadata. The selected production configuration is Voyage `voyage-4-lite`, 1024 dimensions, cosine distance, and `document`/`query` modes. Official Voyage documentation verified a 32,000-token per-input context, flexible 256/512/1024/2048 dimensions, at most 1,000 texts, and up to 1M aggregate tokens per `voyage-4-lite` request; project defaults are deliberately lower at 64 texts and 100,000 estimated tokens. Deterministic embeddings support unit/CI and keyless live acceptance.
- [x] **Versioned Qdrant Indexing**: PostgreSQL remains authoritative. Physical collections use `tenant_knowledge_g{generation}_{checksum-prefix}` with building/active/draining/failed/retired metadata. Every application-level count, scroll, upload validation, and delete requires tenant context; payload indexes cover tenant, knowledge item, revision, chunk, and generation. Point IDs derive deterministically from tenant/revision/chunk identity.
- [x] **Reliable Publication Lifecycle**: Publication schedules generation-aware work idempotently. Jobs have bounded attempts, leases, heartbeats, stale recovery, backoff, cancellation/eligibility checks, safe errors, checksums, and expected/actual counts. Replacement vectors are uploaded and counted before PostgreSQL activation and obsolete-vector deletion. Archive deletion is tenant-filtered. Configuration changes build and reconcile a new generation, switch only when complete, and leave the former active generation draining for explicit rollback/cleanup. Migration `0024_embedding_stale_generation_job_cleanup.sql` marks superseded queued/processing/failed jobs as cancelled, records a safe reason, and clears worker leases so an old generation cannot leave permanent pending work.
- [x] **Operational API and Dashboard**: Authenticated tenant users can view provider/model/generation and indexing progress without collection credentials or secrets. Owner/admin routes can retry failed jobs and request permitted re-indexing through secure BFF routes. The dashboard covers loading, empty, active/building, pending, failed, terminal-error, and retry states. Counts and displayed jobs use only the selected `tenant_knowledge` building/active generation; draining-generation history is not presented as current work.

### 3.3 Verification & Testing Plan
* **Test 3.1 (CSV Parsing Accuracy)**: `docker run --rm ai-saas-rag-test` covers standard CSV, BOM/alternate delimiters, quoted commas/multiline fields, duplicate/ambiguous headers, missing mappings, invalid values, duplicate SKUs, mixed currencies, formula injection, malformed encoding, and row/cell limits.
* **Test 3.2 (CSV Worker and Review Lifecycle)**: `npm.cmd run module3:csv-live` verifies MinIO bucket setup, presigned PUT, interrupted-upload re-initiation with the same document identity and a fresh private URL, post-completion duplicate no-op behavior, object checksum/signature rejection, queued registration, stale lease recovery, single-worker claiming, transient retry scheduling, terminal failure at attempt five, safe preview/mapping review, tenant isolation, viewer authorization, confirmation idempotency, and catalog revisions preserving the published version. Parser tests cover supported delimiters/encodings, quoted multiline cells, brand and sale-price mapping, missing required mappings retained for review, row/column/cell limits, validation errors, and formula-safe previews. The dashboard provides status filtering and 50-row preview pagination.
* **Test 3.3 (FAQ Worker and Review Lifecycle)**: `npm.cmd run module3:faq-live` exercises secure FAQ-tagged upload, FastAPI processing, safe preview, a correction, viewer mutation rejection, cross-tenant read rejection, conflict resolution, transient retry scheduling, terminal failure at attempt five, idempotent confirmation, stable identity reuse, selected bulk publication, cross-tenant ID concealment, import-level publication, repeat idempotency, exactly-once index-job creation, and preservation of an existing published revision. Docker pytest covers supported FAQ forms, mixed newlines and encodings, orphan content, empty input, exact/normalized/near duplicates, conflicts, formula-safe previews, and pair/content limits. Dashboard Vitest covers safe rendering, decisions, role restrictions, server-side conflict filtering, page selection, confirmation, and both FAQ publication paths.
* **Test 3.4 (Hierarchical Document Extraction and Review)**: `npm.cmd run module3:docs-live` exercises private Markdown upload through MinIO, leased/stale job claiming, bounded retries and explicit reset, hierarchy/source metadata, cross-tenant isolation, viewer mutation rejection, correction, metadata review, idempotent confirmation, stable source reuse, and preservation of an existing published revision. Docker pytest covers PDF page text/encryption/image-only handling, DOCX headings/lists/tables and malicious archives, TXT encodings, Markdown unsafe blocks, stable IDs, and limits. Dashboard Vitest covers hierarchy, section filtering, decisions, and read-only roles.
* **Test 3.5 (Embedding and Tenant Payload Filtering)**: `npm.cmd run module3:embedding-live` starts PostgreSQL, Redis, Qdrant, MinIO, and the RAG service. It selects deterministic embeddings when `VOYAGE_API_KEY` is absent, publishes representative product/FAQ/policy knowledge for two tenants, verifies 1024-dimensional counts and filtered search, identical SKU isolation, replacement cleanup, archive deletion, generation-switch cancellation, cleared stale leases, zero current pending jobs, and idempotent worker draining. With a configured Voyage key and `EMBEDDING_PROVIDER=voyage`, the same command uses Voyage. It never prints the key, vectors, object keys, or knowledge content.
  * Ingest Document X for `Tenant A` and Document Y for `Tenant B`.
  * Perform vector search with filter `tenant_id == Tenant A`.
  * **Expected Result**: 100% of returned vectors belong to `Tenant A`. 0 vectors from `Tenant B`.

* **Module 3.2-3.4 acceptance**: On 2026-08-02, `npm.cmd run db:migrate`, `npm.cmd run db:verify-rls`, `npm.cmd run db:verify-auth-rls`, shared build, API typecheck, `npm.cmd run dashboard:verify` (21 files / 44 tests plus production build), `npm.cmd run verify:module3.1` (32 pytest tests), `npm.cmd run verify:module3.3`, `npm.cmd run module3:faq-live`, and cumulative `npm.cmd run verify:module3.4` passed with Docker Desktop, PostgreSQL, MinIO, Redis, and the RAG service available. Migration `0015_faq_review_hardening.sql` corrects the pre-existing `0013` FAQ relationships without modifying that applied migration. No provider key was added; live scripts do not print credentials, private keys, object keys, or presigned URLs.
  * On 2026-08-05, 66 dashboard tests, lint, production build, and live MinIO FAQ acceptance passed the interrupted Document-to-FAQ reclassification, fresh presigned upload, completed-record reclassification rejection, review, tenant isolation, confirmation idempotency, selected bulk publication, cross-tenant concealment, viewer denial, repeat publication, exactly-once index-job creation, and published-revision preservation workflow.
* **Module 3.5 acceptance**: On 2026-08-02, cumulative `npm.cmd run verify:module3.5` passed: 19 immutable migrations, forced tenant RLS and auth-RLS verification, shared build, API typecheck, dashboard typecheck/lint/47 tests/production build, 39 containerized RAG tests, CSV and FAQ live regressions, and live MinIO document upload/review/retry/cancellation/idempotency/revision preservation. Migrations `0016_hierarchical_document_ingestion.sql` and `0017_document_source_identity.sql` add document review persistence and stable update identity. No AI provider, embedding call, or provider key is present.
* **Module 3.6 acceptance**: On 2026-08-03, cumulative `npm.cmd run verify:module3.6` passed: 22 immutable migrations, environment validation, forced tenant RLS and auth-RLS verification, Qdrant tenant-filter verification, shared build, API typecheck, dashboard typecheck/lint/49 tests/production build, 47 containerized RAG tests, CSV/FAQ/document regressions, and deterministic-provider embedding live acceptance. Migrations `0018_embedding_qdrant_indexing.sql`, `0019_embedding_generation_reconciliation.sql`, and `0020_embedding_job_reconciliation_idempotency.sql` add generation/job/index state and RLS-safe platform reconciliation without modifying applied migrations. On 2026-08-05, immutable migration `0024_embedding_stale_generation_job_cleanup.sql`, forced/auth RLS, Qdrant checks, shared/API builds, dashboard typecheck/lint/62 tests/production build, and real configured Voyage embedding acceptance passed. The database cleanup converted nine stranded deterministic jobs to cancelled while preserving eight completed Voyage jobs, and live acceptance verified future generation-switch cleanup plus a zero current pending count. Module 3 remains complete.

---

## 📌 Module 4: High-Accuracy RAG, Sales Prompt Engine & API Cost Metering

### 4.1 Development Goals
Module 4 is complete. Module 4.4 consumes Module 4.3's validated request, routes deterministically to a provider-neutral generation tier, calls OpenRouter with strict structured output when configured, and finalizes only verified answer text and approved citations. Module 4.5 durably meters logical assistant requests and attempt-level provider usage without storing customer content.

Retrieval uses two bounded branches against the active `embedding_index_generations` record. The semantic branch calls `EmbeddingProvider.embed_query`, searches only the active physical Qdrant collection, and always filters `tenant_id` plus generation and requested metadata. The lexical branch queries the rebuildable `knowledge_lexical_chunks` table with PostgreSQL full-text search and exact SKU/product-code/product-name matches. Existing index/delete jobs atomically replace or remove lexical rows alongside indexed-revision activation; migration `0021_tenant_retrieval_lexical_index.sql` backfills currently eligible indexed revisions and provides forced RLS, tenant-scoped foreign keys, GIN/exact/filter/lifecycle indexes, and verified application grants.

Imported product and FAQ revisions may carry structured provenance objects. Retrieval preserves those objects in `source_location` and emits only a bounded display string or `null` in `source`; lexical fusion must not overwrite structured provenance with a null relational display source. This normalization occurs before the strict FastAPI response contract is applied.

Candidates are merged with reciprocal rank fusion (`k=60`), an exact-code boost of `1.0`, stable `(revision_id, chunk_id)` deduplication, and a default maximum of two chunks per knowledge item. PostgreSQL revalidates published item, published revision, active generation, and non-deactivated indexed-revision state before semantic evidence is returned. Request bounds are query length 2,000, result limit 1-20, at most 100 candidates, a 12-second orchestration timeout, bounded provider retries, and validated kind/category/source/language/availability filters.

Routes are internal `POST /v1/retrieval/search`, authenticated tenant `POST /api/v1/tenant/retrieval/search`, and secure BFF `POST /api/bff/tenant/retrieval/search`. The knowledge dashboard retrieval inspector supports query/type/category/availability filters and loading/error/empty/ranked-result states with revision/source, semantic, lexical, and combined traceability. Backend JWTs remain in HttpOnly cookies.

### 4.2 Functional Checklist
- [x] Query embedding, tenant-filtered active-generation Qdrant search, PostgreSQL lexical/exact search, deterministic fusion, lifecycle validation, API/BFF, and dashboard evidence inspector.
- [x] Provider-neutral reranker boundary (`RerankProvider`, `RerankResult`, metadata, strict response validation), Voyage `rerank-2.5-lite` provider, deterministic test provider, bounded candidate/query/document input, configurable timeout/retries/concurrency, and safe fallback to Module 4.1 fused order.
- [x] Exact SKU/product-code protection, stable chunk deduplication, two-chunk per-item cap, original score/rank preservation, final context rank and selection reason, sanitized request telemetry, and `hybrid`/`reranked` API strategy.
- [x] Dashboard inspector hybrid/reranked control with Top-3 evidence, original hybrid rank, rerank rank/score, provider/model, latency, exact-match indicator, selection reason, loading/error/empty/completed/fallback states.
- [x] Grounded contract builder with strict shared schemas, versioned sales/support prompt policies, traceable evidence references/citations, safe product cards, explicit support/conflict/handoff states, stable fallbacks, output/citation validation, authenticated API/BFF preparation, and dashboard preview. `POST /api/v1/tenant/assistant/prepare` derives tenant/brand identity from authentication and returns only safe contract metadata plus the preview; internal prompt policy and evidence blocks are not returned.
- [x] Provider-neutral `GenerationProvider` boundary with OpenRouter and deterministic implementations, deterministic primary/complex routing, configured fallback-model use, strict structured response and usage validation, retryable timeout/network/429/5xx handling, non-retryable auth/request/schema handling, and safe deterministic failure responses. OpenRouter requests use `response_format.type=json_schema`, `strict=true`, `provider.require_parameters=true`, low variance, and at most 1,200 output tokens. Evidence is serialized as explicitly untrusted data; hidden reasoning is neither requested nor returned.
- [x] Deterministic finalization discards model cards, restores Module 4.3 cards and canonical citations, preserves prepared state/fallback/handoff fields, and rejects unknown references, unsupported numbers/availability/product codes, invented URLs, HTML/script injection, internal prompt/reasoning disclosure, and fallback-only violations. `POST /api/v1/tenant/assistant/respond` and `/api/bff/tenant/assistant/respond` preserve authentication, tenant rate limiting, request IDs, and HttpOnly BFF credentials. The inspector renders answer status, route/model, approved citations/cards, token counts, attempts, fallback status, and generation/end-to-end latency.
- [x] Durable usage metering: `usage_request_ledger` reserves quota/budget before retrieval/provider work and `usage_logs` stores append-only attempt metadata. Required UUID `operation_id` provides stable idempotency; `X-Request-ID` remains correlation-only. Forced RLS, tenant-scoped foreign keys, provider-request uniqueness, indexes, triggers, and least-privilege grants are verified by the database gate.
- [x] Cost semantics: validated OpenRouter prompt/completion/total tokens, request ID, and reported cost are captured when present. Missing cost for known models is estimated exactly with `NUMERIC(20,12)` from `openrouter-2026-08-04-v1` snapshots (OpenRouter source, USD, effective 2026-08-04, per-million input/output rates copied onto each row). Unknown cost/model is `unavailable`, deterministic/skipped work is `not_applicable`, and neither is misreported as unknown zero cost. Provider cost remains separate from future customer price, revenue, invoice, and markup.
- [x] Quota/budget semantics: every accepted logical assistant request consumes one monthly message, including skipped, deterministic, invalid-output, fallback, and provider-error outcomes. Same-operation retries consume none. The effective limit is the lower of tenant `monthly_message_quota` and plan `monthly_messages`. Optional tenant setting `ai_budget_usd` uses a conservative concurrent reservation for every configured OpenRouter model; unknown pricing blocks budget-controlled provider work rather than bypassing the budget.
- [x] Reporting/UI: tenant `GET /api/v1/tenant/usage/summary` and owner/admin `PATCH /api/v1/tenant/usage/budget`, platform `GET /api/v1/platform/usage/summary` (superadmin/admin only), and matching HttpOnly-cookie BFF routes provide daily/provider/model/status/token/cost/request/failure/fallback/latency data. Tenant and platform dashboards provide loading, empty, error, range, quota-exceeded, progress, chart, and breakdown states. Support cannot read platform financial data.

### 4.3 Verification & Testing Plan
* **Module 4.1 retrieval acceptance**: `npm.cmd run module4:retrieval-live` uses deterministic embeddings unless a real Voyage key and `EMBEDDING_PROVIDER=voyage` are configured. It covers product questions, exact SKU/product code, FAQ, policy, missing information, corrected revisions, archived revisions, and a cross-tenant identical-SKU negative case. It reports Recall@5/10, MRR, exact hit rate, empty correctness, leakage, stale rate, and p95 without printing queries, content, vectors, collection names, or secrets.
  * **2026-08-05 document-metadata regression**: Retrieval normalizes legacy JSON-string hierarchy/source-location values from either branch into native list/object response fields, and future vector indexing decodes the same database values before storage. All 73 RAG tests passed, and a live tenant-scoped `product warranties` request returned HTTP 200 with its two-level document hierarchy.
* **Cumulative gate**: `npm.cmd run verify:module4.1` runs environment/migration/RLS/Qdrant checks, shared/API/dashboard verification, 54 RAG tests, Module 3 CSV/FAQ/document/embedding regressions, and the retrieval evaluation. On 2026-08-03 it passed with Recall@5=1.0, Recall@10=1.0, MRR=1.0, exact hit rate=1.0, empty correctness=1.0, zero cross-tenant leakage, zero stale results, and 182 ms p95. This was deterministic acceptance; real Voyage acceptance did not run because no key was available.
* **Module 4.2 acceptance**: `npm.cmd run module4:rerank-live` runs deterministic completed, configured Voyage completed when `VOYAGE_API_KEY` exists, and Voyage-credential-missing fallback passes. The 2026-08-03 run preserved Recall@3/MRR@3/nDCG@3/rank-1 at 1.0, exact retention at 1.0, zero leakage/stale results, and completed Voyage p95 667 ms reranker / 782 ms end-to-end. The cumulative `npm.cmd run verify:module4.2` gate passed with 67 RAG tests and 53 dashboard tests. Real Voyage quality/latency was exercised in this environment; quota and billing remain deployment concerns.
* **Module 4.3 acceptance**: `npm.cmd run module4:grounded-live` builds the API and deterministically verifies supported/incomplete/conflicting/no-evidence/handoff states, product-card URL and missing-field handling, citation allowlisting, tenant/lifecycle rejection, and tenant-brand escaping without calling a model. On 2026-08-04, environment/migration/RLS/Qdrant checks, shared build, API typecheck, dashboard typecheck/lint/54 tests/production build, the full `npm.cmd run verify:module4.2` cumulative regression gate, `npm.cmd run verify:module4.3`, this deterministic acceptance, and `git diff --check` passed. No migration or environment variable was added.
* **Module 4.4 acceptance**: `npm.cmd run module4:generation-live` always runs deterministic provider/routing/validation/retry/fallback acceptance and additionally runs a real OpenRouter request only when a backend key and the verified default model IDs are configured. On 2026-08-04 both deterministic and real OpenRouter structured generation passed. `npm.cmd run verify:module4.4` passed shared build, API typecheck, dashboard typecheck/lint/57 tests/production build, and both generation modes. The requested cumulative `verify:module3.6`, `verify:module4.1`, `verify:module4.2`, and `verify:module4.3` regressions also passed; no migration or usage/cost row was added. Current official OpenRouter documentation confirms non-streaming token usage fields (`prompt_tokens`, `completion_tokens`, `total_tokens`), JSON Schema response format, optional attribution headers, and retry guidance for 429/503. Current default catalog limits are 1,048,576 context / 65,535 output for primary, 1,048,576 / 65,536 for complex, and 131,072 / 131,072 for fallback, while local output remains capped at 1,200.
  * **2026-08-05 product regression**: Retrieval now hydrates canonical product price/link/image/stock fields from the active PostgreSQL revision for both semantic and lexical candidates. Grounding replaces stale labeled product lines with those structured values and sends exact fallback/handoff requirements to OpenRouter. Acceptance covers approved URL punctuation, equivalent supported availability wording, opposite-state rejection, and safe rejection diagnostics. A live `NS-STAND-410` product-details replay returned description, `29.99 USD`, stock, SKU, category, the approved product URL, and a completed cited OpenRouter answer in one attempt; 70 RAG tests and focused grounded/generation checks passed.
* **Module 4.5 acceptance**: `npm.cmd run module4:usage-live` uses deterministic database/provider fixtures and no key. It verifies tenant isolation, append-only ACL/trigger behavior, logical-operation and provider-request idempotency, attempt-level retry/fallback attribution, concurrent quota boundaries, monthly rollover, safe budget rejection, exact decimal estimates/rounding, all four cost states, unknown-model behavior, and platform support denial. On 2026-08-04, `npm.cmd run verify:module4.5` passed environment validation, 25 migrations, tenant/auth RLS and ACL checks, Module 4.4 regressions including the configured real OpenRouter call, 60 dashboard tests/lint/production build, focused live usage acceptance, and `git diff --check`. No new secret or provider key was introduced.
* **Provider contract tests**: Strictly reject malformed JSON, missing/duplicate/out-of-range/non-integer indices, wrong counts, NaN/infinite scores, oversized inputs, auth errors, timeouts, network failures, rate limits, and server errors. Deterministic acceptance is separate from real-provider acceptance.
* **Test 4.1 (Product Inquiry Test)**: Send query *"Do you have wireless earbuds under $100?"*.
  * **Expected Result**: AI returns exact matching product from ingested CSV, formats price and buy link, citing source.
* **Test 4.2 (Zero Hallucination Test)**: Send query about a product NOT in the ingested data (e.g., *"Do you sell flying cars?"*).
  * **Expected Result**: AI replies with fallback message: *"I don't have details on that item. Let me connect you with our team."* (No made-up answers).
* **Test 4.3 (Cost Telemetry Verification)**: Check `usage_logs` table after sending 5 chat queries. Verify 5 rows exist with accurate token counts and non-zero USD cost estimates.

---

## Module 4.6: Conversation Core & Tenant Chat Playground

**Status: COMPLETE (2026-08-07).** The implementation uses immutable migration `0025_conversation_core.sql`, encrypted PostgreSQL payloads, rebuildable Redis hot state, authenticated Express/BFF routes, and the tenant dashboard playground. `npm.cmd run verify:module4.6` passed end to end.

### 4.6.1 Development Goals

Create the channel-neutral conversation boundary required by the web widget, WhatsApp, and live-agent workspace, while giving authenticated companies a realistic dashboard playground for testing published RAG knowledge. The language-model provider remains stateless: the application owns memory selection and sends only bounded context on each request.

Memory is split into explicit layers:

- **PostgreSQL durable memory**: authoritative customers, identities, conversations, ordered messages, summaries, citations, state events, retention, and usage linkage.
- **Redis hot memory**: recent-turn cache, per-conversation generation coordination, TTL session state, and idempotency assistance. Redis is never the only copy and must be rebuildable.
- **Qdrant knowledge memory**: published company knowledge only. Raw transcripts must not enter the existing knowledge collection.
- **Optional semantic customer memory**: deferred. Mem0, Zep, a separate Qdrant memory collection, or provider-managed threads require later opt-in consent, correction, export, deletion, retention, and tenant-isolation design.

Local development continues with the existing Docker PostgreSQL and Redis. Production should use managed PostgreSQL and managed Redis in the same private network/region as the API, with TLS, encryption at rest, backups/PITR, restricted network access, and monitored capacity. Conversation content should use per-tenant envelope encryption backed by a production KMS/key manager; a separate `CONVERSATION_ENCRYPTION_KEY` is acceptable only for local development and must not reuse MFA/JWT keys.

### 4.6.2 Functional Checklist

- [x] Add immutable forced-RLS tables for conversation customers/identities, conversations, ordered messages, message citations, rolling summaries, and append-only lifecycle/state events. Composite tenant foreign keys, least-privilege grants, retention indexes, and Module 4.5 usage linkage are included.
- [x] Support `playground`, `web`, and `whatsapp` channels in contracts while exposing authenticated `playground` identity/session flows only.
- [x] Support `open`, `resolved`, and `archived` lifecycle plus `bot_active` and `human_takeover` handling state.
- [x] Persist customer messages before retrieval/provider work, enforce monotonic sequences and one active generation, and make tenant + `operation_id` retries idempotent.
- [x] Assemble bounded model context from a versioned rolling summary, recent turns within a strict token ceiling, and the current message; rebuild it from PostgreSQL after Redis loss.
- [x] Treat history and customer preferences as non-authoritative context and retrieve current published business facts on every answer.
- [x] Persist only encrypted customer/finalized assistant content, approved cards/citations/fallbacks, safe generation metadata, and usage linkage; prompts, raw evidence, vectors, secrets, and provider bodies are excluded.
- [x] Enforce configurable retention, archive/delete distinction, bounded idempotent hard purge, associated Redis cleanup, and content-free audit metadata.
- [x] Provide authenticated Express APIs, secure same-origin BFF routes, and a responsive dashboard playground with complete conversation workflows and safe diagnostics.
- [x] Emit safe progress states and reveal assistant content only after grounded validation.

### 4.6.3 Memory and Retention Rules

- PostgreSQL is authoritative and Redis failure must degrade to slower database reads rather than lost memory.
- Default and plan-specific retention periods must be explicit configuration, stored as `retention_expires_at`, and applied to messages, summaries, customer identities, citations, and events. Archive is not deletion; a deletion request schedules a hard purge.
- Playground identity comes from the authenticated tenant user. Future web customers receive opaque rotated HttpOnly session tokens without fingerprinting. Future WhatsApp identities use tenant-scoped encrypted identifiers plus a keyed lookup hash.
- Context size is bounded independently from provider context limits to control latency and cost. Old turns are replaced by a versioned structured summary; summaries never become authoritative company evidence.
- Cross-conversation personalization is out of scope. If added later, memories must be inspectable, correctable, consented, expirable, and deletable; raw transcripts must not be embedded by default.

### 4.6.4 Verification & Testing Plan

- [x] Migration/RLS/grant verification covers no-context denial, tenant reads/writes, cross-tenant IDs/foreign keys, append-only events, retention indexes, application-role ACLs, and applied migration checksums.
- [x] Service acceptance covers ordered messages, concurrent submissions, one active generation, duplicate `operation_id`, failure persistence, Redis cache reconstruction, and PostgreSQL recovery.
- [x] Memory acceptance verifies bounded recent turns, token ceilings, incremental summary rollover, encrypted persistence, and no authoritative use of conversation memory.
- [x] Grounding/usage acceptance verifies canonical citations/cards/fallbacks, quota/cost attribution, and conversation/message-to-ledger traceability.
- [x] Retention acceptance verifies archive versus deletion, expiration, dependent hard purge, Redis key cleanup, and idempotent cleanup.
- [x] Dashboard tests cover accessible loading/error/empty/history states, lifecycle actions, channel/locale controls, cards/citations/fallbacks, cost metadata, responsive behavior, XSS-safe rendering, and read-only authorization.
- [x] Live acceptance proves cross-tenant concealment, deterministic and configured OpenRouter turns, memory continuity, fallback persistence, summary rollover, and final purge.

Verification record: `npm.cmd run verify:module4.6` passed on 2026-08-07. It covered environment validation; 27 migration-file checksum, forced-RLS, ACL, auth-RLS, and Qdrant checks; shared/API builds; dashboard typecheck, lint, 69 tests, and production build; 73 RAG tests; CSV, FAQ, document, embedding, retrieval, reranking, grounding, generation, and usage regressions; deterministic and real Voyage reranking; deterministic and real OpenRouter generation/conversation turns; conversation encryption, ordering, idempotency, concurrency exclusion, tenant concealment, usage linkage, bounded summary/cache rebuild, fallback persistence, hard purge; and `git diff --check`.

Required local configuration: backend-only `CONVERSATION_ENCRYPTION_KEY` plus the documented retention/context/cache/generation/purge settings in `.env.example`. Production must use KMS-backed per-tenant envelope encryption with rotation and re-encryption procedures; a single static local key is not a production design.

### 4.6.5 Explicit Deferrals

- Human-agent inbox, reply delivery, realtime coordination, supervisor controls, and operational analytics: Module 5.6+.
- Public embeddable widget and anonymous customer session issuance: Module 6.
- Meta Embedded Signup, webhook identity, templates, and delivery: Module 7.
- Mem0/Zep/provider-managed memory and semantic cross-conversation personalization: post-channel privacy review.

---

## Module 4.7: AI Conversation & Sales Orchestration Core

**Status: COMPLETE (2026-08-08).** Module 4.7 adds one controlled provider-neutral orchestrator on top of Module 4.6. PostgreSQL remains authoritative for profiles, sales state, decisions, conversion events, and conversation content; Redis remains rebuildable coordination/cache; Qdrant remains published knowledge only.

### 4.7.1 Functional checklist

- [x] Versioned strict `AssistantTurnResult` contracts support social, grounded, clarification, action, handoff, and boundary turns. Grounded turns retain strict `GroundedResponse` validation and canonical citations/cards.
- [x] Immutable migrations `0026_ai_sales_orchestration.sql` and `0027_orchestration_history_maintenance.sql` add tenant assistant profiles, encrypted non-authoritative agent context, append-only decisions, append-only conversion events, forced RLS, composite tenant keys, retention indexes, least-privilege ACLs, and maintenance-safe purge behavior.
- [x] Deterministic intent fast paths cover obvious greeting/thanks/goodbye/social/human/comparison/support/complaint/product/discovery signals. Ambiguous input uses a provider-neutral structured classifier when configured and a safe low-confidence default otherwise.
- [x] Typed tools cover `knowledge.search`, `products.compare`, `handoff.check_availability`, and `handoff.request` with Zod input/output validation, role authorization, bounded timeouts, idempotent metadata, sanitized errors, and usage attribution.
- [x] Sales stages, one-question discovery, preference capture, fresh retrieval, recommendations/comparisons, objection-safe support, CTA wording, complaint empathy, and honest unassigned handoff requests are orchestrated without an agent framework.
- [x] No evidence becomes one clarification turn and does not set `human_takeover`; explicit human requests record a handoff request with `assigned=false`. Modules 5.1-5.5 now provide presence, queues, routing, assignment, and controlled takeover on top of that boundary.
- [x] Owner/admin assistant-profile APIs, audit logging, secure BFF route, dashboard controls, and read-only role behavior are implemented. Arbitrary tenant system prompts are not accepted.
- [x] Temporary Voyage query-embedding network/provider outages can use the already tenant/lifecycle-validated PostgreSQL lexical branch. Authentication, malformed responses, and configuration failures remain hard errors.
- [x] Playground diagnostics are safe and collapsible: intent, confidence, sales stage, next action, provider/cost, CTA, handoff-requested state, and accessible loading/error/empty states are shown without prompts, evidence bodies, vectors, credentials, or hidden reasoning.

### 4.7.2 Verification plan and evidence

- [x] `npm.cmd run module4:agent-live` passed configured OpenRouter conversation acceptance plus deterministic social, clarification, handoff, idempotency, concurrency, encryption, tenant concealment, usage linkage, summary/cache rebuild, decision, conversion-event, and purge scenarios.
- [x] Manual-style deterministic flow acceptance covers greeting -> discovery -> two-product grounded recommendation -> comparison -> CTA, grounded support, empathetic complaint, forced low-confidence ambiguity, no evidence, explicit unassigned handoff, and retrieval-timeout preservation.
- [x] `npm.cmd run verify:module3.1` passed 74 containerized RAG tests, including lexical-only fallback policy coverage.
- [x] `npm.cmd run db:migrate`, `npm.cmd run db:verify-rls`, and `npm.cmd run db:verify-auth-rls` passed with 29 immutable migrations and forced-RLS/ACL checks.
- [x] Shared/API typechecks, dashboard lint, dashboard tests, optimized production build, and `git diff --check` passed. The dashboard suite contains 71 tests after the Module 4.7 profile coverage.
- [x] Final cumulative `npm.cmd run verify:module4.7` passed on 2026-08-08 in 8m24s, including the complete existing Module 3 and Module 4.1-4.6 regression chain with configured Voyage and OpenRouter.

Required configuration remains the existing backend-only `CONVERSATION_ENCRYPTION_KEY`; no new secret or provider key was introduced. `OPENROUTER_API_KEY` is optional and only affects ambiguous classification/provider generation. Production still requires KMS-backed per-tenant envelope encryption.

### Conversational Understanding and Generation Hardening

The existing Module 4.7 orchestrator now uses provider-backed semantic classification for broken English, typos, Sinhala/Singlish, Tamil/Tanglish, introductions, product references, follow-ups, request scope, and canonical retrieval queries. Each message mirrors its detected script/style, including concise Romanized signals, while high-confidence styles are persisted for later ambiguous turns. PostgreSQL-encrypted bounded state stores only customer context needed to resolve references. Code keeps deterministic social fast paths, policy precedence, tenant authorization, fresh published retrieval, strict citations/cards, and safety validation; it does not hard-code a phrase list as the conversational brain. The grounding boundary also normalizes legacy metadata shapes and suppresses unrelated cards when an explicit product mention cannot be matched to published evidence.

After an OpenRouter response fails semantic grounded-output validation, the generation service makes at most one repair request with the same evidence and strict JSON schema. Repair attempts are included in usage and attempt telemetry. Deterministic providers do not repair, and an unsuccessful repair still returns the existing safe fallback. Unexpected conversation-turn failures clear the active operation, mark the customer message `failed` with retry-safe diagnostics, and emit a tenant-scoped failure event.

Focused verification: `npm.cmd run agent-conversation:verify --workspace=apps/api`, `npm.cmd run multilingual-chat:verify --workspace=apps/api`, and `npm.cmd run module4:generation-live --workspace=apps/api` (the last command's real OpenRouter section requires network access and configured credentials). Native-speaker review, production multilingual evaluation, and broad broken-language corpora remain required before an SLA claim.

### Agent Runtime Foundation

The first agentic-runtime slice adds LangGraph.js inside the existing Node API without replacing the current contracts or moving the RAG service. `AGENT_RUNTIME=legacy` remains the default; `AGENT_RUNTIME=langgraph` enters a bounded graph that validates context, loads encrypted customer context and sales stage, performs semantic understanding, creates a typed policy-constrained action plan, executes through the existing orchestrator, and verifies grounded citations before completion. Policy, tool, memory, and response nodes remain protected migration boundaries.

The graph validates tenant/conversation/operation UUIDs, request bounds, and retention before execution and returns only sanitized boundary errors. It cannot access PostgreSQL, Redis, Qdrant, secrets, or external connectors directly; existing services remain the only authorized tool boundaries. Grounded turns must retain at least one allowed evidence reference and citation, while social/action/boundary turns are explicitly marked not applicable. No applied migration was changed and no customer content is logged by the runtime.

The conversational fallback now distinguishes ordinary help requests from wellbeing questions, recognizes polite declines, routes common frustration to complaint empathy rather than repeating clarification, and preserves useful discovery/support routing when the classifier provider is unavailable. `npm.cmd run agent-runtime:verify --workspace=apps/api` verifies the graph boundary; `npm.cmd run agent-conversation:verify --workspace=apps/api` verifies replay cases; and `AGENT_RUNTIME=langgraph npm.cmd run module4:conversation-live` passed the configured live acceptance on 2026-08-14. The LangGraph flag remains opt-in until provider failure-injection, load, multilingual, and tenant-canary acceptance pass.

### 4.7.3 Explicit deferrals

The Module 4.7 slice originally deferred live employee operations. Modules 5.1-5.5 now implement presence, queues, handoff policy, routing, assignment, takeover, and return-to-AI. The inbox, human reply delivery, realtime coordination, supervisor controls, analytics, anonymous widget sessions, WhatsApp delivery, arbitrary connectors, payments, and multi-agent execution remain in Modules 5.6-7 or later privacy/product work.

## 📌 Module 5: Human Agent Conversation Operations, Routing & Takeover

**Status: COMPLETE (2026-08-10)** - Modules 5.1-5.12 and typed Flow Builder readiness passed their cumulative gates. PostgreSQL remains authoritative; Redis and realtime state remain rebuildable. The next implementation slice is Module 6.

### Module 5.1: Agent Presence, Profiles, Capacity & Heartbeat
Status: COMPLETE (2026-08-08). Migration `0028_agent_operational_profiles.sql` adds a forced-RLS tenant profile separate from membership roles. Authenticated API and same-origin BFF routes support self presence/heartbeat, owner/admin profile management, searchable reads, bounded capacity, workload safety, and effective availability summaries. Redis stores only expiring tenant+agent heartbeat keys; PostgreSQL remains authoritative and stale/inactive agents are excluded. Verify with `npm.cmd run verify:module5.1`. Queues and assignments remain deferred to Module 5.2.

### Module 5.2: Queue and Assignment Persistence Foundation
Status: COMPLETE (2026-08-08). Immutable migrations `0029_queue_assignment_persistence.sql` and `0030_assignment_operation_idempotency.sql` add tenant queues, queue-agent eligibility tied to Module 5.1 profiles, idempotent handoff requests, immutable assignment lease/history rows, a tenant-wide operation compatibility registry, conversation priority/queue/deadline metadata, AES-GCM encrypted internal notes, normalized tenant tags, and append-only operational events. Composite tenant foreign keys and forced RLS prevent cross-tenant relationships. Partial unique indexes enforce one unresolved handoff and one active/accepted assignment per conversation; operation IDs are tenant-idempotent and services use transactions/row locks for mutation boundaries and expired-offer recovery. Owners/admins manage queues, eligibility, and tags; agents can add notes through authenticated persistence routes; viewers remain read-only. The dashboard `/dashboard/queues` provides queue creation and activation controls with loading, empty, validation, and failure states. Run `npm.cmd run verify:module5.2`; it includes Module 5.1 regression coverage. Automatic routing, AI handoff policy, takeover transitions, the agent inbox, WebSockets, WhatsApp, widget work, and Flow Builder remain deferred to Modules 5.3-5.5 and later slices.

### Module 5.3: Deterministic Handoff Policy and Triggers
Status: COMPLETE (2026-08-09). Migration `0031_handoff_policy_and_trigger_state.sql` adds tenant-isolated policy and bounded trigger counters. Policy contracts cover enabled triggers, thresholds, complaint/sensitive-action behavior, queue overrides, wording, cancellation, and cooldowns. Deterministic evaluation handles explicit requests without a provider call, avoids quoted-text false positives, clarifies before repeated thresholds, resets successful grounding counters, and keeps retrieval and generation failures distinct. Queue selection is deterministic and availability exposes only aggregate effective presence/capacity. Requests are transactional and operation-idempotent, unresolved requests are reused, cancellation is audited, and conversations remain `bot_active` with no assignment or takeover. Owner/admin configuration, viewer read-only access, policy preview, manual request/cancel controls, and the authenticated `/dashboard/handoff-policy` console/BFF are implemented. Run `npm.cmd run verify:module5.3`; automatic routing, assignment acceptance, takeover, inbox, realtime, widget, WhatsApp, and Flow Builder remain deferred.

### Module 5.4: Eligibility and Automatic Routing Engine
The worker's cross-tenant claim primitive is the separate immutable migration `0033_routing_worker_claim.sql`.
Status: IMPLEMENTED (2026-08-09). Immutable migration `0032_automatic_routing_engine.sql` adds a forced-RLS tenant/queue round-robin cursor, routing metadata, bounded reassignment state, reservation units, and lease indexes. `RoutingService` performs tenant-scoped, row-locked deterministic routing with priority/deadline ordering, required/preferred skills, channel/locale, fresh PostgreSQL heartbeat, presence, capacity, permissions, timezone-aware working hours, least-loaded normalized workload, and durable round-robin selection. Offers reserve one workload unit, remain `bot_active`, carry safe metadata and acceptance leases, and expire through bounded requeue/backoff with immutable operational events and reservation release. `RoutingWorker` is configurable with `ROUTING_WORKER_ENABLED`, `ROUTING_POLL_SECONDS`, and `ROUTING_BATCH_SIZE`; Redis is not authoritative. Owner/admin diagnostics and one-shot routing are available under authenticated `/api/v1/tenant` routes, and the existing `/dashboard/queues` workspace shows safe queue counts and strategy. Run `npm.cmd run verify:module5.4`; full database/provider gates require the local stack. Human takeover, acceptance actions, inbox, realtime, and handback remain Module 5.5+.

ACL follow-up (2026-08-09): immutable migration `0038_routing_worker_claim_acl.sql` grants `EXECUTE` on the bounded SECURITY DEFINER `claim_routing_tenants(INTEGER)` function to the application role, and bootstrap reconciliation preserves the grant. Migration `0039_routing_orphan_repair.sql` removes unreachable tenant-owned rows left by historical live-test cleanup and hardens claims with a tenant-registry join. RLS verification now asserts the function ACL, and Module 5.5/5.6 live fixtures explicitly delete tenant-scoped rows before their tenant records so disabled triggers cannot leave new orphans.

### Module 5.5: Handoff and Takeover State Machine
Status: COMPLETE (2026-08-09). `TakeoverStateMachineService` is the authoritative tenant-scoped transition boundary for offer accept/decline, snooze/resume, atomic transfer, resolve/reopen, and explicit return to AI. Every mutation requires a caller UUID, locks authoritative rows, validates the authenticated actor, persists an immutable safe event and replayable response, and returns the strict `takeover-state-v1` contract. Requested, queued, and offered work stays `bot_active`; only acceptance enters `human_takeover`. Terminal assignments are never revived and capacity reservations are preserved or released exactly once.

Immutable migrations: `0034_handoff_takeover_state_machine.sql` adds state/version columns, forced-RLS replay records, transfer intents, and encrypted bounded handback context; `0035_handoff_takeover_application_acl.sql` grants least-privilege access to the new state tables; `0036_assignment_transition_application_acl.sql` permits controlled assignment status updates while deletes remain denied and the migration `0030` terminal-history trigger remains authoritative. No applied migration was edited. No new environment variable or secret was introduced; handback summaries reuse `CONVERSATION_ENCRYPTION_KEY` through the existing conversation boundary.

During takeover, customer messages remain encrypted, durable, and ordered while retrieval, reranking, orchestration, generation, and normal AI quota work are skipped. Finalization rechecks handling mode; provider work already in flight is metered but its output is persisted only as a safe suppression event, never as an assistant message. Handback adds a customer-visible system event, invalidates rebuildable Redis state, and supplies bounded non-authoritative context while every factual turn still performs fresh published-knowledge retrieval. Internal notes are excluded.

Verification: `npm.cmd run module5.5:verify --workspace=apps/api` runs static contract checks plus live PostgreSQL acceptance for ownership, stale/wrong-agent rejection, idempotent acceptance, workload accounting, zero-call takeover suppression, snooze/resume, transfer/no-dual-owner, handback memory/fresh retrieval, decline/requeue, expiry, resolve/reopen, cross-tenant concealment, and append-only events. `npm.cmd run verify:module5.5` includes Modules 5.1-5.4 regressions, environment/migration/RLS/auth-RLS, shared/API/dashboard checks, dashboard tests/lint/production build, and `git diff --check`. The existing `/dashboard/playground` shows customer-safe takeover state and continues accepting customer messages. Full inbox, human reply delivery, WebSockets, notifications, typing, supervisor force actions, SLA analytics, widget, WhatsApp, and Flow Builder remain deferred.

### Module 5.6: Human-Agent Inbox and Conversation Workspace

**Status: COMPLETE (2026-08-09).**

#### 5.6.1 Development goals

Build the authenticated, tenant-isolated operational inbox on top of the Module 5.5 state machine. The inbox is a read and workflow surface; it must not become a second source of truth for takeover transitions.

The dashboard page must be created only at `apps/dashboard/src/app/(console)/dashboard/inbox/page.tsx` and must inherit the existing authenticated `DashboardLayout`, `AppShell`, tenant context, sidebar, header, and navigation. Do not create a route under `apps/dashboard/src/app/dashboard/`, a page directly under `apps/dashboard/src/app/(console)/`, or a second dashboard shell.

#### 5.6.2 Functional checklist

- [x] Add bounded server-side inbox views for assigned-to-me, offered-to-me, unassigned, waiting, active human takeover, snoozed, resolved, and archived conversations.
- [x] Add stable cursor pagination and deterministic priority/deadline/wait-time/last-message ordering.
- [x] Add validated filters for assignee, queue, priority, channel, locale, tag, intent, sales stage, handoff reason, wait time, lifecycle, takeover state, handling mode, snooze state, safe customer identity, and date range.
- [x] Return bounded inbox summaries without loading or decrypting entire tenant transcripts.
- [x] Build a selected-conversation workspace with paginated ordered messages, safe customer identity, takeover state, queue/priority/deadline, assignment and handoff history, authorized AI/handback summaries, citations, product cards, collected details, encrypted internal notes, tags, and role-safe diagnostics.
- [x] Enforce least privilege: assigned/offered agents receive authorized detail, eligible unassigned agents receive metadata-only queue visibility, unrelated agents are denied, viewers are redacted/read-only, owners/admins cannot impersonate agents, and platform credentials cannot access tenant transcripts.
- [x] Reuse `TakeoverStateMachineService` for accept, decline, snooze/resume, transfer, resolve/reopen, and return-to-AI controls. Inbox code never directly updates handling mode, handoff state, assignment state, workload, reservation units, or transfer intents.
- [x] Keep one client-generated UUID `operation_id` stable across retries of the same visible mutation.
- [x] Reuse existing React Query, Axios/BFF helpers, `PageHeader`, AppShell navigation, compact lists, badges, modals, toasts, Lucide icons, citations, product cards, notes, and tags.
- [x] Provide accessible loading, error, empty, pagination, responsive master-detail, mobile back-navigation, focus, overflow, and XSS-safe rendering states.
- [x] No general human reply composer, claim action, WebSockets, typing, delivery receipts, or supervisor force action was added.

#### 5.6.3 Verification plan

- [x] Static and live PostgreSQL acceptance cover all view definitions, bounded filter/cursor contracts, priority ordering, cursor stability, invalid query guards, and bounded page sizes.
- [x] Acceptance covers cross-tenant concealment, assigned/offered-agent access, unrelated-agent denial, eligible-unassigned metadata redaction, viewer redaction/read-only behavior, owner/admin non-impersonation, and the existing immediate session/membership authorization middleware.
- [x] Acceptance covers 60-message pagination, assignment/handoff history, encrypted note and summary boundaries, handback authorization, citations/cards contracts, and literal XSS payload handling.
- [x] Static acceptance verifies every visible mutation sends a stable caller operation ID through Module 5.5 and the inbox service contains no direct transition update.
- [x] The production route manifest confirms `/dashboard/inbox` renders through `apps/dashboard/src/app/(console)/dashboard/layout.tsx`, retains AppShell navigation, and adds no duplicate route or layout.
- [x] `npm.cmd run verify:module5.6` includes Modules 5.1-5.5 regressions, environment/migration/RLS/auth-RLS checks, shared/API/dashboard typechecks, dashboard lint/tests/production build, focused static/live inbox acceptance, and `git diff --check`.

Implementation note: immutable migration `0037_human_agent_inbox_indexes.sql` adds bounded inbox access paths for state, queue, snooze, active assignee, handoff wait, and tags plus the required application read grant for summaries/citations. It adds no new mutable state and no environment variable. PostgreSQL remains authoritative and list filtering occurs before any transcript, note, summary, or handback decryption.

### Module 5.7: Agent Actions and Human Reply Delivery

**Status: COMPLETE (2026-08-09).**

- [x] Agent-only atomic claim locks the authoritative graph, checks queue/profile/user role, presence, heartbeat, hours, channel, locale, skills, and capacity, reserves once, enters takeover through `TakeoverStateMachineService`, conceals other tenants, and replays the original UUID result.
- [x] Accepted-owner-only human replies use the existing AES-GCM boundary, conversation sequence lock, retention linkage, immutable safe event, UUID replay record, and paginated transcript. Retrieval, reranking, Qdrant, Voyage, OpenRouter, orchestration, and AI quota work are absent from the send path.
- [x] PostgreSQL delivery and attempt ledgers own pending/processing/delivered/retry/permanent-failure/cancelled state, provider IDs, safe errors, backoff, and stale processing recovery. The playground adapter completes deterministically after the persistence transaction; web and WhatsApp remain typed interfaces only.
- [x] The inherited inbox provides claim and a bounded accessible composer only to the accepted agent owner in open, active, unsnoozed, non-transfer-blocked takeover. It keeps one operation UUID across retry and renders only persisted transcript messages.
- [x] Migration `0040_human_reply_delivery.sql` is immutable, forced-RLS, tenant-keyed, append-only where required, and cascades through conversation retention/purge. Live acceptance exposed deny-by-default bootstrap reconciliation; immutable `0042_human_controls_application_acl.sql` and the reconciler now preserve the exact claim/reply/delivery grants.
- [x] `npm.cmd run verify:module5.7` passed with competing live claims, encrypted concurrent/replayed sends, wrong-agent/tenant/role denial, deterministic delivery, Modules 5.1-5.6, environment, migration, RLS/auth-RLS, shared/API/dashboard compilation, 72 dashboard tests, lint, production build, and `git diff --check`.

### Module 5.8: Supervisor and Tenant Controls

**Status: COMPLETE (2026-08-09).**

- [x] Existing `/dashboard/queues`, `/dashboard/team`, and `/dashboard/handoff-policy` remain the only configuration surfaces for routing, eligibility, channels/languages/skills, schedules/timezones/capacity/presence, deadlines, and trigger policy.
- [x] `SupervisorConversationService` and `/api/v1/tenant/supervisor/conversations/:conversationId/actions` are separate from agent ownership paths. Owner/admin UUID operations require a bounded reason code and encrypted human audit reason.
- [x] Assign, reassign, force takeover, force resolve, force Return to AI, recovery/requeue, queue change, priority change, and deadline change lock authoritative rows and preserve immutable history. Targets must be active same-tenant users with an agent role, active profiles, queue eligibility, compatible skills/channel/locale, presence/heartbeat/hours, and capacity.
- [x] Reassignment atomically releases old reservations, creates one accepted owner, blocks late old-owner replies, and records customer-safe events without exposing supervisor reasons. Recovery preserves human suppression while requeued; forced Return to AI releases once and creates only a safe system message.
- [x] Migration `0041_supervisor_conversation_controls.sql` adds a forced-RLS append-only supervisor replay ledger with composite tenant keys and encrypted reasons; `0042` preserves its read/insert ACL after bootstrap reconciliation. The existing inbox contains the only owner/admin supervisor modal; agents/viewers do not receive the permission.
- [x] Final `npm.cmd run verify:module5.8` passed in 309.8s and includes the complete 5.7 regression chain, all 44 migrations, RLS/auth-RLS checks, API/shared/dashboard typechecks/builds, dashboard lint, 72 tests, production build, live assignment/reassignment/workload/old-owner/recovery/force-action acceptance, and `git diff --check`.

### Module 5.9: Realtime Coordination and Notifications

**Status: COMPLETE (2026-08-09).**

- [x] The existing Express HTTP server owns maintained WebSocket upgrades and graceful shutdown. An authenticated BFF issues 30-second opaque single-use tickets without exposing JWTs; PostgreSQL consumption revalidates refresh session, user/tenant state, role, and authorization versions.
- [x] Forced-RLS transactional outbox migrations 0043 through 0046 publish bounded realtime-v1 metadata only after commit, with leases, attempts, retry scheduling, stale recovery, terminal failure, deduplication, retention, tenant deletion, normalized names, exact grants, and sanitized backlog health.
- [x] Redis pub/sub uses internal HMAC tenant channels only for fan-out. PostgreSQL remains authoritative; duplicates, gaps, reorder, Redis loss, and reconnects trigger authoritative refetch rather than partial pagination mutation.
- [x] Event and subscription delivery rechecks Inbox authorization. Owners/admins receive tenant operations, assigned/offered agents receive owned work, eligible agents receive only unassigned queue metadata, unrelated agents are denied, viewers remain redacted/read-only, and platform credentials are denied.
- [x] The inherited inbox shows connected/reconnecting/degraded health, precise list/detail/message/agent/notification invalidation, safe toasts, cursor-gap recovery, and bounded polling. The existing bell provides accessible read/dismiss notifications with authorization-checked links.
- [x] Dashboard CSP permits the configured realtime endpoint through validated `REALTIME_PUBLIC_ORIGIN`, converting `http`/`https` origins to `ws`/`wss`; development additionally permits only `ws://127.0.0.1:4000` and `ws://localhost:4000`. The dashboard example environment documents the loopback API origin.
- [x] Limits cover four sockets per user, 200 per tenant, 25 subscriptions, 4 KiB payloads, 30 client events/minute, 90-second idle/session heartbeat, and 256 KiB slow-consumer buffering.
- [x] Typing is deferred because no authenticated customer browser socket/session surface exists; an agent-only indicator would be a misleading one-sided contract.
- [x] Cumulative verify:module5.9 passed in 446.2 seconds with Modules 5.1-5.8, environment/migration/RLS/auth-RLS, shared/API/dashboard checks, 72 dashboard tests, lint, production build, live rollback/commit/outbox/ticket replay/revocation/notification/two-subscriber fan-out, and diff checks. A controlled Redis stop preserved PostgreSQL workflows; restart and fan-out recovery passed.
- [x] Follow-up local browser acceptance on 2026-08-09 confirmed the inbox realtime badge is connected after applying the CSP origin configuration and restarting the dashboard; the prior red `degraded` state was caused by the browser blocking the API WebSocket upgrade at `connect-src`.

### Module 5.10: SLA and Operational Analytics

**Status: COMPLETE (2026-08-10).**

- [x] Shared `operational-analytics-v1` definitions specify authoritative events, populations, incomplete/reopen behavior, target snapshots, units, aggregation, and unavailable semantics. Incomplete and unavailable observations are never coerced to zero.
- [x] Migration `0047_operational_analytics.sql` adds one forced-RLS projection row per handoff request and snapshots original queue, priority, first queue entry, queue SLA target, and assignment capacity. Composite tenant foreign keys and cascade deletion apply; aggregate persistence contains no transcript, ciphertext, customer identity, notes, or encrypted reasons.
- [x] `OperationalAnalyticsService` performs bounded deterministic PostgreSQL upserts. Assignment/message/operational history and the Module 4.5 usage ledger remain authoritative; Redis, WebSockets, browser state, delivery timing, and notifications are not inputs. Exact decimal costs keep actual, estimated, unavailable, and not-applicable states separate.
- [x] Authenticated overview, SLA, queue, agent, containment, cost, and health routes use inclusive-start/exclusive-end ranges, a 90-day maximum, validated IANA timezones, owner/admin tenant scope, agent self-scope, owner/admin-only health, tenant-auth platform denial, and a five-observation viewer threshold.
- [x] `/dashboard/analytics` exists only under `(console)/dashboard`, inherits `DashboardLayout` and `AppShell`, and reuses the BFF, React Query, compact tables, badges, colors, and navigation. No duplicate route group, layout, shell, header, inbox, queue, or team surface was created.
- [x] Final `npm.cmd run verify:module5.10` passed in 565.7 seconds: Modules 5.1-5.9 live regressions, environment validation, 49 immutable migrations, forced/auth RLS, shared/API/dashboard checks, 72 dashboard tests, production builds, realtime/socket acceptance, exact-decimal and DST fixtures, live PostgreSQL projection, and `git diff --check`.

### Module 5.11: Security and Lifecycle Hardening

**Status: COMPLETE (2026-08-10).**

- [x] Verify forced RLS, tenant-scoped foreign keys, role authorization, encrypted content, session revocation, presence expiry, lease/transfer recovery, inactive-agent recovery, retention/deletion propagation, bounded notes/tags, rate limits, and append-only operational history with `npm.cmd run verify:module5.11`.
- [ ] Complete production KMS/envelope-encryption, key-rotation, restore, and operational-monitoring requirements before release.

### Module 5.12: End-to-End Acceptance

**Status: COMPLETE (2026-08-10).**

- [x] Verify explicit and policy handoff, no-agent queueing, automatic routing, competing claims, capacity transitions, timeout/reassignment, human messaging with AI suppression, transfer, resolve/reopen, Return to AI with memory continuity, cross-tenant denial, retention purge, and usage/cost attribution with `npm.cmd run verify:module5.12`.
- [x] Keep Flow Builder UI and generic workflow execution deferred while exposing typed, policy-governed operations for availability, handoff, queueing, assignment, takeover, and Return to AI.

---

## 📌 Module 6: Embeddable Web Sales Widget (Shadow DOM SDK)

**Status: COMPLETE (2026-08-12).** Modules 6.1-6.5 implementation and the flattened Module 6 release gate are complete.

Module 6.5 adds migrations `0053_widget_lead_capture.sql` and `0054_widget_lead_config_lifecycle.sql` with forced-RLS tenant-scoped configuration snapshots, encrypted contact capture, keyed lookup hashes, append-only content-free lifecycle events, bounded idempotency, retention/purge, and installation/customer/conversation/session cascades. Owner/admin configuration is integrated into the existing company widget-installation workspace and existing installation PATCH BFF; agents can read contact details only for an authorized active accepted conversation, viewers receive none, and platform credentials are denied. Public widget routes use the existing exact origin/session binding and expose only customer-safe configuration, own-field export, submit/correction, withdrawal, and deletion-request actions. The widget form is optional, dismissible, explicitly unchecked consent, keyboard/mobile/RTL/reduced-motion/forced-colors safe, and never blocks chat or handoff. No proactive follow-up, CRM, marketing automation, or legal compliance claim is included.

The dashboard writes Contact Capture through the dedicated installation `PUT /lead-capture` BFF/API route and strips the read-only configuration version before validation. Authenticated management errors are returned as actionable validation/configuration messages; public widget errors remain deliberately opaque. This prevents an existing configuration's response-only `version` field from being rejected as “Widget is unavailable.”

Focused commands: `npm.cmd run module6.5:verify`, `npm.cmd run module6.5:live`. Final flattened gate: `npm.cmd run verify:module6.5`; it runs shared checks once and invokes direct Module 6.1-6.5 verifiers once without cumulative recursion. It passed in 80.6s with 56 migration files, PostgreSQL RLS/auth-RLS checks, production builds, live 6.1/6.5 database fixtures, widget unit tests, and four Chromium desktop/mobile hostile-host browser tests. Widget production output is 8.16 KB gzip (under 25 KB). Firefox/WebKit, external messaging providers, proactive follow-up, CRM sync, and formal legal review remain outside Module 6.

Module 7.2 is complete: the WhatsApp POST webhook verifies `X-Hub-Signature-256` over exact raw request bytes with constant-time HMAC comparison, supports current/previous app-secret rotation, and fails closed on invalid or missing configuration. Module 7.3 now extracts only bounded Meta message/status IDs after verification, atomically deduplicates their hashes in Redis with an expiry, returns duplicate-safe acknowledgments, and fails retryably when Redis is unavailable. It does not parse customer content or start inbound conversation processing. Focused verification is `npm.cmd run module7.3:verify --workspace=apps/api`; `module7.3:live` proves first-delivery/duplicate behavior and the sub-500 ms Redis target. The exact next development recommendation is Module 7.4 only: tenant-owned WhatsApp connections and phone-number routing.

### 6.1 Development goals

Build a lightweight embeddable customer chat experience using a Web Component and Shadow DOM. Reuse the existing conversation, RAG, product-card, handoff, queue, human-takeover, human-reply, and return-to-AI contracts rather than creating widget-specific business logic.

### 6.2 Functional checklist

- [x] Lazy web conversation start/send bound to installation, origin, tenant, and anonymous session; no conversation is created by discovery/bootstrap.
- [x] Idempotent encrypted customer sends reuse Module 4.7 and preserve Module 5 takeover/queue/Return-to-AI behavior.
- [x] Bounded cursor history and customer-safe realtime ticket/event recovery survive refresh, Redis loss, and API restart through PostgreSQL.
- [x] Minimum closed-Shadow-DOM chat proof UI supports start, send, history, retry, reconnect, keyboard, reduced-motion, forced-colors, mobile, and RTL-ready layout.
- [x] Migration `0052_widget_conversation_realtime.sql`; focused commands: `npm.cmd run module6.2:verify --workspace=apps/api`, `npm.cmd run module6.2:live --workspace=apps/api`; final gate: `npm.cmd run verify:module6.2`.

- [x] Build an encapsulated, versioned closed-Shadow-DOM widget host and stable single-file loader with strict origin, tenant-discovery, CSP, duplicate-load, and XSS boundaries.
- [x] Add hashed, rotated anonymous customer sessions bound to installation and exact origin. Prefer a `Secure; HttpOnly; SameSite=None; Partitioned` cookie, with an anonymous-only rotated bearer in `sessionStorage` because third-party cookies are not universally available.
- [x] Add floating chat, mobile drawer, accessible keyboard/focus behavior, tenant theme, greeting, message states, citations, grounded product cards, and safe fallbacks.
- [x] Connect queue, assignment, human takeover, human reply, reconnect, and Return to AI behavior to the channel-neutral Module 5 core through a customer-safe PostgreSQL projection and existing outbox recovery.
- [ ] Add consent-aware lead capture only after retention, correction, export, deletion, opt-out, and tenant authorization are defined.

### 6.3 Verification plan

- [x] Verify Shadow DOM CSS isolation, strict CSP, duplicate loading, keyboard focus, and stable desktop/mobile dimensions against the hostile-host fixture in Chromium.
- [x] Verify hashed key/session storage, exact origin controls, public rate limits, tenant lifecycle enforcement, safe discovery redaction, idempotent customer/web identity creation, rotation, and cross-origin denial with static and live database acceptance.
- [x] Verify grounded answers, citations, product cards, queue status, AI-to-human takeover, human replies, reconnect, and Return to AI contracts with focused static checks, bundle-size checks, and Chromium regression coverage. Full live PostgreSQL/browser transition fixtures remain skipped when services are not configured.

### 6.3 Production presentation and customer-safe lifecycle

The existing `triplew-chat-widget-v1` Web Component now renders only the public `widgetMessageSchema` surface: text through `textContent`, grounded product cards (HTTPS-only image/link, price/availability, no invented fields), expandable source citations, failed/fallback wording, and role-safe customer/team labels. It never renders tenant IDs, queue/assignment IDs, staff credentials/names, prompts, model/provider details, ciphertext, notes, or diagnostics. The API adds `GET /api/v1/public/widget/conversations/:conversationId/status` and includes `customer_status` plus citations in the existing history response. The projection derives `ai_active`, `waiting_for_team`, `human_active`, and `resolved` from PostgreSQL conversations, handoffs, and accepted assignments; Return to AI is represented by `ai_active` and resumes the composer.

The client polls the existing customer-safe `/events` cursor recovery endpoint and reloads bounded history/status after reconnect or an event. PostgreSQL remains authoritative; browser/sessionStorage, polling, and realtime fan-out are disposable. Message retries retain one UUID operation ID until success, so duplicate sends are idempotent. No new migration was required; `0051_widget_foundation.sql` and `0052_widget_conversation_realtime.sql` remain immutable, forced-RLS, and grant-verified.

Focused commands are `npm.cmd run module6.3:verify`, `npm.cmd run module6.3:live`, and cumulative `npm.cmd run verify:module6.3` (which includes `verify:module6.2` exactly once). The release artifact remains an IIFE with no React/dashboard runtime and is checked below 25 KB gzip. Chromium desktop/mobile hostile-host, CSP, duplicate-load, keyboard, reduced-motion, forced-colors, RTL-ready CSS, and stable launcher regressions remain covered; Firefox/WebKit and fully provisioned live queue-transition fixtures are skipped locally and are release risks. Deferred: typing/presence indicators, rich attachments, lead capture, final branding editor, WhatsApp, and the dedicated deterministic Product Card slice (6.4).

### 6.1 Browser session compatibility

Chromium supports the preferred CHIPS cookie when served over HTTPS with `Secure`, `HttpOnly`, `SameSite=None`, and `Partitioned`. Safari/WebKit blocks third-party cookie access broadly, and Firefox partitions cross-site storage under Total Cookie Protection; neither engine was installed for local browser acceptance. Plain HTTP localhost cannot validate a Secure third-party cookie. The fallback bearer is anonymous-only, short-lived, rotated, installation/origin-bound, stored in `sessionStorage` rather than `localStorage`, and cannot authorize tenant staff APIs. It is visible to embedding-page JavaScript and is documented as such.

`npm.cmd run verify:module6.1` is a flattened release gate: it runs direct Flow Operations and Module 5.12 acceptance once, environment/migrations/RLS checks, shared/API/dashboard/widget checks, bundle size, Chromium browser acceptance, Module 6.1 static/live acceptance, and diff checks. It does not recursively invoke the nested Module 5.1-5.11 verifier chain.

---

## Multilingual Conversation Enhancement

Status: IMPLEMENTED (2026-08-13). This enhancement applies to the existing playground, grounded assistant, widget, retrieval boundary, and Module 5 routing core; it is not a separate channel or duplicate conversation engine.

Immutable migration `0055_conversation_locale_script_tags.sql` aligns PostgreSQL with the shared BCP 47 contract by accepting optional two-letter region or four-letter script subtags. Without it, persisting Romanized Sinhala/Tamil as `si-Latn`/`ta-Latn` violates the original conversation locale check with PostgreSQL code `23514`.

Immutable follow-up migration `0056_conversation_customer_locale_script_tags.sql` applies the same contract to `conversation_customers.locale`. Conversation and customer locale updates are atomic, so both constraints must accept script tags.

- Supported customer styles are English (`en`), Sinhala script (`si`), Romanized Sinhala (`si-Latn`), Tamil script (`ta`), and Romanized Tamil (`ta-Latn`). Proper BCP 47 script tags are used for Romanized text.
- Script detection is deterministic. Romanized Sinhala/Tamil detection uses conservative bounded phrase scoring and changes persisted conversation/customer locale only when the detected style is enabled by the tenant and confidence is at least `0.7`. Ambiguous text keeps the configured locale.
- Deterministic greetings, thanks, clarification, discovery, no-evidence, unavailable, boundary, and handoff messages follow the configured/detected style. OpenRouter receives an explicit language-style instruction and must preserve product names, SKUs, prices, currencies, URLs, and citation labels.
- Retrieval tries the base knowledge language first and retries without a language filter when no evidence is found, allowing multilingual embeddings to answer Sinhala/Tamil questions from English knowledge. Exact-code behavior remains unchanged.
- Queue and agent eligibility compare the base language, so `si` agents can handle `si-Latn` and `ta` agents can handle `ta-Latn`. Script style remains available to the assistant.
- Owners/admins configure supported assistant and widget languages in existing dashboard surfaces. Customers select a widget language before conversation creation; browser locale is only an initial suggestion.

Verification commands:

```powershell
npm.cmd run build --workspace=packages/shared
npm.cmd run multilingual-chat:verify --workspace=apps/api
npm.cmd test --workspace=apps/widget -- --run
npm.cmd run build --workspace=apps/widget
npm.cmd run build --workspace=apps/dashboard
```

Production readiness still requires native-speaker fixtures, real Voyage cross-language recall evaluation, OpenRouter response-quality evaluation, Romanized spelling expansion, and cost/latency monitoring by locale. Do not claim a multilingual quality SLA from deterministic fixtures alone.

## Response Quality Evaluation and Repair

The grounded assistant now evaluates a provider response after schema, citation, and safety finalization. The provider-neutral gate checks whether the answer reflects the supplied evidence and the customer's current goal, answers directly when evidence is available, mirrors the requested language/script, avoids unnecessary clarification, and does not repeat the previous assistant answer. It does not authorize tools or facts; tenant policy, retrieval lifecycle checks, grounded citations, deterministic product cards, handoff decisions, usage metering, and the final validator remain authoritative.

When a quality check fails, an OpenRouter response receives one bounded repair request with sanitized failure codes. The repaired output is evaluated again and must pass the existing grounded contract. If the provider is deterministic, unavailable, or the repaired output still fails, the service returns the verified safe fallback and records `OUTPUT_QUALITY_REJECTED`. Successful repairs are recorded as `OUTPUT_QUALITY_REPAIRED`; all attempts remain in the existing usage ledger.

Focused verification:

```powershell
npm.cmd run response-quality:verify
```

This deterministic acceptance covers direct product answers, generic-answer rejection, evidence reflection, Romanized Sinhala style mismatch, and exactly one repair attempt. Real-provider quality, native-speaker review, broader broken-language fixtures, and locale-specific latency/cost measurement remain deployment work.

### Verified alternative resolution

Specific product requests now carry a server-derived `resolution_context` through the shared grounded generation contract. When no exact product matches but retrieval supplies credible related product evidence, the outcome is `alternative`; only those bounded product references, citations, and deterministic cards reach generation. The default `offer_mode` is `ask_permission`: the assistant names at most one relevant verified alternative and asks whether the customer wants its details. It does not send alternative cards, price, stock, availability, or specifications until the customer agrees. Explicit recommendation/options/alternative requests use `show_details` and may display the bounded verified cards immediately. The LLM controls natural wording and language style, but it must clearly distinguish the requested entity from the verified alternatives and may not present an alternative as an exact match. Exact matches remain exact, unrelated evidence remains `no_evidence`, and warranty/support requests do not substitute another product for missing policy evidence.

Accepted and otherwise verified products remain available as bounded encrypted `active_product` context for later policy/support questions. The semantic router resolves the customer's reference; deterministic retrieval then searches with the verified product name/SKU plus warranty, return, repair, and support policy terms. For support/warranty contracts, retrieval ranks policy, FAQ, and article evidence before product evidence. Product evidence may establish identity, but policy conditions, deadlines, durations, and processes must be supported by policy-like evidence. These replies do not render product cards or repeat unrelated price, stock, image, link, or specification details. Numeric finalization validates policy durations against policy-like evidence and monetary claims against product evidence while ignoring inline citation markers. This channel-neutral path is used by playground, widget, and WhatsApp.

The response-quality gate requires an alternative answer to name the requested entity and at least one server-selected alternative. It rejects premature detail disclosure in `ask_permission` mode and rejects internal orchestration language in customer-facing prose. A bounded, encrypted one-turn `pending_alternative` stores only verified product identity data; an acknowledgement resolves it into a fresh product retrieval, then clears the pending state. Vague output receives the existing single bounded repair. Provider rejection or unavailability returns a deterministic grounded fallback that preserves the same distinction. This path is shared by playground, widget, and WhatsApp through the existing conversation orchestrator; no channel-specific implementation exists.

Focused verification is covered by:

```powershell
npm.cmd run module4:grounded-live --workspace=apps/api
npm.cmd run response-quality:verify --workspace=apps/api
npm.cmd run chatbot-quality:verify --workspace=apps/api
```

The offline gates pass as of 2026-08-28. The optional real OpenRouter portion of `module4:generation-live` still requires configured credentials and network access; the latest sandbox run reached that live section and ended with `NETWORK_ERROR` after deterministic acceptance passed.

## Chatbot Quality Baseline

The API now includes `verify-chatbot-quality.cjs`, a 60-fixture deterministic regression suite. It validates the available contract boundary: semantic decisions, context-aware follow-ups, product/support routing, handoff and cancellation, grounded evidence states, citation presence, no-evidence fallbacks, multilingual language signals, memory references, and tenant-isolation rejection. It does not claim factual correctness against a live catalog; that requires the live evaluation described below.

```powershell
npm.cmd run chatbot-quality:verify --workspace=apps/api
```

The baseline floor is at least 50 fixtures, 95% routing and grounding success, complete citation/no-evidence coverage, complete multilingual language-signal coverage, and tenant-isolation protection. The current baseline contains 60 fixtures and passes these floors. Remaining production work is a live end-to-end harness with published tenant data, retrieval Recall@5/MRR, provider answer review, native-speaker multilingual scoring, long-conversation memory tests, and latency/cost telemetry.

## Tenant Agent Behavior Policy

Migrations `0057_tenant_assistant_behavior_policy.sql`, `0058_assistant_behavior_application_acl.sql`, and `0059_assistant_behavior_least_privilege.sql` add a forced-RLS tenant policy with a monotonic version, `hybrid`/`agent_led` mode, per-surface controls for greeting, social, clarification, no-evidence, and handoff wording, bounded custom instructions, and an application-role ACL reconciliation. Owners/admins manage it through `/api/v1/tenant/assistant-behavior` and the same-origin `/api/bff/tenant/assistant-behavior`; the existing playground console renders the editor inside the established `(console)` route group. Updates are audited without storing transcript content.

Hybrid is the default. The runtime passes the effective policy as untrusted behavior context to semantic classification and accepts constrained provider wording for greeting, social, clarification, no-evidence, and handoff surfaces only when the configured surface permits agent-led behavior. Template paths remain deterministic and safe, and provider failure or unsafe output falls back to deterministic wording. The policy cannot change tools, authorization, tenant isolation, evidence/citation rules, privacy, or handoff state. `npm.cmd run assistant-behavior:verify --workspace=apps/api` validates policy bounds, RLS/ACL source, audit/version behavior, and runtime gating; shared/API typechecks and the dashboard production build must also pass.

### Live end-to-end evaluation

`chatbot-quality:live` runs the actual `IntentRouter`, `RetrievalService.prepare`, grounded contract, OpenRouter generation, response-quality gate, citation validation, language-style validation, and no-evidence behavior against one isolated tenant. It reports retrieval evidence hits (when fixtures provide `expected_terms`), grounded quality, citation validity, language-style success, average latency, tokens, and provider cost. It does not create or mutate conversations and does not expose evidence content in its summary.

Required environment:

```powershell
$env:QUALITY_EVAL_TENANT_ID = '<isolated published-data test tenant UUID>'
npm.cmd run chatbot-quality:live --workspace=apps/api
```

For catalog-specific retrieval measurement, set `QUALITY_EVAL_FIXTURES_FILE` to a JSON array. Each fixture should include `name`, `message`, `locale`, optional `answer_type`, `expected_terms` (terms that must appear in retrieved evidence), and `allow_no_evidence` for deliberate negative cases. The live gate requires valid citations, language style, safe no-evidence behavior, grounded quality of at least 70%, and retrieval evidence hits of at least 70% when expected terms are supplied. It must be run with isolated test data and configured credentials before release claims.

## 📌 Module 7: Meta WhatsApp Business Cloud API Integration

**Status: IN PROGRESS (2026-08-27).** Tasks 7.1-7.6 are implemented for the WhatsApp text MVP. Module 7 reuses the channel-neutral conversation and Module 5 human-operation lifecycle.

### 7.1 Webhook verification (complete)

`GET /api/v1/integrations/whatsapp/webhook` implements only Meta's initial challenge handshake. It requires `hub.mode=subscribe`, a bounded visible `hub.verify_token`, and an alphanumeric-safe `hub.challenge`; the configured `WHATSAPP_VERIFY_TOKEN` is compared with `crypto.timingSafeEqual`. Missing configuration, malformed queries, and mismatches return the same `403` JSON error and never reveal whether a token is configured. Verification requests are rate-limited by source network. This slice does not parse inbound messages, persist WhatsApp connections, call Meta, or deliver outbound messages.

Focused verification:

```powershell
npm.cmd run module7.1:verify --workspace=apps/api
```

### 7.1 Development goals

Allow each tenant to connect its own Meta WhatsApp Business account safely. Inbound and outbound WhatsApp traffic must reuse the same conversation, RAG, queue, takeover, human-reply, and return-to-AI core used by the playground and widget.

### 7.2 Functional checklist

- [x] Build webhook signature validation and secret rotation (`X-Hub-Signature-256`) over exact raw request bytes. The current secret and an explicitly expiring previous secret are accepted only for the rotation window; missing or malformed configuration fails closed.
- [ ] Acknowledge inbound webhooks quickly, then process asynchronously with durable `wam_id` idempotency.
- [x] Add tenant-owned connection onboarding, encrypted credentials, phone-number routing, connection lifecycle, and least-privilege management. Migration `0060_tenant_whatsapp_connections.sql` uses forced RLS and a globally unique `phone_number_id`; access tokens are AES-GCM encrypted and never returned. Owner/admin CRUD, disconnect, audit events, API/BFF routes, and the existing-console `/dashboard/whatsapp` page are implemented. Webhook routing calls a restricted security-definer lookup and fails closed for unknown/inactive numbers; inbound message processing remains deferred to 7.5/7.6.
- [x] Add bounded outbound delivery, status reconciliation, retry/backoff, template-window compliance, and safe permanent-failure handling. Migration `0061_whatsapp_outbound_delivery.sql` stores encrypted recipient/content, limits attempts, and supports provider status reconciliation; Meta text delivery occurs outside database transactions. Template/media message types remain deferred.
- [x] Reuse Module 5 queues, assignments, inbox, human takeover, human replies, and Return to AI without channel-specific state duplication. WhatsApp identities resume normal conversations; inbound text invokes the existing assistant pipeline, human takeover suppresses AI, and human replies use the existing delivery ledger/adapter.

### 7.3 Verification plan

- [x] Verify webhook challenge and signature rejection/current-previous secret acceptance with `npm.cmd run module7.2:verify --workspace=apps/api`.
- [x] Verify tenant connection encryption, redacted projections, owner/admin authorization, forced RLS, unique phone routing, and unknown-number concealment with `npm.cmd run module7.4:verify --workspace=apps/api`.
- [x] Verify replay/deduplication, fast acknowledgment, tenant phone routing, and cross-tenant concealment.
- [x] Verify grounded AI response, queueing, automatic assignment, human takeover, human reply delivery, Return to AI, retry state transitions, and delivery-status reconciliation with the focused Module 7.5/7.6 verifier. Live Meta delivery requires tenant credentials and remains an opt-in release check.

---

## 📌 Module 8: Business Admin Dashboard (Next.js 16+)

**Status: IN PROGRESS** — the shared frontend foundation plus authentication, account security, tenant administration, and platform administration screens are complete through Module 2.7 Part 5; later product feature screens remain pending.

### 8.1 Development Goals
Build the complete Next.js admin dashboard where business owners manage knowledge files, customize widget styles, review chat logs, view leads, and monitor API usage costs.

### 8.2 Functional Checklist
- [ ] **Knowledge Base Tab**: Upload PDF/CSV, view processing status, edit FAQs.
- [ ] **Live Bot Sandbox**: Interactive chat window inside dashboard to test bot responses.
- [ ] **Leads & Chat History Tab**: View captured customer leads and full conversation transcripts.
- [ ] **Widget Customizer**: Live preview changing bot colors, logo, greeting text, and 1-click script tag copy code.
- [x] **Usage & Cost Meter**: Real monthly message quota/budget progress, actual/estimated/unavailable provider cost, date trends, provider/model/token/failure/fallback/latency views, and restricted platform cost breakdown were completed in Module 4.5. Profit remains intentionally unclaimed because customer revenue does not exist.

### 8.3 Verification & Testing Plan
* **Test 8.1 (End-to-End Admin Workflow)**:
  1. Log in as new business owner.
  2. Upload product catalog CSV.
  3. Test bot in Sandbox tab $\rightarrow$ verify product card displays correctly.
  4. Change widget color to `#FF5500` $\rightarrow$ verify preview updates.
  5. Check usage meter $\rightarrow$ verify test query counts towards usage.

### Module 8 Revised Scope

Module 8 now covers platform overview/service health; versioned plans, pricing, and entitlements; tenant operations; usage/quota/budget/provider-error/cost operations; tenant knowledge, assistant policy, sandbox, leads, conversations, inbox/handoff, widget, language, and WhatsApp workspaces; staff/audit/security/incident operations; and provider-neutral billing readiness. Payment collection is deferred. Platform pages must remain under `apps/dashboard/src/app/(platform-console)/platform` and tenant pages under `(console)`, using existing platform cookies, MFA, BFF/CSRF, role guards, and `PlatformShell`. PostgreSQL remains authoritative. Plans separate technical entitlements from commercial prices, subscriptions, and payments; new plan/price schema must be immutable, versioned, forced-RLS, least-privilege, effective-dated, currency-validated, and append-only for history. Each slice requires focused then cumulative acceptance for isolation, idempotency, audit immutability, health failures, accessibility, and existing tenant workflows.

### Module 8.1 First Slice: Platform Overview and Service Health

The first implementation adds the platform-authenticated `/api/v1/platform/overview` endpoint and matching BFF route. It returns aggregate tenant counts, 24-hour assistant request outcomes/latency, and sanitized status for API, retrieval, realtime, realtime outbox, and conversation lifecycle workers. The existing platform page renders these metrics with role guards, loading/error/degraded states, and bounded polling. No transcript content, prompts, provider bodies, credentials, or tenant secrets are returned. Focused verification: `npm.cmd run module8.1:verify --workspace=apps/api`.

### Module 8.2 First Slice: Plans, Pricing, and Entitlements

Added immutable migration `0062_platform_plan_catalog.sql` for platform-owned plan metadata and effective-dated monthly/annual price versions. The catalog is separate from `plan_entitlements`, which remains authoritative for technical limits and tenant authorization. Superadmins can create plans through the protected API; platform roles can read the catalog through `/platform/plans`; the existing platform console includes a Plans & Pricing page. Forced RLS, least-privilege grants, duplicate-tier rejection, currency/price/quota validation, and payment deferral are preserved. Focused verification: `npm.cmd run module8.2:verify --workspace=apps/api`.

### Module 8.3 First Slice: Tenant Operations

Tenant detail plan changes now load active plans from the versioned platform catalog through the authenticated BFF. Hardcoded tier choices were removed; archived plans cannot be assigned, and loading, failure, and no-alternative states are explicit. Existing suspend, reactivate, close, credential revocation, role guards, and append-only audit behavior remain authoritative.

---

## 📌 Module 9: Policy-Governed Agentic Runtime, Quality and AI Economics

**Status: FOUNDATION IMPLEMENTED (2026-09-08)** — Tasks 9.0-9.12 are implemented as compatibility and release-readiness foundations. The new contracts, context envelope, model gateway, bounded graph, policy-governed tools, telemetry, security helpers, and rollout gates are not enabled for production traffic; `AGENT_RUNTIME=legacy|langgraph` remains unchanged until migration application, live persistence, provider-backed evaluation, and canary gates pass.

Task 9.0 is complete: ADR `docs/adr/0009-bounded-agent-runtime-rollout.md` records the architecture boundary, release floors, baseline evidence, staged modes, and configuration-only rollback to `legacy`.

### 9.1 Development goals: versioned agent contracts

The shared package now owns `agent-runtime-v1` schemas for runtime modes, decisions, tool definitions/requests/results, observations, response drafts, verification results, run state, step telemetry, safe diagnostics, and cost summaries. All IDs, strings, arrays, numbers, cost decimals, tool names, and JSON payloads are bounded. Inconsistent actions (for example, a tool action without a tool request) are rejected at the contract boundary. Chain-of-thought, provider payloads, secrets, and transcript bodies are not represented in these contracts.

### 9.2 Development goals: assistant runtime boundaries

The API assistant module now has small boundaries for domain errors/types, context budgets, model purposes, tool authorization, tool metadata, response validation, safe telemetry, and runtime execution. `AgentRuntimeService` is a compatibility facade over the existing LangGraph executor; it does not switch production traffic. `ToolAuthorizationService` checks channel, conversation state, and injected entitlement decisions, while tool handlers receive immutable execution context. Existing repositories, retrieval, usage, handoff, and controller services remain authoritative and are not duplicated.

### 9.3 Development goals: durable authority-labelled context

`AgentContextBuilderService` composes the existing encrypted `ConversationContextService` and `SalesStateService` into a bounded `agent-runtime-v1` envelope. It limits summary/turn content by token and turn budgets and labels sections as `untrusted_data` (conversation memory), `context_only` (customer/entity/policy context), or `authoritative` (platform safety constraints). This envelope is reference material for future agent nodes; it cannot establish current prices, availability, policies, URLs, account state, or action success. The existing durable summaries, sales state, retention, and tenant RLS boundaries remain authoritative.

### 9.4 Development goals: provider-neutral model gateway

`AgentModelGateway` wraps the existing classifier and grounded-generation provider interfaces behind purpose-based calls for planning, conversation, grounded composition, and repair. `AgentModelRoutingPolicy` reuses the current grounded route decision and provides bounded complexity routing for future planning. The gateway enforces maximum calls and per-call timeouts and returns purpose/route/call-number metadata for later usage correlation. It does not persist usage, bypass entitlements, authorize tools, or change provider configuration. Budget checks, circuit breakers, failover, and usage-ledger integration remain future runtime slices.

### 9.3-9.12 planned implementation

- **9.3 Context and memory**: Assemble encrypted summaries, bounded recent turns, verified entities, unresolved goals, confirmations, handoff/workflow state, language, and tenant policy within a token budget. Context never becomes business evidence.
- **9.4 Model gateway**: Add purpose-based provider adapters, model routing, retry/circuit-breaker behavior, failover, per-tenant budget checks, and exact usage correlation.
- **9.5 Conditional graph**: Add bounded `decide → authorize → execute → observe → compose → verify` routes with maximum tool iterations, calls, tokens, time, and cost.
- **9.6 Tool gateway**: Register typed read and mutation capabilities with risk, entitlement, channel, state, timeout, confirmation, and idempotency metadata. The model proposes; the backend authorizes.
- **9.7 Agent-compatible RAG**: Return exact, alternative, partial, not-found, conflict, and unavailable outcomes from tenant-filtered retrieval while preserving server-owned evidence and citations.
- **9.8 Natural response composition**: Let the agent write customer-facing social, clarification, factual, alternative, complaint, handoff, and multilingual replies. Deterministic validation remains authoritative; repair is limited to one attempt.
- **9.9 Cost telemetry**: Correlate every model/tool step to existing usage records, reconcile actual/estimated costs, retries, fallbacks, latency, embeddings, reranking, messaging, and projected infrastructure allocations without double counting.
- **9.10 Operations UI**: Add tenant runtime/tool/budget/quality controls under `(console)/dashboard` and sanitized platform AI operations/cost views under `(platform-console)/platform`, reusing existing BFF, shells, role guards, React Query and UI patterns.
- **9.11 Hardening**: Add RLS, least-privilege grants, append-only telemetry, prompt-injection isolation, cancellation, stale-run recovery, retention propagation, confirmation expiry, idempotency, rate limits, and provider-failure handling.
- **9.12 Evaluation and rollout**: Expand multilingual, broken-language, follow-up, RAG, handoff, action, injection, failure, cost and latency fixtures; run offline, provider-backed, shadow, canary and rollback acceptance before default activation.

### 9.9-9.10 telemetry and operations UI (implemented 2026-09-08)

`AgentRunTelemetry` provides a bounded, typed per-run step collector and cost summary. Each step carries the run correlation contract and separates actual, estimated, unavailable, and not-applicable costs while counting provider/tool calls; persistence remains with the existing usage ledger to avoid double counting. The tenant playground now includes an authenticated runtime status workspace through the existing `(console)` route and BFF, showing safe capabilities and limits while production traffic remains protected. Existing tenant usage/budget and `(platform-console)/platform` usage/cost workspaces remain authoritative for operations.

Focused verification: `npm.cmd run agent-telemetry:verify --workspace=apps/api` plus shared/API typechecks and `git diff --check`.

### 9.5-9.6 bounded runtime and tool gateway (implemented 2026-09-08)

The opt-in bounded graph executes `decide → authorize → execute → observe → compose → verify`, validates each state with `agent-runtime-v1`, limits tool iterations to three, and uses a 24-step recursion ceiling. `AgentToolGateway` registers versioned knowledge, catalog, comparison, and handoff capabilities and enforces channel, conversation-state, entitlement, confirmation-metadata, and write-idempotency checks before delegating to the existing domain `ToolRegistry`. No production channel is switched to the new graph yet.

Run `npm.cmd run bounded-agent-tools:verify --workspace=apps/api` to verify conditional transitions, bounded tool execution, typed results, authorization denial, metadata mismatch rejection, and write idempotency. Shared build, API typecheck, and `git diff --check` also pass for this slice.

### 9.7-9.8 retrieval resolution and response composition (implemented 2026-09-08)

Retrieval now has an agent-compatible resolution boundary that classifies results as `exact`, `alternative`, `partial`, `not_found`, `conflict`, or `unavailable`. It returns only bounded outcome metadata and server-owned evidence reference IDs; the existing tenant-filtered retrieval response remains authoritative. `AgentResponseComposer` uses the current grounded generation/validation pipeline for natural customer-facing wording, preserving deterministic evidence, citation, URL, numeric, product-card, language, and fallback checks with a single repair attempt.

Run `npm.cmd run agent-rag-resolution:verify --workspace=apps/api` to verify exact, alternative, not-found, conflict, and unavailable outcomes. This slice is compatibility-only and does not switch production channels to the new graph.

### 9.11-9.12 security, lifecycle and rollout (implemented 2026-09-08)

Migration `0069_agent_runtime_telemetry.sql` adds forced-RLS, append-only run/step metadata with retention fields, least-privilege grants, and bounded stale-run recovery. Runtime helpers isolate prompt-injection text, sanitize nested tool output, enforce confirmation expiry, expose cancellation checks, and generate idempotency keys. `evaluateAgentRollout` enforces fixture, quality, safety, recovery, latency, and cost floors and returns `legacy` whenever a gate fails. Full provider-backed, shadow, canary, retention, and lifecycle acceptance remains required before activation.

Focused verification: `npm.cmd run agent-security-rollout:verify --workspace=apps/api` plus `npm.cmd run agent-telemetry:verify --workspace=apps/api`, shared/API typechecks, and `git diff --check`.

Migration verification: `npm.cmd run agent-runtime-migration:verify --workspace=apps/api` checks the SQL contract, while `npm.cmd run agent-runtime-migration:live --workspace=apps/api` confirms migration `0069_agent_runtime_telemetry.sql`, both telemetry tables, forced RLS, tenant policies, append-only trigger, and least-privilege grants in PostgreSQL. Migration 0069 is applied in the development database; never edit an applied migration. The migration runner's global privilege reconciliation now includes the telemetry tables (runs INSERT/UPDATE, steps INSERT only), preventing shadow persistence failures. Telemetry persistence and shadow execution remain disabled until the non-mutating v2 runner is wired and evaluated.

The first shadow slice is now wired behind `AGENT_RUNTIME_SHADOW_ENABLED` and `AGENT_RUNTIME_SHADOW_SAMPLE_RATE`. It performs a sampled, non-customer-facing semantic decision probe, persists only bounded run/step telemetry, and records intent/action agreement with the authoritative runtime. It does not execute tools, request handoff, write sales state, or compose a customer reply. Keep the flag disabled until provider-backed shadow evaluation is configured. Focused check: `npm.cmd run agent-shadow:verify --workspace=apps/api`.

### 9.1-9.4 verification

Run `npm.cmd run agent-runtime-foundation:verify --workspace=apps/api` and `npm.cmd run agent-context-model:verify --workspace=apps/api`. They build shared/API code and verify contract parsing, invalid decision rejection, authority-labelled context budgeting, duplicate tool registration rejection, channel/state authorization, provider-purpose routing, timeout/call limits, and compatibility-facade execution. `npm.cmd run build --workspace=packages/shared`, `npm.cmd run typecheck --workspace=apps/api`, and `git diff --check` pass. Dashboard typecheck remains blocked by the pre-existing generated `.next/dev/types/link.d.ts` syntax error; no dashboard source changed in this slice. The pre-existing `agent-runtime:verify` remains a separate regression gate; it was not required to change this compatibility slice. No migration or secret was added.

### Module 9 engineering constraints

- Do not create a second RAG, usage ledger, handoff state machine, or channel-specific conversation path.
- Do not edit applied migrations; allocate the next migration number only after checking the migration ledger.
- Keep graph nodes orchestration-only, repositories SQL-only, provider adapters protocol-only, and controllers thin.
- Never persist hidden reasoning, raw provider responses, secrets, or unredacted private evidence in analytics.
- Keep the current runtime available as rollback until canary acceptance passes.

---

## 💯 Sign-Off & Progression Rule

To guarantee 100% stability during our **Vibe Coding** development:
1. We will work on **ONE MODULE AT A TIME**.
2. After implementing a module's features, we execute its **Verification & Testing Plan**.
3. Once all tests pass clean, we check off the module items and move to the next module!
