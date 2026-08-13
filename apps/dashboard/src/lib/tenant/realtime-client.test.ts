import type { RealtimeEnvelope } from '@ai-saas/shared/browser';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { invalidateRealtimeEvent, reconcileRealtimeState } from './realtime-client';

function event(eventType: RealtimeEnvelope['event_type'], conversationId: string | null = null): RealtimeEnvelope {
  return {
    contract_version: 'realtime-v1',
    event_id: '11111111-1111-4111-8111-111111111111',
    event_type: eventType,
    entity_type: eventType === 'presence_changed' ? 'agent' : 'conversation',
    entity_id: '22222222-2222-4222-8222-222222222222',
    conversation_id: conversationId,
    cursor: 1,
    version: 1,
    occurred_at: '2026-08-12T00:00:00.000Z',
    reason_code: null,
    status_code: null,
  };
}

function invalidations(queryClient: QueryClient) {
  return vi.mocked(queryClient.invalidateQueries).mock.calls.map(([filters]) => filters?.queryKey);
}

describe('realtime query invalidation', () => {
  afterEach(() => vi.useRealTimers());

  it('does not refetch inbox, notifications, or analytics for presence heartbeats', async () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();

    invalidateRealtimeEvent(queryClient, event('presence_changed'));
    vi.advanceTimersByTime(100);

    expect(invalidations(queryClient)).toEqual([['agents'], ['agent-profiles']]);
  });

  it('refreshes notifications only for notification events', async () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();

    invalidateRealtimeEvent(queryClient, event('notification_created'));
    vi.advanceTimersByTime(100);

    expect(invalidations(queryClient)).toEqual([['notifications']]);
  });

  it('refreshes the inbox, matching detail, and messages once for a customer message', async () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
    const conversationId = '33333333-3333-4333-8333-333333333333';

    invalidateRealtimeEvent(queryClient, event('customer_message_persisted', conversationId));
    vi.advanceTimersByTime(100);

    expect(invalidations(queryClient)).toEqual([
      ['inbox'],
      ['inbox-detail', conversationId],
      ['inbox-messages', conversationId],
    ]);
  });

  it('uses a single bounded set of broad invalidations for reconciliation', async () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();

    reconcileRealtimeState(queryClient);
    vi.advanceTimersByTime(100);

    expect(invalidations(queryClient)).toEqual([
      ['inbox'],
      ['inbox-detail'],
      ['inbox-messages'],
      ['notifications'],
      ['agents'],
      ['agent-profiles'],
    ]);
  });
});
