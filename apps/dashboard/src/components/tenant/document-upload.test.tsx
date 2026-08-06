import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import { toast } from 'sonner';
import { completeDocumentUpload, initiateDocumentUpload } from '@/lib/tenant/client';
import { DocumentUpload } from './document-upload';

vi.mock('@/lib/tenant/client', () => ({ initiateDocumentUpload: vi.fn(), completeDocumentUpload: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderUpload() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(<QueryClientProvider client={queryClient}><DocumentUpload /></QueryClientProvider>);
  return { invalidate };
}

function catalogFile() {
  const file = new File(['name,price\nKeyboard,50'], 'catalog.csv', { type: 'text/csv' });
  Object.defineProperty(file, 'arrayBuffer', { value: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]).buffer) });
  return file;
}

describe('DocumentUpload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('crypto', { subtle: { digest: vi.fn().mockResolvedValue(new Uint8Array(32).buffer) } });
    vi.mocked(completeDocumentUpload).mockResolvedValue({ document: { id: 'document-1', status: 'ready' }, job: { status: 'queued', stage: 'queued', progress: 0 } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('resumes an interrupted upload and refreshes its processing list', async () => {
    vi.mocked(initiateDocumentUpload).mockResolvedValue({ document: { id: 'document-1', status: 'uploading', mime_type: 'text/csv' }, upload_url: 'http://storage.test/upload', idempotent: true });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }));
    const { invalidate } = renderUpload();
    await userEvent.upload(screen.getByLabelText('Upload'), catalogFile());
    await waitFor(() => expect(completeDocumentUpload).toHaveBeenCalledWith('document-1'));
    expect(fetch).toHaveBeenCalledWith('http://storage.test/upload', expect.objectContaining({ method: 'PUT', headers: { 'Content-Type': 'text/csv' } }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['catalog-imports'] });
    expect(toast.success).toHaveBeenCalledWith('Catalog upload resumed and queued.');
  });

  it('explains how to recover when object storage cannot be reached', async () => {
    vi.mocked(initiateDocumentUpload).mockResolvedValue({ document: { id: 'document-1', status: 'uploading', mime_type: 'text/csv' }, upload_url: 'http://storage.test/upload', idempotent: false });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    renderUpload();
    await userEvent.upload(screen.getByLabelText('Upload'), catalogFile());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Object storage could not be reached. Check that MinIO is running, then select the same file to resume.'));
    expect(completeDocumentUpload).not.toHaveBeenCalled();
  });

  it('shows the backend validation reason instead of the generic Axios status', async () => {
    vi.mocked(initiateDocumentUpload).mockRejectedValue(Object.assign(new Error('Request failed with status code 400'), {
      isAxiosError: true,
      response: { data: { error: 'This file is already registered as a different import type.' } },
    }));
    renderUpload();
    await userEvent.click(screen.getByRole('button', { name: 'FAQ' }));
    await userEvent.upload(screen.getByLabelText('Upload'), catalogFile());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('This file is already registered as a different import type.'));
    expect(completeDocumentUpload).not.toHaveBeenCalled();
  });
});
