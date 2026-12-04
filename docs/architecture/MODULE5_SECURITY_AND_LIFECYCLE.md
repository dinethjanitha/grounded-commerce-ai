# Module 5 Security and Lifecycle Boundary

PostgreSQL is authoritative for every assignment, handoff, message, delivery, notification, and analytics projection. Redis, WebSockets, browser caches, and Qdrant cannot authorize or complete a Module 5 transition.

## Authorization matrix

| Surface | Owner/Admin | Agent | Viewer | Platform roles | Suspended/deactivated/revoked |
|---|---|---|---|---|---|
| Queue, eligibility, policy | Read/write | Read | Read | Denied | Denied immediately |
| Routing diagnostics/run | Read/run | Denied | Read diagnostics | Denied | Denied immediately |
| Inbox list/detail | Tenant detail | Owned/offered; eligible unassigned metadata only | Redacted metadata | Denied | Denied immediately |
| Transcript, notes, delivery | Authorized tenant detail | Current owned/offered work only | Denied | Denied | Denied immediately |
| Accept, claim, reply, snooze, transfer, resolve, Return to AI | Supervisor endpoint only; never agent impersonation | Current authoritative assignment only | Denied | Denied | Denied immediately |
| Supervisor operations | Explicit reason and operation ID | Denied | Denied | Denied | Denied immediately |
| Realtime and notifications | Authorized tenant scope | Inbox-equivalent redaction | Redacted read-only | Denied | Ticket denial/socket disconnect |
| Analytics | Tenant scope and health | Self-scoped | Cohort-suppressed read-only | Denied | Denied immediately |

Tenant ID, user ID, role, and refresh-session identity come from validated server authentication context. Browser fields cannot override them. Cross-tenant identifiers are concealed as not found. BFF routes forward requests but do not grant permissions.

## Data lifecycle matrix

| Data | Archive/reset | Conversation purge/deletion | Tenant deletion | Redis loss |
|---|---|---|---|---|
| Agent profiles and presence | Unchanged | Unchanged | Cascade | Heartbeats expire/rebuild |
| Queues and eligibility | Unchanged | Unchanged | Cascade | Unaffected |
| Handoffs, assignments, operation/replay ledgers | Retained until conversation retention | Cascade with conversation | Cascade | Unaffected |
| Transfer intents and handback memory | Retained until conversation retention | Cascade/removed with conversation | Cascade | Unaffected |
| Notes, tags links, messages, summaries, citations | Archive retains; reset starts a new conversation | Cascade with conversation; unused customer identity removed | Cascade | Context cache rebuilds |
| Delivery records and attempts | Retained until conversation retention | Cascade with message/conversation | Cascade | Retry worker uses PostgreSQL |
| Supervisor and operational history | Retained within configured policy | Cascade with conversation under privileged purge | Cascade | Unaffected |
| Realtime tickets, outbox, notifications | Retained only to their deadlines | Conversation-bound rows cascade; expired tickets/outbox purge boundedly | Cascade | Outbox republishes; clients reconcile |
| Analytics episodes | Recomputable while source exists | Cascade with handoff/conversation | Cascade | Unaffected |

Archive is not deletion. Reset archives the prior conversation and creates a new authoritative conversation. Deletion records a request and advances the retention deadline; the bounded `purge_expired_conversations` function deletes the conversation graph idempotently and returns only IDs for Redis cleanup. Derived analytics never survives source deletion.

## Recovery rules

- Expired offers release one reservation and requeue with bounded backoff.
- Inactive, non-agent, assignment-disabled, away/offline, or stale-heartbeat owners are released once and requeued while accepted human work remains AI-suppressed.
- Workload reconciliation derives counters from active reservation rows and repairs drift in bounded batches.
- Expired transfer intents are cancelled without reviving assignments.
- Human delivery claims recover stale processing, retry outside transactions, stop after five attempts, and expose terminal state without payload content.
- Realtime publication has bounded leases, ten attempts, terminal visibility, and authoritative reconnect reconciliation.
- Conversation purge, routing, lifecycle recovery, delivery, realtime, and analytics failures are isolated from the main API transaction path.

## Production deployment requirements

Local AES-256-GCM uses a dedicated conversation key and is not the production key-management design. Production release requires per-tenant envelope encryption backed by a managed KMS/HSM, versioned ciphertext keys, tested rotation and re-encryption, access audit, and break-glass procedures. It also requires encrypted backup/PITR with restore drills, worker/backlog/stale-lease alerts, capacity and failover testing, incident-response runbooks, retention/legal-hold review, and evidence that secret rotation and tenant deletion work in the deployed environment. These controls are requirements, not claims of completion in local acceptance.
