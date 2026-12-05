# Engineering Case Study: Multi-Tenant AI Customer Support & Conversational Commerce Platform

- **Author:** Dineth Janitha
- **Repository:** [dinethjanitha/grounded-commerce-ai](https://github.com/dinethjanitha/grounded-commerce-ai)
- **Stack:** TypeScript, Node.js (Express, WebSockets, LangGraph), Next.js 16 (React 19, Tailwind CSS 4, TanStack Query), Python 3.12 (FastAPI), PostgreSQL 16 (RLS, 80 migrations), Redis 7, Qdrant, MinIO/S3

---

## 1. Executive Summary

Most AI support demos break down quickly when moved into real commercial environments: single-prompt wrappers hallucinate prices and stock levels, naive SQL filters leak tenant data, mixed-language queries (*English + Sinhala / Tamil / Singlish / Tanglish*) confuse keyword search, and webhook bursts cause race conditions or connection-pool exhaustion.

I designed and built this monorepo as a **production-oriented, multi-tenant SaaS platform** covering the full stack from **PostgreSQL Row-Level Security (RLS)** and **hybrid RAG ingestion/reranking** up to **bounded agent orchestration**, **WhatsApp & Web conversational commerce**, **live human takeover**, and a **Next.js 16 operational dashboard**.

---

## 2. Core Engineering Challenges & Solutions

### Challenge 1: Eliminating Cross-Tenant Data Leaks & Privilege Escalation
**Problem:** Relying solely on `WHERE tenant_id = $1` in application services leaves the platform exposed to developer omissions, shared BFF misconfigurations, and privilege mixing between tenant operators and platform administrators.

**Implementation:**
- **Database-Enforced Isolation:** Separated administrative migration credentials (`MIGRATION_DATABASE_URL`) from the non-superuser runtime API role (`DATABASE_URL`), backed by 80 sequential SQL migrations (`0000`–`0078`) with PostgreSQL Row-Level Security (RLS) policies on tenant-scoped tables.
- **Immutable Audit & State Guards:** Applied PostgreSQL triggers preventing mutation of historical operational logs, human delivery attempt records, and supervisor audit trails ([Module 5 Security & Lifecycle Matrix](docs/architecture/MODULE5_SECURITY_AND_LIFECYCLE.md)).
- **Separate Auth & MFA Planes:** Isolated tenant JWT issuers/audiences (`JWT_SECRET`) from platform administrator JWTs (`PLATFORM_JWT_SECRET`), added TOTP MFA (`apps/api/src/security/totp.ts`), refresh-session `jti` revocation checks, and fail-fast startup validation with Zod (`packages/shared/src/env/env.ts`).

---

### Challenge 2: Preventing AI Hallucinations on Pricing, Stock & Product Cards
**Problem:** Letting an LLM freely generate JSON `product_cards`, prices, or availability leads to invented SKUs, wrong totals, and broken customer trust.

**Implementation:**
- **Server-Owned Grounded Contracts:** Defined strict response schemas and validation rules in [`packages/shared/src/types/grounded.ts`](packages/shared/src/types/grounded.ts) and [`apps/api/src/modules/generation/generation.validation.ts`](apps/api/src/modules/generation/generation.validation.ts). Model-fabricated `product_cards` are rejected (`MODEL_PRODUCT_CARDS_REJECTED`), while authoritative cards are attached strictly from verified catalog retrieval records.
- **Deterministic Ambiguity & Collection Handling:** Implemented plural-vs-singular collection matching (`collectionMatches`), SKU conflict checks across candidate sets before truncation, and non-plural false-positive filtering in [`apps/api/src/modules/assistant/intent-router.ts`](apps/api/src/modules/assistant/intent-router.ts) so queries like *"what this headset can do"* aren't misrouted as catalog collection requests.
- **Dedicated Retrieval Plane (`apps/rag-service`):** Built a Python 3.12 FastAPI service handling domain-aware chunking (CSV product catalogs, FAQs, PDF/DOCX documents), asynchronous ingestion workers (`catalog_worker`, `faq_worker`, `document_worker`, `index_worker`), Qdrant tenant-filtered vector indexing, Voyage embeddings, and cross-encoder reranking.

---

### Challenge 3: Safely Adopting Agentic Workflows Without Breaking Production
**Problem:** Unbounded agent loops risk runaway token spend, unpredictable tool side effects, and difficult debugging in live customer support channels.

**Implementation ([ADR 0009](docs/adr/0009-bounded-agent-runtime-rollout.md)):**
- **Bounded Graph Execution:** Replaced open-ended loops with a bounded LangGraph runtime limited to **3 tool iterations** and **24 graph steps**, delegating only to allowlisted domain services.
- **Shadow & Canary Rollout:** Built independent `AGENT_RUNTIME` (`legacy` | `langgraph`) and `AGENT_RUNTIME_SHADOW_ENABLED` modes so candidate agent paths can execute against sampled traffic with telemetry tracking and instant config-level rollback—without risking customer-facing SLA regressions or persisting raw prompts/secrets in telemetry.
- **Cost & Token Governance:** Integrated per-interaction usage tracking and reservation accounting alongside tiered model routing (`primary` / `complex` / `fallback` via OpenRouter).

---

### Challenge 4: Asynchronous Concurrency in WhatsApp Media & Conversational Commerce
**Problem:** Holding PostgreSQL transactions open while fetching WhatsApp media from Meta Graph API, running OCR/vision inference, searching vectors, and generating replies starves connection pools and risks duplicate webhook processing or stock overselling.

**Implementation:**
- **Short-Transaction Worker Pattern:** In [`apps/api/src/modules/integrations/whatsapp/media-processor.worker.ts`](apps/api/src/modules/integrations/whatsapp/media-processor.worker.ts), jobs are leased and committed in short `withTenantContext` transactions, external Meta/OpenRouter/RAG calls run cleanly outside DB locks, and results/retries (`attempts < 3` with exponential backoff) are persisted in focused write transactions.
- **Clean Assistant-Message Persistence:** Added `ConversationService.recordAssistantMessage` so system/vision outcomes (such as bank-slip verification confirmations) write directly as `role='assistant'` and enqueue `whatsapp_outbound_deliveries` without re-triggering the conversational orchestrator.
- **Atomic Checkout & Catalog Sync:** Threaded PostgreSQL transaction handles (`existingSql`) through [`apps/api/src/modules/commerce/conversational-checkout.service.ts`](apps/api/src/modules/commerce/conversational-checkout.service.ts) and [`commerce-order.service.ts`](apps/api/src/modules/commerce/commerce-order.service.ts) so order creation, bank account lookup, and inventory decrement are atomic—while manual product CRUD operations enqueue `knowledge_jobs` so vector search stays synchronized.
- **SSRF & Secret Rotation Defenses:** Hardened [`apps/api/src/security/ssrf-filter.ts`](apps/api/src/security/ssrf-filter.ts) with manual redirect handling (`max 3 hops`) and target IP revalidation, alongside dual-secret Meta webhook HMAC verification (`WHATSAPP_APP_SECRET` + expiring previous secret).

---

### Challenge 5: Multilingual Support & Omnichannel Human Handover
**Problem:** Regional commerce customers frequently code-switch between **English**, **Sinhala**, **Tamil**, **Singlish**, and **Tanglish**, and complex edge cases require smooth escalation to human agents without losing context or creating duplicate replies.

**Implementation:**
- **Colloquial Intent & Reference Resolution:** Built intent routing and pronoun-binding (`intent-router.ts`) validated against a 60-fixture offline quality suite (`verify-chatbot-quality.cjs`) and semantic routing benchmark (`verify-semantic-routing.cjs`).
- **Transactional Human Takeover & Realtime Hub:** Modeled queue routing, agent availability, assignment acceptance, snooze/transfer/resolve, and handback-to-AI state transitions in PostgreSQL (`apps/api/src/modules/operations/`), fanned out over WebSockets (`RealtimeHub`) via a durable transactional outbox worker (`RealtimeOutboxWorker`).
- **Embeddable Shadow DOM Widget (`apps/widget`):** Built a zero-framework-conflict Shadow DOM client SDK compiled with Vite (~31 KB raw / ~9.3 KB gzip) alongside a full Next.js 16 + React 19 management console (`apps/dashboard`, 118 built routes).

---

## 3. Architecture & Quality Evidence (Repository State)

Rather than relying on synthetic vanity numbers, quality is continuously enforced through executable checks wired into [GitHub Actions CI](.github/workflows/ci.yml):

- **Data Model & Security Migrations:** 80 PostgreSQL migrations (`0000`–`0078`) with automated static and RLS isolation verifiers (`verify-rls.cjs`, `verify-auth-rls.cjs`, `verify-module5-11.cjs`).
- **Frontend Verification (`apps/dashboard`):** Next.js 16 typegen + `tsc --noEmit`, ESLint (0 warnings/errors), **32 Vitest suites (80 unit/component tests)**, and clean production build across 118 routes.
- **Widget & Shared Packages:** Vite build & bundle-size reporter (`30.97 kB` raw, `9.29 kB` gzip; 3 Vitest tests), plus strict Zod environment validation (`verify-env.cjs`).
- **API Contract & Agent Suites:** 23 offline deterministic contract, routing, multilingual quality, bounded tool/runtime, shadow evaluation, WhatsApp, and platform overview verification scripts (`apps/api/scripts/verify-*.cjs`).
- **Python RAG Service:** FastAPI + `pytest` unit test coverage (`apps/rag-service/tests/`) covering chunking, document parsing, FAQ/catalog workers, embeddings, reranking, vector indexing, and retrieval endpoints.

---

## 4. Engineering Competencies Demonstrated

| Domain | Concrete Skills Shown in This Codebase |
| --- | --- |
| **Backend & Distributed Systems** | Node.js / Express / TypeScript monorepo design, WebSocket outbox streaming, short-transaction worker queues, idempotent webhook ingestion, graceful degradation |
| **AI & Agentic Engineering** | Hybrid RAG (FastAPI + Qdrant + Voyage embeddings/reranking), strict server-enforced grounding contracts, bounded LangGraph orchestration, shadow evaluation & automated rollback |
| **Database & Multi-Tenancy** | PostgreSQL 16 Row-Level Security, least-privilege dual DB roles, immutable audit triggers, atomic checkout transactions, Redis caching & rate limiting |
| **Application Security** | SSRF redirect/IP filtering, AES-256-GCM secret/conversation encryption, TOTP 2FA, separate tenant/platform JWT planes, Next.js CSP hardening, Meta HMAC rotation |
| **Frontend & SDK Engineering** | Next.js 16 App Router BFF, React 19 state patterns, TanStack Query/Table, Tailwind CSS 4, Vitest + React Testing Library, isolated Shadow DOM browser SDK |
| **DevOps & Open-Source Hygiene** | Docker Compose multi-service topology, GitHub Actions CI across Node & Python workspaces, Zod startup config fail-fast, ADRs & contributor documentation |
