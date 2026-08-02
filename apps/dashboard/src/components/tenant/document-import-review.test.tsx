import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentImportReview } from './document-import-review';
import * as client from '@/lib/tenant/client';

vi.mock('@/lib/tenant/client', async (load) => ({
  ...(await load<typeof client>()), getDocumentImports: vi.fn(), getDocumentImport: vi.fn(),
  correctDocumentChunk: vi.fn(), decideDocumentChunk: vi.fn(), confirmDocumentImport: vi.fn(),
  cancelDocumentImport: vi.fn(), retryDocumentImport: vi.fn(), updateDocumentImportMetadata: vi.fn(),
  cancelDocumentImportJob: vi.fn(),
}));

const summary = {
  id: '11111111-1111-4111-8111-111111111111', job_id: '22222222-2222-4222-8222-222222222222',
  document_id: '33333333-3333-4333-8333-333333333333', filename: 'returns.md', file_extension: 'md', mime_type: 'text/markdown',
  status: 'awaiting_review', source_format: 'markdown', title: 'Returns', knowledge_kind: 'policy', parser_version: 'document-parser-v1',
  job_status: 'awaiting_review', job_stage: 'awaiting_review', job_progress: 70, attempts: 1, error_code: null, error_message: null,
  valid_chunk_count: 1, warning_chunk_count: 0, excluded_chunk_count: 0, created_at: '', updated_at: '',
} as client.DocumentImportSummary;

const detail = {
  import: { ...summary, language: 'en', tags: ['returns'], warnings: [], source_metadata: {}, blocking_chunk_count: 0 },
  chunks: [{ id: '44444444-4444-4444-8444-444444444444', deterministic_chunk_id: '55555555-5555-4555-8555-555555555555',
    chunk_index: 0, chunk_type: 'paragraph', content: 'Returns are accepted within fourteen days.', corrected_content: null,
    page_number: null, block_index: 1, heading_title: 'Returns', parent_heading: null, hierarchy_path: ['Returns'],
    source_location: { block_index: 1 }, parser_metadata: { parser_version: 'document-parser-v1' }, estimated_tokens: 11,
    warnings: [], review_status: 'valid', review_decision: 'include' }],
  headings: [{ heading_title: 'Returns', first_chunk: 0 }], total: 1, page: 1, limit: 25,
} as Awaited<ReturnType<typeof client.getDocumentImport>>;

function renderReview(canManage = true) {
  const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={query}><DocumentImportReview canManage={canManage} /></QueryClientProvider>);
}

describe('DocumentImportReview', () => {
  beforeEach(() => {
    vi.mocked(client.getDocumentImports).mockResolvedValue({ imports: [summary], total: 1 });
    vi.mocked(client.getDocumentImport).mockResolvedValue(detail);
    vi.mocked(client.decideDocumentChunk).mockResolvedValue({});
    vi.mocked(client.confirmDocumentImport).mockResolvedValue({});
  });

  it('renders hierarchy and allows an owner to exclude a chunk', async () => {
    renderReview();
    expect(await screen.findByText('Returns are accepted within fourteen days.')).toBeInTheDocument();
    expect(screen.getAllByText('Returns').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Exclude' }));
    await waitFor(() => expect(client.decideDocumentChunk).toHaveBeenCalledWith(summary.id, detail.chunks[0]!.id, 'exclude'));
  });

  it('keeps review mutations unavailable to read-only roles', async () => {
    renderReview(false);
    expect(await screen.findByText(/read-only for your role/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Exclude' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirm document/i })).not.toBeInTheDocument();
  });

  it('requests server-side heading filtering', async () => {
    renderReview();
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Section filter' }), 'Returns');
    await waitFor(() => expect(client.getDocumentImport).toHaveBeenLastCalledWith(summary.id, expect.objectContaining({ heading: 'Returns', page: 1 })));
  });
});
