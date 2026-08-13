'use client';

import type { DashboardNotificationList, RealtimeEnvelope } from '@ai-saas/shared/browser';
import { realtimeServerMessageSchema } from '@ai-saas/shared/browser';
import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { dashboardApi } from '@/lib/api/axios-client';

export type RealtimeStatus = 'connecting' | 'connected' | 'reconnecting' | 'degraded';

const messageEvents = new Set<RealtimeEnvelope['event_type']>([
  'customer_message_persisted',
  'human_message_persisted',
]);
const conversationEvents = new Set<RealtimeEnvelope['event_type']>([
  ...messageEvents,
  'delivery_state_changed',
  'queue_changed',
  'assignment_offered',
  'assignment_accepted',
  'assignment_declined',
  'conversation_claimed',
  'conversation_reassigned',
  'takeover_started',
  'conversation_transferred',
  'conversation_snoozed',
  'conversation_resumed',
  'conversation_resolved',
  'conversation_reopened',
  'returned_to_ai',
  'supervisor_action',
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

export function invalidateRealtimeEvent(qc: QueryClient, event: RealtimeEnvelope) {
  if (event.event_type === 'notification_created') {
    void qc.invalidateQueries({ queryKey: ['notifications'] });
    return;
  }

  if (event.event_type === 'presence_changed') {
    void qc.invalidateQueries({ queryKey: ['agents'] });
    void qc.invalidateQueries({ queryKey: ['agent-profiles'] });
    return;
  }

  if (!conversationEvents.has(event.event_type)) return;

  void qc.invalidateQueries({ queryKey: ['inbox'] });
  if (!event.conversation_id) return;

  void qc.invalidateQueries({ queryKey: ['inbox-detail', event.conversation_id] });
  if (messageEvents.has(event.event_type)) {
    void qc.invalidateQueries({ queryKey: ['inbox-messages', event.conversation_id] });
  }
}

export function reconcileRealtimeState(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['inbox'] });
  void qc.invalidateQueries({ queryKey: ['inbox-detail'] });
  void qc.invalidateQueries({ queryKey: ['inbox-messages'] });
  void qc.invalidateQueries({ queryKey: ['notifications'] });
  void qc.invalidateQueries({ queryKey: ['agents'] });
  void qc.invalidateQueries({ queryKey: ['agent-profiles'] });
}

export function useInboxRealtime(selectedConversationId: string | null) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  const [reconnect, setReconnect] = useState(0);
  const socket = useRef<WebSocket | null>(null);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attempt = useRef(0);
  const cursor = useRef(0);
  const seen = useRef(new Set<string>());
  const reconciliationRequired = useRef(true);

  useEffect(() => {
    let closed = false;

    void (async () => {
      try {
        const issued = await ticket();
        if (closed) return;

        const url = new URL(issued.websocket_url);
        url.searchParams.set('ticket', issued.ticket);
        const ws = new WebSocket(url);
        socket.current = ws;
        ws.onopen = () => {
          attempt.current = 0;
        };
        ws.onmessage = (raw) => {
          try {
            const msg = realtimeServerMessageSchema.parse(JSON.parse(String(raw.data)));
            if (msg.type === 'ready') {
              setStatus('connected');
              cursor.current = msg.cursor;
              if (reconciliationRequired.current) {
                reconcileRealtimeState(qc);
                reconciliationRequired.current = false;
              }
              ws.send(JSON.stringify({ type: 'reconcile', cursor: cursor.current }));
              return;
            }
            if (msg.type === 'status') {
              setStatus(msg.status === 'degraded' ? 'degraded' : 'connected');
              if (msg.status === 'degraded') {
                reconciliationRequired.current = true;
              } else if (reconciliationRequired.current) {
                reconcileRealtimeState(qc);
                reconciliationRequired.current = false;
              }
              return;
            }

            const event = msg.event;
            if (seen.current.has(event.event_id)) return;

            const gap = cursor.current > 0 && event.cursor !== cursor.current + 1;
            cursor.current = Math.max(cursor.current, event.cursor);
            seen.current.add(event.event_id);
            if (seen.current.size > 500) seen.current.delete(seen.current.values().next().value!);

            if (msg.reconcile || gap) {
              reconcileRealtimeState(qc);
              reconciliationRequired.current = false;
            } else {
              invalidateRealtimeEvent(qc, event);
            }
            setStatus('connected');

            if (event.event_type === 'assignment_offered') toast.info('A new assignment offer is ready.');
            if (event.event_type === 'delivery_state_changed' && event.status_code === 'PERMANENTLY_FAILED') {
              toast.error('A human reply could not be delivered.');
            }
          } catch {
            setStatus('degraded');
            reconciliationRequired.current = true;
          }
        };
        ws.onclose = () => {
          if (closed || socket.current !== ws) return;
          setStatus('reconnecting');
          reconciliationRequired.current = true;
          attempt.current++;
          retry.current = setTimeout(
            () => setReconnect((value) => value + 1),
            Math.min(30_000, 1_000 * 2 ** Math.min(attempt.current, 5)),
          );
        };
        ws.onerror = () => {
          setStatus('degraded');
          reconciliationRequired.current = true;
        };
      } catch {
        if (closed) return;
        setStatus('degraded');
        reconciliationRequired.current = true;
        attempt.current++;
        retry.current = setTimeout(
          () => setReconnect((value) => value + 1),
          Math.min(30_000, 1_000 * 2 ** Math.min(attempt.current, 5)),
        );
      }
    })();

    return () => {
      closed = true;
      if (retry.current) clearTimeout(retry.current);
      const active = socket.current;
      socket.current = null;
      active?.close(1000, 'PAGE_CLOSED');
    };
  }, [qc, reconnect]);

  useEffect(() => {
    const ws = socket.current;
    if (!selectedConversationId || ws?.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'subscribe', conversation_id: selectedConversationId }));
    return () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'unsubscribe', conversation_id: selectedConversationId }));
      }
    };
  }, [selectedConversationId, status]);

  return { status, polling: status !== 'connected' };
}
