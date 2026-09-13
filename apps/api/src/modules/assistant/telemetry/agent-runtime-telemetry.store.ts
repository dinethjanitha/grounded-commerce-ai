import { withTenantContext } from '@ai-saas/shared';
import type { AgentRunTelemetryInput } from './agent-run-telemetry.js';
import type { AgentStepTelemetry } from '@ai-saas/shared';

/** SQL-only persistence adapter for the append-only agent telemetry tables. */
export class AgentRuntimeTelemetryStore {
  async start(run: AgentRunTelemetryInput & { retentionExpiresAt: Date }) {
    return withTenantContext(run.tenantId, async (sql: any) => {
      const [row] = await sql`INSERT INTO agent_runtime_runs (tenant_id,run_id,conversation_id,operation_id,request_id,mode,retention_expires_at) VALUES (${run.tenantId},${run.runId},${run.conversationId},${run.operationId},${run.requestId.slice(0,200)},${run.mode},${run.retentionExpiresAt}) ON CONFLICT (tenant_id,run_id) DO NOTHING RETURNING run_id`;
      return row?.run_id || run.runId;
    });
  }

  async appendStep(tenantId: string, step: AgentStepTelemetry, retentionExpiresAt: Date) {
    return withTenantContext(tenantId, async (sql: any) => {
      await sql`INSERT INTO agent_runtime_steps (tenant_id,run_id,step_id,step_number,kind,status,provider,model,purpose,prompt_tokens,completion_tokens,total_tokens,cost_usd,cost_status,latency_ms,error_code,retention_expires_at) VALUES (${tenantId},${step.run_id},${step.step_id},${step.step_number},${step.kind},${step.status},${step.provider},${step.model},${step.purpose},${step.prompt_tokens},${step.completion_tokens},${step.total_tokens},${step.cost_usd},${step.cost_status},${step.latency_ms},${step.error_code},${retentionExpiresAt}) ON CONFLICT (tenant_id,run_id,step_id) DO NOTHING`;
    });
  }

  async finish(tenantId: string, runId: string, status: 'completed' | 'failed' | 'cancelled' | 'stale') {
    return withTenantContext(tenantId, async (sql: any) => {
      await sql`UPDATE agent_runtime_runs SET status=${status},completed_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND run_id=${runId} AND status='started'`;
    });
  }
}
