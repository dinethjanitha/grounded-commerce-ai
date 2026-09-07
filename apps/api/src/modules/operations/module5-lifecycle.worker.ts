import { getDbClient } from '@ai-saas/shared';
import { env } from '../../config/env.js';
import { HumanMessageService } from './human-message.service.js';
import { Module5LifecycleService } from './module5-lifecycle.service.js';
import { WhatsAppOutboundService } from '../integrations/whatsapp/whatsapp-outbound.service.js';

export class Module5LifecycleWorker {
  private static timer: NodeJS.Timeout | null = null;
  private static running = false;
  private static healthState = { last_run_at:null as string|null,recovered_assignments:0,repaired_workloads:0,delivery_attempts:0,expired_trials:0,failed_cycles:0 };

  static start() {
    if (!env.MODULE5_LIFECYCLE_WORKER_ENABLED || this.timer) return;
    const tick=()=>void this.runOnce().catch(()=>{this.healthState.failed_cycles++;});
    tick();
    this.timer=setInterval(tick,env.MODULE5_LIFECYCLE_POLL_SECONDS*1000);
    this.timer.unref();
  }

  static async runOnce() {
    if (this.running) return { skipped:true };
    this.running=true;
    try {
      const sql=getDbClient();
      const batch=env.MODULE5_LIFECYCLE_BATCH_SIZE;
      const [reconcileTenants,deliveryTenants]=await Promise.all([
        sql`SELECT tenant_id AS id FROM claim_module5_reconciliation_tenants(${batch})`,
        sql`SELECT tenant_id AS id FROM claim_human_delivery_tenants(${batch})`,
      ]);
      let recovered=0,repaired=0,delivered=0;
      for(const tenant of reconcileTenants){const result=await Module5LifecycleService.reconcileTenant(tenant.id,batch);recovered+=result.recovered_assignments;repaired+=result.repaired_workloads;}
      for(const tenant of deliveryTenants)delivered+=await HumanMessageService.processDue(tenant.id,batch);
      delivered += await WhatsAppOutboundService.processDue(batch);
      const expired = await sql`SELECT * FROM expire_tenant_trials(${batch})`;
      this.healthState={...this.healthState,last_run_at:new Date().toISOString(),recovered_assignments:recovered,repaired_workloads:repaired,delivery_attempts:delivered,expired_trials:expired.length};
      return this.healthState;
    } finally { this.running=false; }
  }

  static stop(){if(this.timer)clearInterval(this.timer);this.timer=null;}
  static health(){return this.healthState;}
}
