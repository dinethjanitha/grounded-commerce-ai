# Contributing

Thank you for checking out **AI Customer Service & Conversational Commerce SaaS**! Contributions, bug reports, security hardening suggestions, and documentation improvements are very welcome.

---

## Workspace Architecture

| Workspace | Stack | Purpose |
| --- | --- | --- |
| [`packages/shared`](packages/shared) | TypeScript, Zod, PostgreSQL SQL | Shared types, grounded contracts, env schemas, and versioned SQL migrations (`0000`–`0078`) |
| [`apps/api`](apps/api) | Node.js, Express, TypeScript, LangGraph | Core REST API, WebSocket real-time hub, agent orchestration, commerce, and Meta WhatsApp workers |
| [`apps/dashboard`](apps/dashboard) | Next.js 16, React 19, Tailwind CSS, TanStack Query | Multi-tenant admin dashboard, agent inbox, platform ops console, and Next.js BFF |
| [`apps/widget`](apps/widget) | TypeScript, Vite | Lightweight embeddable Shadow DOM web chat widget SDK |
| [`apps/rag-service`](apps/rag-service) | Python 3.12, FastAPI, Qdrant, Boto3 | Document ingestion, domain-aware chunking, embedding, hybrid retrieval, and cross-encoder reranking |

---

## Local Development Setup

### Prerequisites
- **Node.js 20+** and **npm 10+**
- **Docker & Docker Compose** (PostgreSQL 16, Qdrant, Redis 7, MinIO)
- **Python 3.12+** (if working directly on `apps/rag-service` outside Docker)

### Quick Setup
1. Copy the root environment template:
   ```bash
   cp .env.example .env
   ```
   Also copy the dashboard template if running dashboard scripts independently:
   ```bash
   cp apps/dashboard/.env.example apps/dashboard/.env.local
   ```
2. Install workspace dependencies:
   ```bash
   npm install
   ```
3. Start infrastructure containers (PostgreSQL, Qdrant, Redis, MinIO, RAG service):
   ```bash
   docker compose up -d
   ```
4. Build shared types and run database migrations:
   ```bash
   npm run build --workspace=packages/shared
   npm run db:migrate
   ```
5. Start development servers:
   ```bash
   npm run dev
   ```

---

## Engineering Conventions

- **Multi-Tenant Isolation First**: All tenant-scoped database queries in `apps/api` must execute inside tenant transaction context (`withTenantContext`) backed by PostgreSQL Row-Level Security (RLS). Never bypass RLS in application routes.
- **Immutable SQL Migrations**: Never modify previously applied SQL migration files under [`packages/shared/src/db/migrations`](packages/shared/src/db/migrations). Always add a new numbered migration (`0079_...`) for schema changes.
- **Strict Boundary Validation**: Validate all inbound payloads and environment variables with Zod schemas before business logic runs.
- **No Unbounded AI Generation**: Model outputs must respect server-validated grounded contracts (`packages/shared/src/types/grounded.ts`) and deterministic fallback rules.
- **Zero Secrets in Git**: Never commit `.env`, API keys, Meta webhook secrets, TOTP secrets, uploaded test media, or scratch scripts.

---

## Verification Before Opening a Pull Request

Run the applicable checks from the repository root:

```bash
# 1. Shared package build & environment schema check
npm run build --workspace=packages/shared
npm run env:verify

# 2. API typecheck & build
npm run typecheck --workspace=apps/api
npm run build --workspace=apps/api

# 3. Dashboard typecheck, lint, unit tests, and build
npm run typecheck --workspace=apps/dashboard
npm run lint --workspace=apps/dashboard
npm run test --workspace=apps/dashboard
npm run build --workspace=apps/dashboard

# 4. Embeddable widget verification (typecheck, Vitest, bundle size report)
npm run verify --workspace=apps/widget

# 5. Python RAG service unit tests (inside apps/rag-service or Docker target=test)
pytest apps/rag-service

# 6. Whitespace & diff sanity
git diff --check
```

If you modify API assistant routing, grounding, or module security contracts, also run the offline verification scripts under `apps/api/scripts/verify-*.cjs` (with `LANGSMITH_TRACING=false` if offline).

---

## Submitting Changes

1. Fork the repository and create a descriptive feature branch (`fix/...`, `feat/...`, `docs/...`).
2. Keep pull requests focused and include clear notes on what changed and which checks you ran.
3. Reference related issues or architectural docs ([`docs/architecture/`](docs/architecture), [`docs/adr/`](docs/adr)) when proposing design changes.
