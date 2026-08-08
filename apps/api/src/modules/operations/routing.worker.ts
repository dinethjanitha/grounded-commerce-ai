import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { getDbClient } from '@ai-saas/shared';
import { RoutingService } from './routing.service.js';

export class RoutingWorker {
  private static timer: NodeJS.Timeout | null = null;
  private static running = false;
  static start() {
    if (!env.ROUTING_WORKER_ENABLED || this.timer) return;
    const tick = () => { void this.runOnce().catch((error) => console.error('Routing worker cycle failed:', (error as Error).message)); };
    tick(); this.timer = setInterval(tick, env.ROUTING_POLL_SECONDS * 1000); this.timer.unref?.();
  }
  static async runOnce() {
    if (this.running) return { skipped: true };
    this.running = true;
    try {
      const tenants = await getDbClient()`SELECT tenant_id AS id FROM claim_routing_tenants(${Math.min(env.ROUTING_BATCH_SIZE, 100)})`;
      let routed = 0; let expired = 0;
      for (const tenant of tenants) { expired += await RoutingService.expireOffers(tenant.id, env.ROUTING_BATCH_SIZE); routed += (await RoutingService.routePending(tenant.id, env.ROUTING_BATCH_SIZE)).length; }
      return { worker_id: crypto.randomUUID(), routed, expired };
    } finally { this.running = false; }
  }
  static stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
