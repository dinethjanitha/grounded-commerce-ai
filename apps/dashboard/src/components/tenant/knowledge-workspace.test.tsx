import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import {
  createKnowledgeItem, getKnowledgeItem, getKnowledgeItems, publishKnowledgeItem,
} from '@/lib/tenant/client';
import { KnowledgeWorkspace } from './knowledge-workspace';

vi.mock('@/lib/tenant/client', () => ({
  getKnowledgeItems: vi.fn(), getKnowledgeItem: vi.fn(), createKnowledgeItem: vi.fn(),
  updateKnowledgeItem: vi.fn(), publishKnowledgeItem: vi.fn(), archiveKnowledgeItem: vi.fn(),
}));

function renderWorkspace(canManage = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><KnowledgeWorkspace canManage={canManage} /></QueryClientProvider>);
}

describe('KnowledgeWorkspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getKnowledgeItems).mockResolvedValue({ items: [], page: 1, limit: 20, total: 0 });
    vi.mocked(getKnowledgeItem).mockResolvedValue({ item: { id: 'item-1', tenant_id: 'tenant-1', kind: 'faq', source_type: 'manual', language: 'en', status: 'draft', current_version: 1, published_version: null, tags: [], metadata: {}, title: 'Returns', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', published_at: null }, versions: [{ id: 'version-1', version: 1, title: 'Returns', content: 'Returns are accepted within 14 days.', structured_data: {}, created_by: null, created_at: '2026-01-01T00:00:00Z' }], jobs: [] });
    vi.mocked(createKnowledgeItem).mockResolvedValue({ id: 'item-1', tenant_id: 'tenant-1', kind: 'article', source_type: 'manual', language: 'en', status: 'draft', current_version: 1, published_version: null, tags: [], metadata: {}, title: 'Returns', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', published_at: null });
    vi.mocked(publishKnowledgeItem).mockResolvedValue({ id: 'item-1', tenant_id: 'tenant-1', kind: 'faq', source_type: 'manual', language: 'en', status: 'published', current_version: 1, published_version: 1, tags: [], metadata: {}, title: 'Returns', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', published_at: '2026-01-01T00:00:00Z' });
  });

  it('creates a manual draft through the knowledge editor', async () => {
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getAllByRole('button', { name: /add knowledge/i })[0]!);
    await user.type(screen.getByLabelText('Title'), 'Returns policy');
    await user.type(screen.getByLabelText('Content'), 'Returns are accepted within 14 days.');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(vi.mocked(createKnowledgeItem).mock.calls[0]?.[0]).toEqual(expect.objectContaining({ title: 'Returns policy', content: 'Returns are accepted within 14 days.' })));
  });

  it('publishes an existing draft', async () => {
    const user = userEvent.setup();
    vi.mocked(getKnowledgeItems).mockResolvedValue({ items: [{ id: 'item-1', tenant_id: 'tenant-1', kind: 'faq', source_type: 'manual', language: 'en', status: 'draft', current_version: 1, published_version: null, tags: [], metadata: {}, title: 'Returns', content_preview: 'Returns are accepted...', job_status: null, job_stage: null, job_progress: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', published_at: null }], page: 1, limit: 20, total: 1 });
    renderWorkspace();
    await user.click(await screen.findByRole('button', { name: /Returns/i }));
    await user.click(await screen.findByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(vi.mocked(publishKnowledgeItem).mock.calls[0]?.[0]).toBe('item-1'));
  });

  it('does not show mutation controls to read-only roles', async () => {
    renderWorkspace(false);
    expect(screen.queryByRole('button', { name: /add knowledge/i })).not.toBeInTheDocument();
    expect(await screen.findByText('No knowledge items yet')).toBeInTheDocument();
  });
});
