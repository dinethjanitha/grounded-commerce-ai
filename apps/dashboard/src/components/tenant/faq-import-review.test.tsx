import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FaqImportReview } from './faq-import-review';
import * as client from '@/lib/tenant/client';

vi.mock('@/lib/tenant/client', async (load) => ({ ...(await load<typeof client>()), getFaqImports: vi.fn(), getFaqImport: vi.fn(), correctFaqPair: vi.fn(), decideFaqPair: vi.fn(), confirmFaqImport: vi.fn(), cancelFaqImport: vi.fn(), updateFaqMapping: vi.fn() }));

const detail = {
  import: { id: '11111111-1111-4111-8111-111111111111', job_id: '33333333-3333-4333-8333-333333333333', filename: 'faq.txt', status: 'awaiting_review', job_status: 'awaiting_review', job_stage: 'awaiting_review', job_progress: 70, valid_pair_count: 0, warning_pair_count: 1, invalid_pair_count: 0, blocking_pair_count: 0, unresolved_flag_count: 1, created_at: '', updated_at: '', source_format: 'qa_text', headers: [], column_mapping: {}, mapping_confidence: {}, unmapped_columns: [], ambiguous_columns: [], encoding: 'utf-8', delimiter: null, newline_style: 'lf', warnings: [] },
  pairs: [{ id: '22222222-2222-4222-8222-222222222222', source_pair_number: 2, source_identity: 'abc', safe_preview: { question: "'=Injected question", answer: 'A safe answer', category: 'Shipping', tags: [] }, corrections: {}, validation_status: 'warning', errors: [], warnings: [{ code: 'DUPLICATE_QUESTION', message: 'Duplicate question.' }], duplicate_of: 1, conflict_with: null, review_decision: 'pending', confidence: 1 }], total: 1, page: 1, limit: 25,
} as Awaited<ReturnType<typeof client.getFaqImport>>;

function renderReview(canManage = true) { const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); return render(<QueryClientProvider client={query}><FaqImportReview canManage={canManage} /></QueryClientProvider>); }

describe('FaqImportReview', () => {
  beforeEach(() => {
    vi.mocked(client.getFaqImports).mockResolvedValue({ imports: [{ ...detail.import }], total: 1 });
    vi.mocked(client.getFaqImport).mockResolvedValue(detail);
    vi.mocked(client.decideFaqPair).mockResolvedValue({});
    vi.mocked(client.confirmFaqImport).mockResolvedValue({});
  });

  it('renders safe previews and resolves duplicate decisions', async () => {
    renderReview();
    expect(await screen.findByText("'=Injected question")).toBeInTheDocument();
    expect(screen.getByText(/duplicate of 1/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Include' }));
    await waitFor(() => expect(client.decideFaqPair).toHaveBeenCalledWith(detail.import.id, detail.pairs[0]!.id, 'include'));
  });

  it('keeps mutation controls hidden for read-only roles', async () => {
    renderReview(false);
    expect(await screen.findByText(/read-only for your role/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Include' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirm import/i })).not.toBeInTheDocument();
  });

  it('requests server-side conflict filtering', async () => {
    renderReview();
    await userEvent.click(await screen.findByRole('button', { name: 'conflicts' }));
    await waitFor(() => expect(client.getFaqImport).toHaveBeenLastCalledWith(detail.import.id, expect.objectContaining({ flag: 'conflict', page: 1 })));
  });
});
