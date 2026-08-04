import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, vi } from 'vitest';
import { prepareGroundedResponse, searchKnowledge } from '@/lib/tenant/client';
import { RetrievalInspector } from './retrieval-inspector';

vi.mock('@/lib/tenant/client', () => ({ searchKnowledge: vi.fn(), prepareGroundedResponse: vi.fn() }));
function renderInspector() { const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } }); return render(<QueryClientProvider client={client}><RetrievalInspector /></QueryClientProvider>); }
async function submit(query = 'SKU-100') { const user = userEvent.setup(); await user.type(screen.getByLabelText('Retrieval query'), query); await user.click(screen.getByRole('button', { name: 'Search' })); }

describe('RetrievalInspector', () => {
  beforeEach(() => vi.clearAllMocks());
  it('renders ranked evidence with branch scores and revision traceability', async () => {
    vi.mocked(searchKnowledge).mockResolvedValue({ generation: { generation: 2, provider: 'deterministic', model: 'sha256-test-v1', dimension: 1024, distance_metric: 'Cosine' }, count: 1, rerank_status: 'completed', rerank_provider: 'deterministic', rerank_model: 'deterministic-rerank-v1', rerank_duration_ms: 2.1, results: [{ knowledge_item_id: 'i1', revision_id: 'r1', document_id: null, chunk_id: 'SKU-100', chunk_type: 'product', content: 'Product: Keyboard', title: 'Keyboard', source: null, page: null, heading: null, hierarchy: [], source_location: {}, product: { sku: 'SKU-100' }, faq: {}, semantic_score: .8, semantic_rank: 2, lexical_score: .5, lexical_rank: 1, combined_score: 1.03, combined_rank: 1, exact_match: true, original_hybrid_rank: 2, rerank_rank: 1, rerank_score: .9, final_context_rank: 1, selection_reason: 'exact_match_protected' }] });
    renderInspector(); await submit(); expect(await screen.findByText('Keyboard')).toBeInTheDocument(); expect(screen.getByText('Exact match')).toBeInTheDocument(); expect(screen.getByText(/Revision r1/)).toBeInTheDocument(); expect(screen.getByText(/deterministic-rerank-v1/)).toBeInTheDocument(); expect(searchKnowledge).toHaveBeenCalledWith(expect.objectContaining({ strategy: 'reranked', limit: 3 }));
  });
  it('renders empty and unavailable states', async () => {
    vi.mocked(searchKnowledge).mockResolvedValueOnce({ generation: { generation: 1, provider: 'deterministic', model: 'test', dimension: 8, distance_metric: 'Cosine' }, count: 0, results: [] });
    const view = renderInspector(); await submit('missing'); expect(await screen.findByText(/No published evidence/)).toBeInTheDocument(); view.unmount();
    vi.mocked(searchKnowledge).mockRejectedValueOnce(new Error('unavailable')); renderInspector(); await submit('failure'); await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  });
  it('switches modes and renders fallback status', async () => {
    vi.mocked(searchKnowledge).mockResolvedValue({ generation: { generation: 1, provider: 'deterministic', model: 'test', dimension: 8, distance_metric: 'Cosine' }, count: 1, rerank_status: 'fallback', fallback_reason: 'RERANK_NETWORK_ERROR', results: [{ knowledge_item_id: 'i1', revision_id: 'r1', document_id: null, chunk_id: 'c1', chunk_type: 'faq', content: 'Answer', title: 'FAQ', source: null, page: null, heading: null, hierarchy: [], source_location: {}, product: {}, faq: {}, semantic_score: .5, semantic_rank: 1, lexical_score: null, lexical_rank: null, combined_score: .1, combined_rank: 1, exact_match: false }] });
    renderInspector(); await submit(); expect(await screen.findByRole('status')).toHaveTextContent('safe hybrid fallback');
    await userEvent.click(screen.getByRole('button', { name: 'Hybrid' })); await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(searchKnowledge).toHaveBeenLastCalledWith(expect.objectContaining({ strategy: 'hybrid', limit: 5 })));
  });
  it('renders a safe grounded product and citation preview', async () => {
    vi.mocked(prepareGroundedResponse).mockResolvedValue({ contract: { template_version: '4.3.0', locale: 'en', channel: 'web', state: 'partially_supported', evidence_count: 1 }, preview: { template_version: '4.3.0', state: 'partially_supported', answer: 'Some verified product details are unavailable.', handoff: false, fallback: { code: 'PRODUCT_DETAILS_INCOMPLETE', message: 'Some verified product details are unavailable.', handoff: false }, product_cards: [{ name: 'Keyboard', sku: 'SKU-100', price: null, sale_price: null, currency: null, availability: null, image_url: null, product_url: null, category: null, source_reference: 'e1', buy_enabled: false, warnings: ['PRICE_MISSING', 'PRODUCT_URL_MISSING'] }], citations: [{ reference_id: 'e1', label: 'Keyboard, page 2', source_title: 'Keyboard', page: 2 }] } });
    renderInspector(); const user = userEvent.setup(); await user.type(screen.getByLabelText('Retrieval query'), 'keyboard'); await user.click(screen.getByRole('button', { name: 'Prepare' }));
    expect(await screen.findByText('Grounded contract preview')).toBeInTheDocument(); expect(screen.getByText(/PRODUCT_DETAILS_INCOMPLETE/)).toBeInTheDocument(); expect(screen.getByText(/Keyboard, page 2/)).toBeInTheDocument(); expect(screen.queryByText('Product link')).not.toBeInTheDocument();
  });
});
