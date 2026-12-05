# Admin Dashboard & Platform Console (`@ai-saas/dashboard`)

Next.js 16 (App Router) + React 19 + Tailwind CSS 4 + TanStack Query UI and Backend-for-Frontend (BFF) layer for tenant operators, live human support agents, and platform superadmins.

- **Default Port:** `3000`
- **Build Target:** `output: 'standalone'` with `typedRoutes: true` ([`next.config.ts`](next.config.ts))

---

## Route Groups

- **Auth & Onboarding (`src/app/(auth)/`):** `/login`, `/register`, `/verify-email`, `/mfa`, `/accept-invitation`, `/forgot-password`, `/reset-password`.
- **Tenant Console (`src/app/(console)/dashboard/`):**
  - `/dashboard` — Conversation metrics, AI containment rate, channel mix, recent chats, and live security score
  - `/dashboard/inbox` & `/dashboard/queues` — Real-time WebSocket inbox, human takeover, assignments & queue management
  - `/dashboard/knowledge` & `/dashboard/orders` — Product catalog CRUD, FAQ/document ingestion, orders, and bank-slip review
  - `/dashboard/whatsapp`, `/dashboard/playground`, `/dashboard/handoff-policy`, `/dashboard/analytics`
  - `/dashboard/company`, `/dashboard/team`, `/dashboard/api-keys`, `/dashboard/security`
- **Platform Console (`src/app/(platform-auth)/` & `src/app/(platform-console)/platform/`):** Superadmin activation/MFA recovery, tenant directory & lifecycle controls (`/platform/tenants/[tenantId]`), plans, audit logs, security incidents, and failure inspection (`/platform/failures`).

---

## Environment Configuration

Copy the dashboard template before starting the app standalone:

```bash
cp apps/dashboard/.env.example apps/dashboard/.env.local
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `API_INTERNAL_URL` | `http://127.0.0.1:4000` | Upstream Express API URL for Next.js BFF calls |
| `OBJECT_STORAGE_PUBLIC_ORIGIN` | `http://127.0.0.1:9000` | Allowed MinIO/S3 origin added to CSP `connect-src` |
| `REALTIME_PUBLIC_ORIGIN` | `http://127.0.0.1:4000` | WebSocket origin (`ws:`/`wss:`) added to CSP `connect-src` |
| `NEXT_PUBLIC_APP_NAME` | `AI SaaS Console` | Console display title |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | *(empty)* | Optional Google OAuth Web Client ID |

Content Security Policy headers are enforced dynamically in [`next.config.ts`](next.config.ts).

---

## Development & Verification

```bash
npm run dev --workspace=apps/dashboard

# Typegen + TypeScript check
npm run typecheck --workspace=apps/dashboard

# ESLint
npm run lint --workspace=apps/dashboard

# Vitest unit & component tests (32 suites, 80 tests)
npm run test --workspace=apps/dashboard
# On memory-constrained Windows machines:
npx --workspace=apps/dashboard vitest run --maxWorkers=1

# Production build (118 routes)
npm run build --workspace=apps/dashboard
```

Playwright end-to-end suites (`test:e2e`, `test:widget-browser`) are available once the API, database, and dashboard servers are running.

