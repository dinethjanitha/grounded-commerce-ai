# Control Plane API (`@ai-saas/api`)

Express + TypeScript + LangGraph backend powering authentication, multi-tenant PostgreSQL Row-Level Security (RLS), RAG orchestration, conversational commerce, Meta WhatsApp Cloud API webhooks, and WebSocket live operations.

- **Default Port:** `4000` (`PORT` in `.env`)
- **Health Endpoint:** `GET /health`
- **Entrypoints:** [`src/main.ts`](src/main.ts) (server + worker lifecycle) and [`src/app.ts`](src/app.ts) (Express middleware & router mounts)

---

## Mounted API Surfaces

| Mount Path | Router Module | Responsibility |
| --- | --- | --- |
| `/api/v1/auth` | `auth`, `account` | Login, signup, Google OAuth, TOTP MFA, password reset, email verification |
| `/api/v1/tenant` | `tenant`, `operations` | Tenant workspace config, dashboard overview, queues, handoff policies, agent inbox & assignments |
| `/api/v1/tenant/conversations` | `conversations` | Playground/operator chat turns, AI orchestration, streaming & history |
| `/api/v1/tenant/commerce` | `commerce` | Product catalog CRUD, order management, bank accounts, payment slip review & media uploads (`10mb` limit) |
| `/api/v1/tenant/widget-installations` | `widget` | Widget key management, allowed origins, styling themes & lead-capture config |
| `/api/v1/public/widget` | `widget` | Public Shadow DOM widget bootstrap config, sessions, event cursor polling & lead capture |
| `/api/v1/integrations/whatsapp` | `integrations/whatsapp` | Meta Cloud API verification, HMAC-signed inbound webhooks (with secret rotation window) |
| `/api/v1/platform` | `platform` | Superadmin console: tenant lifecycle, plans, trials, audit logs, security incidents & failure inspection |
| `/api/v1/public/media` | `tenant/public-media` | Publicly served uploaded/mirrored product media assets |

---

## Background Workers

Started and gracefully drained by [`src/main.ts`](src/main.ts):

- **`MediaProcessorWorker`** (`src/modules/integrations/whatsapp/media-processor.worker.ts`): Processes inbound WhatsApp images, voice notes, and bank slips using short PostgreSQL transactions (`withTenantContext`) outside Meta/OpenRouter/RAG calls, with exponential backoff retries (`attempts < 3`).
- **`RoutingWorker`** & **`Module5LifecycleWorker`**: Evaluates eligible human agents, enforces queue assignments, and reconciles active conversation counts.
- **`RealtimeOutboxWorker`** & **`RealtimeHub`**: Broadcasts transactional operational events over WebSockets.
- **`EmailDeliveryWorker`**: Delivers queued messages from `email_outbox` when Resend is configured.
- **`ConversationPurgeWorker`**: Enforces configurable tenant retention policies (`CONVERSATION_RETENTION_DAYS`).

---

## Security & Multi-Tenant Design

- **Non-Superuser DB Role Check:** Startup runs `assertDatabaseRoleIsRlsSafe()` so the API aborts immediately if connected as a PostgreSQL superuser or `BYPASSRLS` role.
- **SSRF Filter (`src/security/ssrf-filter.ts`):** Validates resolved hosts against private IP ranges and uses `redirect: 'manual'` (up to 3 hops) revalidating every `Location` target before mirroring external product images.
- **Encryption & MFA (`src/security/secret-encryption.ts`, `totp.ts`):** AES-256-GCM encryption for stored credentials and optional conversation messages plus TOTP 2FA.
- **Bounded Agent Runtime (`src/modules/assistant/`):** `legacy`, `langgraph`, `agent_v2_shadow`, and `agent_v2_canary` modes governed by [ADR 0009](../../docs/adr/0009-bounded-agent-runtime-rollout.md) and verified against [`packages/shared/src/types/grounded.ts`](../../packages/shared/src/types/grounded.ts).

---

## Commands & Verification

```bash
# Build shared workspace first
npm run build --workspace=packages/shared

# Typecheck & compile TypeScript
npm run typecheck --workspace=apps/api
npm run build --workspace=apps/api

# Run dev server with file watching
npm run dev:api
```

Offline contract, quality, routing, and module security checks (set `LANGSMITH_TRACING=false` when offline):

```bash
node apps/api/scripts/verify-grounded-contract.cjs
node apps/api/scripts/verify-chatbot-quality.cjs
node apps/api/scripts/verify-semantic-routing.cjs
node apps/api/scripts/verify-agent-runtime-foundation.cjs
node apps/api/scripts/verify-agent-security-rollout.cjs
node apps/api/scripts/verify-module5-11.cjs
```

