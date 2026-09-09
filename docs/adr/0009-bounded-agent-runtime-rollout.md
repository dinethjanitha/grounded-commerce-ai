# ADR 0009: Bounded agent runtime rollout

Status: Accepted for staged rollout (2026-09-08)

## Decision

The existing `legacy|langgraph` assistant path remains the production authority while the `agent_v2_shadow`, `agent_v2_canary`, and `agent_v2` modes are evaluated behind explicit gates. The model may classify, propose an allowlisted tool, and compose wording; the platform remains authoritative for tenant isolation, authorization, evidence, tool execution, handoff state, quotas, budgets, auditing, retention, and rollback.

The new graph is bounded to three tool iterations and 24 graph steps. Tool execution delegates to existing domain services. Retrieval evidence is server-owned and response validation remains deterministic. No hidden reasoning, raw provider payloads, secrets, or transcript content is persisted in telemetry.

## Rollback

Any failed evaluation gate, provider outage, safety violation, cost/latency breach, or telemetry inconsistency selects `legacy`. Canary activation must be reversible through configuration without a migration rollback or data rewrite.

## Baseline and release evidence

| Signal | Current evidence | Release requirement |
| --- | --- | --- |
| Semantic routing | Existing offline/live routing suites pass | ≥95% routing accuracy on ≥50 fixtures |
| Grounding/citations | Existing grounded and quality suites | ≥95% grounded accuracy; 100% citation validity |
| Safety | Deterministic response/tool validators and security verifier | 100% safety pass rate |
| Multilingual | Existing Sinhala/Tamil/Singlish routing and quality fixtures | ≥90% language-quality pass rate |
| Provider recovery | Retry/circuit-breaker and rollout verifier | ≥95% recovery success |
| Latency/cost | Must be measured during shadow run; no value is assumed | ≤15s average latency; non-negative reconciled cost |

## Consequences

This is an incremental replacement, not a second conversation stack. Production channels can continue operating while telemetry, retention, provider-backed evaluation, shadow traffic, and canary evidence are collected.
