import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CatalogImportReview } from './catalog-import-review';
import * as client from '@/lib/tenant/client';

vi.mock('@/lib/tenant/client', async (load) => ({ ...(await load<typeof client>()), getCatalogImports: vi.fn(), getCatalogImport: vi.fn(), updateCatalogMapping: vi.fn(), correctCatalogRow: vi.fn(), confirmCatalogImport: vi.fn(), cancelCatalogImport: vi.fn() }));

const detail = {
  import: { id: '11111111-1111-4111-8111-111111111111', filename: 'products.csv', status: 'awaiting_review', job_status: 'awaiting_review', job_stage: 'awaiting_review', job_progress: 70, valid_row_count: 1, warning_row_count: 0, invalid_row_count: 0, created_at: '', updated_at: '', headers: ['Product Name', 'SKU', 'Price'], column_mapping: { 'Product Name': 'name', SKU: 'sku', Price: 'price' }, mapping_confidence: { 'Product Name': .98, SKU: 1, Price: .94 }, unmapped_columns: [], ambiguous_columns: [], encoding: 'utf-8', delimiter: ',', newline_style: 'lf', warnings: [] },
  rows: [{ id: '22222222-2222-4222-8222-222222222222', source_row_number: 2, source_identity: 'abc', safe_preview: { name: "'=Injected", sku: 'SKU-1', price: '12', currency: 'USD' }, corrections: {}, validation_status: 'valid', errors: [], warnings: [] }], total: 1, page: 1, limit: 50,
} as Awaited<ReturnType<typeof client.getCatalogImport>>;

function renderReview(canManage = true) { const query = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); return render(<QueryClientProvider client={query}><CatalogImportReview canManage={canManage} /></QueryClientProvider>); }

describe('CatalogImportReview', () => {
  beforeEach(() => {
    vi.mocked(client.getCatalogImports).mockResolvedValue({ imports: [{ ...detail.import, id: detail.import.id }], total: 1 });
    vi.mocked(client.getCatalogImport).mockResolvedValue(detail);
    vi.mocked(client.updateCatalogMapping).mockResolvedValue({});
    vi.mocked(client.confirmCatalogImport).mockResolvedValue({});
  });

  it('renders safe preview, confidence, and confirmation controls', async () => {
    renderReview();
    expect(await screen.findByText('products.csv')).toBeInTheDocument();
    expect(await screen.findByText("'=Injected")).toBeInTheDocument();
    expect(screen.getByText('98%')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /confirm import/i }));
    await waitFor(() => expect(client.confirmCatalogImport).toHaveBeenCalledWith(detail.import.id));
  });

  it('keeps review controls read-only for non-admin users', async () => {
    renderReview(false);
    expect(await screen.findByText(/read-only for your role/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirm import/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('combobox').every((control) => control.hasAttribute('disabled'))).toBe(true);
  });

  it('pages through large row previews', async () => {
    vi.mocked(client.getCatalogImport).mockResolvedValue({ ...detail, total: 51 });
    renderReview();
    await userEvent.click(await screen.findByRole('button', { name: /next product rows/i }));
    await waitFor(() => expect(client.getCatalogImport).toHaveBeenLastCalledWith(detail.import.id, undefined, 2));
  });
});
