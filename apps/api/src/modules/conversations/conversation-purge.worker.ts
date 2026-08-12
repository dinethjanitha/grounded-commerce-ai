import { env } from '../../config/env.js';
import { ConversationService } from './conversation.service.js';
import { WidgetLeadService } from '../widget/widget-lead.service.js';

export class ConversationPurgeWorker {
  private static timer: NodeJS.Timeout | null = null;
  private static running = false;
  static start() {
    if (!env.CONVERSATION_PURGE_WORKER_ENABLED || this.timer) return;
    const run = async () => {
      if (this.running) return;
      this.running = true;
      try { await ConversationService.purgeExpired(env.CONVERSATION_PURGE_BATCH_SIZE); await WidgetLeadService.purge(env.CONVERSATION_PURGE_BATCH_SIZE); }
      catch (error) { console.error('Conversation purge failed:', (error as Error).message); }
      finally { this.running = false; }
    };
    void run();
    this.timer = setInterval(run, env.CONVERSATION_PURGE_POLL_SECONDS * 1000);
    this.timer.unref();
  }
  static stop(){if(this.timer)clearInterval(this.timer);this.timer=null;}
}
