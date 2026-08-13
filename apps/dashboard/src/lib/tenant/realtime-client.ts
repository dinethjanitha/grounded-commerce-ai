'use client';

import type { DashboardNotificationList, RealtimeEnvelope } from '@ai-saas/shared/browser';
import { realtimeServerMessageSchema } from '@ai-saas/shared/browser';
import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { dashboardApi } from '@/lib/api/axios-client';

export type RealtimeStatus = 'connecting' | 'connected' | 'reconnecting' | 'degraded';

const messageEvents = new Set<RealtimeEnvelope['event_type']>(['customer_message_persisted', 'human_message_persisted']);
const conversationEvents = new Set<RealtimeEnvelope['event_type']>([
  ...messageEvents, 'delivery_state_changed', 'queue_changed', 'assignment_offered', 'assignment_accepted', 'assignment_declined',
  'conversation_claimed', 'conversation_reassigned', 'takeover_started', 'conversation_transferred', 'conversation_snoozed',
  'conversation_resumed', 'conversation_resolved', 'conversation_reopened', 'returned_to_ai', 'supervisor_action',
]);

export async function getNotifications() {
  return (await dashboardApi.get<DashboardNotificationList>('/tenant/notifications', { params: { limit: 20 } })).data;
}
export async function updateNotification(id: string, action: 'read' | 'dismiss') {
  return (await dashboardApi.patch(`/tenant/notifications/${encodeURIComponent(id)}`, { action })).data;
}
async function ticket() {
  return (await dashboardApi.post<{ ticket: string; websocket_url: string }>('/tenant/realtime/ticket')).data;
}

const pendingInvalidations = new WeakMap<QueryClient, Set<string>>();
const invalidationTimers = new WeakMap<QueryClient, ReturnType<typeof setTimeout>>();
function queueInvalidation(qc: QueryClient, queryKey: readonly unknown[]) {
  const pending = pendingInvalidations.get(qc) || new Set<string>();
  pending.add(JSON.stringify(queryKey));
  pendingInvalidations.set(qc, pending);
  if (invalidationTimers.has(qc)) return;
  invalidationTimers.set(qc, setTimeout(() => {
    invalidationTimers.delete(qc);
    const keys = pendingInvalidations.get(qc);
    pendingInvalidations.delete(qc);
    for (const serialized of keys || []) void qc.invalidateQueries({ queryKey: JSON.parse(serialized) as readonly unknown[] });
  }, 100));
}

export function invalidateRealtimeEvent(qc: QueryClient, event: RealtimeEnvelope) {
  if (event.event_type === 'notification_created') {
    queueInvalidation(qc, ['notifications']);
    return;
  }
  if (event.event_type === 'presence_changed') {
    queueInvalidation(qc, ['agents']);
    queueInvalidation(qc, ['agent-profiles']);
    return;
  }
  if (!conversationEvents.has(event.event_type)) return;
  queueInvalidation(qc, ['inbox']);
  if (event.conversation_id) {
    queueInvalidation(qc, ['inbox-detail', event.conversation_id]);
    if (messageEvents.has(event.event_type)) queueInvalidation(qc, ['inbox-messages', event.conversation_id]);
  }
}

export function reconcileRealtimeState(qc: QueryClient) {
  queueInvalidation(qc, ['inbox']);
  queueInvalidation(qc, ['inbox-detail']);
  queueInvalidation(qc, ['inbox-messages']);
  queueInvalidation(qc, ['notifications']);
  queueInvalidation(qc, ['agents']);
  queueInvalidation(qc, ['agent-profiles']);
}

type Listener = (status: RealtimeStatus) => void;
type Subscription = { conversationId: string | null; listener: Listener };

class TenantRealtimeConnection {
  private socket: WebSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private cursor = 0;
  private seen = new Set<string>();
  private reconcileRequired = true;
  private nextId = 1;
  private subscriptions = new Map<number, Subscription>();
  private status: RealtimeStatus = 'connecting';
  private connecting = false;

  constructor(private readonly qc: QueryClient) {}

