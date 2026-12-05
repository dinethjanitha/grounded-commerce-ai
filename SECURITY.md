# Security Policy

## Reporting a Vulnerability

We take security vulnerabilities seriously—especially issues affecting multi-tenant PostgreSQL Row-Level Security (RLS), authentication/MFA, webhook verification, SSRF protections, or secret handling.

**Please do not report security vulnerabilities through public GitHub issues.**

Instead, please report them privately through either of these channels:

1. **GitHub Private Security Advisories** *(Recommended)*:
   Open a draft advisory at https://github.com/dinethjanitha/grounded-commerce-ai/security/advisories/new
2. **Email**:
   Send an email to **djanithak@gmail.com** with `[SECURITY]` in the subject line.

Please include:
- A clear description of the vulnerability and affected component/file paths
- Steps to reproduce or a minimal proof of concept
- Potential security impact (e.g., cross-tenant data access, auth bypass, SSRF, XSS, RCE)

We aim to acknowledge reports within **48–72 hours** and keep you updated as a fix is validated and released.

---

## Security Architecture Highlights

This platform enforces defense-in-depth across its multi-tenant boundary:

- **Database Isolation**: Dedicated non-superuser database runtime role (`DATABASE_URL`) separated from administrative migration tooling (`MIGRATION_DATABASE_URL`), combined with PostgreSQL RLS policies across tenant-scoped tables and immutable operational audit triggers.
- **SSRF Protection**: Outbound external media fetches validate resolved IPs and manually revalidate HTTP redirect targets (`apps/api/src/security/ssrf-filter.ts`).
- **Secret & Conversation Encryption**: AES-256-GCM encryption for stored tenant integration credentials (`secret-encryption.ts`) and optional message encryption (`CONVERSATION_ENCRYPTION_KEY`), plus TOTP 2FA support (`totp.ts`) and dual-secret Meta webhook HMAC signature verification with rotation windows.
- **Session & Role Controls**: Separate JWT issuers/audiences/secrets for tenant users vs. platform administrators, refresh token rotation/revocation checks (`sessionJti`), and strict RBAC guards.

---

## Disclosure & Hygiene Rules for Contributors

- Replace every example secret in `.env.example` before deploying anywhere publicly reachable.
- Never commit `.env` files, database dumps, private keys, or live webhook payloads.
- Do not bypass `withTenantContext` or downgrade CSP/CORS headers in [`apps/dashboard/next.config.ts`](apps/dashboard/next.config.ts) or [`apps/api/src/app.ts`](apps/api/src/app.ts).
