import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HandoffPolicyWorkspace } from './handoff-policy-workspace';
import { getConversationQueues, getHandoffPolicy, updateHandoffPolicy, type ConversationQueue } from '@/lib/tenant/client';
import type { HandoffPolicy } from '@ai-saas/shared';

vi.mock('@/lib/tenant/client', () => ({ getConversationQueues: vi.fn(), getHandoffPolicy: vi.fn(), updateHandoffPolicy: vi.fn() }));

const queue: ConversationQueue = { id: '11111111-1111-4111-8111-111111111111', name: 'Customer care', description: null, is_active: true, supported_channels: ['web', 'whatsapp', 'playground'], supported_languages: ['en', 'si', 'ta'], required_skills: [], preferred_skills: [], default_priority: 'normal', routing_strategy_config: {}, acceptance_timeout_seconds: 120, sla_target_seconds: null, business_hours_ref: null, created_at: '', updated_at: '' };
const policy: HandoffPolicy = { version: 1, enabled_triggers: ['explicit_request', 'no_evidence'], confidence_threshold: 0.65, repeated_low_confidence_threshold: 3, no_evidence_threshold: 2, retrieval_failure_threshold: 3, generation_failure_threshold: 3, complaint_escalation: 'after_signal', sensitive_action_categories: ['refunds'], default_queue_id: null, channel_queue_overrides: {}, language_queue_overrides: {}, customer_wording: { available: 'A person will join.', unavailable: 'The team will review this.', no_queue: 'Please contact the company.' }, cancellation_enabled: true, cooldown_seconds: 300, repeat_suppression_seconds: 60 };

function view(canManage: boolean) { const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); return render(<QueryClientProvider client={queryClient}><HandoffPolicyWorkspace canManage={canManage} /></QueryClientProvider>); }

describe('HandoffPolicyWorkspace', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(getHandoffPolicy).mockResolvedValue(policy); vi.mocked(getConversationQueues).mockResolvedValue([queue]); vi.mocked(updateHandoffPolicy).mockResolvedValue({ ...policy, version: 2 }); });

  it('shows policy controls read-only for non-administrators', async () => { view(false); expect(await screen.findByLabelText('Default queue')).toBeDisabled(); expect(screen.queryByRole('button', { name: /save policy/i })).toBeNull(); expect(screen.getByText(/only an owner or administrator/i)).toBeInTheDocument(); });

  it('lets an administrator change a trigger, queue, and wording', async () => { const user = userEvent.setup(); view(true); await screen.findByLabelText('Default queue'); await user.click(screen.getByLabelText('Repeated uncertainty')); await user.selectOptions(screen.getByLabelText('Default queue'), queue.id); const wording = screen.getByLabelText('Agent available'); await user.clear(wording); await user.type(wording, 'A teammate is joining shortly.'); await user.click(screen.getByRole('button', { name: /save policy/i })); expect(vi.mocked(updateHandoffPolicy)).toHaveBeenCalled(); expect(vi.mocked(updateHandoffPolicy).mock.calls[0]?.[0]).toEqual(expect.objectContaining({ enabled_triggers: expect.arrayContaining(['explicit_request', 'no_evidence', 'low_confidence']), default_queue_id: queue.id, customer_wording: expect.objectContaining({ available: 'A teammate is joining shortly.' }) })); });
});