  subscribe(conversationId: string | null, listener: Listener) {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    const id = this.nextId++;
    this.subscriptions.set(id, { conversationId, listener });
    listener(this.status);
    void this.connect();
    this.sendSubscriptions();
    return () => {
      const subscription = this.subscriptions.get(id);
      if (!subscription) return;
      this.subscriptions.delete(id);
      if (subscription.conversationId && ![...this.subscriptions.values()].some((item) => item.conversationId === subscription.conversationId)) {
        this.socket?.send(JSON.stringify({ type: 'unsubscribe', conversation_id: subscription.conversationId }));
      }
      if (!this.subscriptions.size) {
        this.closeTimer = setTimeout(() => this.close(), 1000);
      }
    };
  }

  private setStatus(status: RealtimeStatus) {
    this.status = status;
    for (const subscription of this.subscriptions.values()) subscription.listener(status);
  }

  private sendSubscriptions() {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    const ids = new Set<string>();
    for (const subscription of this.subscriptions.values()) {
      if (subscription.conversationId) ids.add(subscription.conversationId);
    }
    for (const conversationId of ids) this.socket.send(JSON.stringify({ type: 'subscribe', conversation_id: conversationId }));
  }

  private async connect() {
    if (this.socket || this.connecting || !this.subscriptions.size) return;
    this.connecting = true;
    try {
      const issued = await ticket();
      if (!this.subscriptions.size) return;
      const url = new URL(issued.websocket_url);
      url.searchParams.set('ticket', issued.ticket);
      const ws = new WebSocket(url);
      this.socket = ws;
      ws.onopen = () => { this.attempt = 0; };
      ws.onmessage = (raw) => {
        try {
          const msg = realtimeServerMessageSchema.parse(JSON.parse(String(raw.data)));
          if (msg.type === 'ready') {
            this.setStatus('connected');
            this.cursor = msg.cursor;
            if (this.reconcileRequired) {
              reconcileRealtimeState(this.qc);
              this.reconcileRequired = false;
            }
            ws.send(JSON.stringify({ type: 'reconcile', cursor: this.cursor }));
            this.sendSubscriptions();
            return;
          }
          if (msg.type === 'status') {
            this.setStatus(msg.status === 'degraded' ? 'degraded' : 'connected');
            if (msg.status === 'degraded') this.reconcileRequired = true;
            else if (this.reconcileRequired) { reconcileRealtimeState(this.qc); this.reconcileRequired = false; }
            return;
          }
          const event = msg.event;
          if (this.seen.has(event.event_id)) return;
          const gap = this.cursor > 0 && event.cursor !== this.cursor + 1;
          this.cursor = Math.max(this.cursor, event.cursor);
          this.seen.add(event.event_id);
          if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value!);
          if (msg.reconcile || gap) { reconcileRealtimeState(this.qc); this.reconcileRequired = false; }
          else invalidateRealtimeEvent(this.qc, event);
          if (event.event_type === 'assignment_offered') toast.info('A new assignment offer is ready.');
          if (event.event_type === 'delivery_state_changed' && event.status_code === 'PERMANENTLY_FAILED') toast.error('A human reply could not be delivered.');
        } catch { this.setStatus('degraded'); this.reconcileRequired = true; }
      };
      ws.onclose = () => {
        if (this.socket !== ws) return;
        this.socket = null;
        if (!this.subscriptions.size) return;
        this.setStatus('reconnecting');
        this.reconcileRequired = true;
        this.attempt++;
        this.retry = setTimeout(() => void this.connect(), Math.min(30_000, 1_000 * 2 ** Math.min(this.attempt, 5)));
      };
      ws.onerror = () => { this.setStatus('degraded'); this.reconcileRequired = true; };
    } catch {
      if (!this.subscriptions.size) return;
      this.setStatus('degraded');
      this.reconcileRequired = true;
      this.attempt++;
      this.retry = setTimeout(() => void this.connect(), Math.min(30_000, 1_000 * 2 ** Math.min(this.attempt, 5)));
    } finally {
      this.connecting = false;
    }
  }

  private close() {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.socket?.close(1000, 'NO_CONSOLE_SUBSCRIBERS');
    this.socket = null;
  }
}

let connection: TenantRealtimeConnection | null = null;
function getConnection(qc: QueryClient) {
  if (!connection) connection = new TenantRealtimeConnection(qc);
  return connection;
}

export function useInboxRealtime(selectedConversationId: string | null) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  useEffect(() => getConnection(qc).subscribe(selectedConversationId, setStatus), [qc, selectedConversationId]);
  return { status, polling: status !== 'connected' };
}
