# Multi-Tenant AI Customer Service & Conversational Commerce SaaS

> An open-source, production-oriented monorepo for multi-tenant AI customer support, grounded RAG retrieval, WhatsApp & web conversational commerce, and human-agent handoff operations.

[![CI](https://github.com/dinethjanitha/pchatbot/actions/workflows/ci.yml/badge.svg)](https://github.com/dinethjanitha/pchatbot/actions/workflows/ci.yml)
[![License: MIT](https://github.com/dinethjanitha/pchatbot/blob/main/LICENSE)](LICENSE)

---

## Overview

Built as a full-stack distributed TypeScript + Python platform, this project bridges automated LLM customer engagement with strict transactional integrity:

- **Zero-Trust Multi-Tenancy**: Dedicated non-superuser PostgreSQL runtime role (`DATABASE_URL`), Row-Level Security (RLS) across tenant-scoped tables, per-tenant Qdrant vector filtering, and separate tenant vs. platform admin JWT/MFA planes.
- **Grounded RAG & Anti-Hallucination Contracts**: Python FastAPI retrieval service combining domain-aware chunking (CSV catalogs, FAQs, PDFs/DOCX), vector search, and cross-encoder reranking—enforced by deterministic TypeScript schema validation (`packages/shared/src/types/grounded.ts`) so models cannot fabricate product cards or prices.
- **Bounded Agent Runtime & Shadow Rollout**: Staged LangGraph runtime (`legacy` / `langgraph` / `agent_v2_shadow` / `agent_v2_canary`) capped at 3 tool iterations and 24 graph steps ([ADR 0009](docs/adr/0009-bounded-agent-runtime-rollout.md)), with automatic rollback to deterministic safe fallbacks.
- **Multilingual & Colloquial Routing**: Native handling for **English**, **Sinhala**, **Tamil**, **Singlish**, and **Tanglish** queries with pronoun resolution and collection-vs-product disambiguation.
- **Omnichannel Conversational Commerce**:
  - **Web Sales Widget**: Embeddable Shadow DOM TypeScript SDK (~31 KB raw / ~9.3 KB gzip) with live streaming and rich product cards.
  - **Meta WhatsApp Cloud API**: HMAC-signed webhooks (with secret rotation window), durable outbound delivery queues, inbound audio/image/bank-slip worker, vision cross-verification, and transactional order checkout with atomic stock decrement.
- **Human Agent Operations & Realtime Hub**: Priority queue routing, SLA lifecycle worker, WebSocket real-time inbox updates backed by transactional outbox tables, and immutable operational audit logs.

---

## System Architecture

```mermaid
flowchart LR
    Widget["Web Chat Widget\n(Shadow DOM SDK)"] --> API
    WA["Meta WhatsApp\nCloud API"] --> API
    Dash["Next.js 16 Dashboard\n& Platform Console (BFF)"] --> API

    subgraph Core["Node.js / TypeScript Control Plane (apps/api)"]
        API["Express REST + WS Hub"]
        Agent["Intent Router & Bounded\nLangGraph Runtime"]
        Commerce["Commerce, Orders &\nBank-Slip Verification"]
        Workers["Async Workers\n(WhatsApp Media, Outbox, SLA)"]
    end

    subgraph RAG["Python Retrieval Plane (apps/rag-service)"]
        FastAPI["FastAPI Service &\nIngestion Workers"]
    end

    Core --> PG[("PostgreSQL 16\n(80 Migrations + RLS)")]
    Core --> Redis[("Redis 7\n(Cache & Rate Limits)")]
    Core --> FastAPI
    FastAPI --> Qdrant[("Qdrant\n(Tenant Vectors)")]
    FastAPI --> MinIO[("MinIO / S3\n(Documents & Media)")]
```

---

## Monorepo Structure

| Package / App | Stack | Key Responsibilities |
| --- | --- | --- |
| [`apps/api`](apps/api) | Node.js 20, Express, TypeScript, LangGraph | Auth, RBAC, MFA/TOTP, RAG orchestration, grounded generation, commerce/orders, WhatsApp webhooks/workers, WebSocket realtime hub |
| [`apps/dashboard`](apps/dashboard) | Next.js 16, React 19, Tailwind CSS 4, TanStack Query | Multi-tenant admin dashboard, knowledge/product CRUD, order & slip review UI, live agent inbox, platform admin console |
| [`apps/widget`](apps/widget) | TypeScript, Vite | Lightweight embeddable customer chat & product-card widget (`Shadow DOM`) |
| [`apps/rag-service`](apps/rag-service) | Python 3.12, FastAPI, Pydantic, Qdrant, `pypdf`, `boto3` | Asynchronous document/catalog/FAQ ingestion workers, chunking preview, embedding generation, hybrid retrieval & reranking |
| [`packages/shared`](packages/shared) | TypeScript, Zod, `postgres` | Shared types, grounded contracts, Zod environment validator, Qdrant verification, and 80 SQL migrations (`0000`–`0078`) |

### Documentation Index

- **[Portfolio Case Study](PORTFOLIO_CASE_STUDY.md)** — Deep dive into architectural problems, database concurrency/RLS design, AI guardrails, and security engineering.
- **[ADR 0009: Bounded Agent Runtime Rollout](docs/adr/0009-bounded-agent-runtime-rollout.md)** — Staged shadow/canary agent rollout gates and rollback guarantees.
- **[System Architecture & Roadmap](docs/architecture/SYSTEM_ARCHITECTURE_AND_ROADMAP.md)** — High-level technical design and delivery stages.
- **[Module 5 Security & Lifecycle Matrix](docs/architecture/MODULE5_SECURITY_AND_LIFECYCLE.md)** — Human agent authorization and data retention matrix.
- **[Contributing Guide](CONTRIBUTING.md)** & **[Security Policy](SECURITY.md)** — Development workflow, test gates, and private vulnerability disclosure.

---

## Quick Start (Local Development)

### Prerequisites

- **Node.js 20+** and **npm 10+**
- **Docker** and **Docker Compose** (PostgreSQL 16, Qdrant v1.18, Redis 7, MinIO, RAG service)
- **Python 3.12+** (optional, if running `apps/rag-service` unit tests natively outside Docker)

### 1. Clone & Install

```bash
git clone https://github.com/dinethjanitha/pchatbot.git
cd pchatbot
npm install
```

### 2. Configure Environment

Copy the root and dashboard templates and replace placeholder secrets before public deployment:

```bash
cp .env.example .env
cp apps/dashboard/.env.example apps/dashboard/.env.local
```

> Never commit `.env` or real API keys (`OPENROUTER_API_KEY`, `VOYAGE_API_KEY`, `WHATSAPP_APP_SECRET`, JWT/encryption secrets).

### 3. Start Infrastructure & Migrate Database

```bash
docker compose up -d
npm run build --workspace=packages/shared
npm run db:migrate
```

- `DATABASE_URL` uses a restricted non-superuser PostgreSQL application role (`ai_saas_app`) bound by RLS policies.
- `MIGRATION_DATABASE_URL` is used strictly by schema migration tooling.

### 4. Bootstrap Platform Superadmin (Optional)

There is intentionally no public superadmin registration endpoint. Create the initial platform operator from a trusted terminal:

```bash
PLATFORM_ADMIN_PASSWORD="use-a-strong-secret" npm run platform-admin:bootstrap -- --email=admin@example.com --name="Platform Admin"
```

### 5. Run Services

```bash
npm run dev
```

Or build and start individual workspaces (`apps/api` on `:4000`, `apps/dashboard` on `:3000`, `apps/rag-service` on `:8000`).

---

## Verification & Quality Gates

The repository includes unit tests, Next.js lint/typegen checks, widget bundle checks, Python `pytest` suites, and deterministic API contract verification scripts.

```bash
# Shared package & Zod environment validation
npm run build --workspace=packages/shared
npm run env:verify

# API TypeScript check & build
npm run typecheck --workspace=apps/api
npm run build --workspace=apps/api

# Dashboard typecheck, ESLint, Vitest (32 files / 80 tests), and production build
npm run typecheck --workspace=apps/dashboard
npm run lint --workspace=apps/dashboard
npm run test --workspace=apps/dashboard
npm run build --workspace=apps/dashboard

# Embeddable widget verification (typecheck, Vitest, bundle size report)
npm run verify --workspace=apps/widget

# Python RAG service tests (local Python 3.12+ or Docker test target)
pytest apps/rag-service
# or via Docker:
npm run verify:module3.1
```

Offline API contract & agent verification suites (set `LANGSMITH_TRACING=false` when running without external network access):

```bash
node apps/api/scripts/verify-grounded-contract.cjs
node apps/api/scripts/verify-chatbot-quality.cjs
node apps/api/scripts/verify-semantic-routing.cjs
node apps/api/scripts/verify-agent-runtime-foundation.cjs
node apps/api/scripts/verify-agent-security-rollout.cjs
node apps/api/scripts/verify-module5-11.cjs
```

Full live-infrastructure suites (`db:verify-rls`, `db:verify-auth-rls`, `qdrant:verify`, `redis:verify`, and `verify:module*` scripts) are documented in [the Development & Testing Guide](docs/planning/DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md).

---

## Security & Privacy Highlights

- **PostgreSQL Row-Level Security + Dual Roles**: Tenant isolation is enforced at the database layer via `withTenantContext` and RLS policies rather than trusting controller filters alone.
- **SSRF Defense**: External product image mirroring validates resolved hosts against private IP ranges and revalidates redirect targets (`redirect: 'manual'`, up to 3 hops) in [`apps/api/src/security/ssrf-filter.ts`](apps/api/src/security/ssrf-filter.ts).
- **Short DB Transaction Discipline**: Background media workers separate network downloads, OpenRouter vision/audio inference, and vector lookups from short PostgreSQL transactions so external latency never exhausts the DB connection pool.
- **CSP, RBAC & Secret Encryption**: Next.js Content Security Policy headers, AES-256-GCM integration/message encryption, TOTP 2FA, and strict role checks (`owner`/`admin` vs `agent` vs `platform_admin`).

For responsible disclosure instructions, see [SECURITY.md](SECURITY.md).

---

## Contributing & License

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

This project is open-sourced under the **[MIT License](LICENSE)** — Copyright (c) 2026 Dineth Janitha.
