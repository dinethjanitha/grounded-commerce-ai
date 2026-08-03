import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import { searchKnowledge } from '@/lib/tenant/client';
import { RetrievalInspector } from './retrieval-inspector';

vi.mock('@/lib/tenant/client', () => ({ searchKnowledge: vi.fn() }));
function renderInspector() { const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } }); return render(<QueryClientProvider client={client}><RetrievalInspector /></QueryClientProvider>); }
async function submit(query = 'SKU-100') { const user = userEvent.setup(); await user.type(screen.getByLabelText('Retrieval query'), query); await user.click(screen.getByRole('button', { name: 'Search' })); }

describe('RetrievalInspector', () => {
  beforeEach(() => vi.clearAllMocks());
  it('renders ranked evidence with branch scores and revision traceability', async () => {
    vi.mocked(searchKnowledge).mockResolvedValue({ generation: { generation: 2, provider: 'deterministic', model: 'sha256-test-v1', dimension: 1024, distance_metric: 'Cosine' }, count: 1, results: [{ knowledge_item_id: 'i1', revision_id: 'r1', document_id: null, chunk_id: 'SKU-100', chunk_type: 'product', content: 'Product: Keyboard', title: 'Keyboard', source: null, page: null, heading: null, hierarchy: [], source_location: {}, product: { sku: 'SKU-100' }, faq: {}, semantic_score: .8, semantic_rank: 2, lexical_score: .5, lexical_rank: 1, combined_score: 1.03, combined_rank: 1, exact_match: true }] });
    renderInspector(); await submit(); expect(await screen.findByText('Keyboard')).toBeInTheDocument(); expect(screen.getByText('Exact match')).toBeInTheDocument(); expect(screen.getByText(/Revision r1/)).toBeInTheDocument();
  });
  it('renders empty and unavailable states', async () => {
    vi.mocked(searchKnowledge).mockResolvedValueOnce({ generation: { generation: 1, provider: 'deterministic', model: 'test', dimension: 8, distance_metric: 'Cosine' }, count: 0, results: [] });
    const view = renderInspector(); await submit('missing'); expect(await screen.findByText(/No published evidence/)).toBeInTheDocument(); view.unmount();
    vi.mocked(searchKnowledge).mockRejectedValueOnce(new Error('unavailable')); renderInspector(); await submit('failure'); await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  });
});
