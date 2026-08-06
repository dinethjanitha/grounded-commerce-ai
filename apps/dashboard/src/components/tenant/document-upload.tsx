'use client';
import { FileQuestion, FileSpreadsheet, Files, Upload } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { getApiErrorMessage } from '@/lib/auth/client';
import { completeDocumentUpload, initiateDocumentUpload } from '@/lib/tenant/client';
export function DocumentUpload({ disabled = false }: { disabled?: boolean }) {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<number | null>(null);
  const [kind, setKind] = useState<'catalog' | 'faq' | 'document'>('catalog');
  async function onFile(file: File) {
    setProgress(10);
    try {
      const mimeType = file.type || 'text/plain';
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const checksum = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
      const init = await initiateDocumentUpload({ filename: file.name, mime_type: mimeType, size_bytes: file.size, checksum_sha256: checksum, import_kind: kind });
      if (init.upload_url) {
        let response: Response;
        try {
          response = await fetch(init.upload_url, { method: 'PUT', headers: { 'Content-Type': init.document.mime_type || mimeType }, body: file });
        } catch {
          throw new Error('Object storage could not be reached. Check that MinIO is running, then select the same file to resume.');
        }
        if (!response.ok) throw new Error(`Object upload failed with status ${response.status}. Select the same file to resume.`);
        setProgress(75);
        await completeDocumentUpload(init.document.id);
      }
      setProgress(100);
      const label = kind === 'faq' ? 'FAQ' : kind === 'document' ? 'Document' : 'Catalog';
      const queryKey = kind === 'faq' ? ['faq-imports'] : kind === 'document' ? ['document-imports'] : ['catalog-imports'];
      await queryClient.invalidateQueries({ queryKey });
      toast.success(init.idempotent
        ? init.upload_url ? `${label} upload resumed and queued.` : `${label} is already registered.`
        : `${label} upload queued.`);
    } catch (error) {
      setProgress(null);
      toast.error(getApiErrorMessage(error, error instanceof Error ? error.message : 'Upload failed.'));
    }
  }
  const accept = kind === 'catalog' ? '.csv' : kind === 'faq' ? '.csv,.txt,.md' : '.pdf,.docx,.txt,.md';
  return <div className="flex flex-wrap items-center gap-2"><div className="inline-flex max-w-full overflow-x-auto rounded-md border border-border-strong p-0.5" role="group" aria-label="Import type"><button type="button" className={`inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-xs font-semibold ${kind === 'catalog' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`} onClick={() => setKind('catalog')}><FileSpreadsheet className="size-3.5" /> Catalog</button><button type="button" className={`inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-xs font-semibold ${kind === 'faq' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`} onClick={() => setKind('faq')}><FileQuestion className="size-3.5" /> FAQ</button><button type="button" className={`inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-xs font-semibold ${kind === 'document' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`} onClick={() => setKind('document')}><Files className="size-3.5" /> Document</button></div><label className={`inline-flex h-9 items-center gap-2 rounded-md border border-border-strong px-3 text-xs font-semibold ${disabled ? 'pointer-events-none opacity-50' : 'cursor-pointer'}`}><Upload className="size-4" aria-hidden="true" /> Upload<input type="file" className="sr-only" disabled={disabled} accept={accept} onChange={(e) => { const file = e.target.files?.[0]; if (file) void onFile(file); e.currentTarget.value = ''; }} />{progress !== null && <span className="text-muted-foreground">{progress === 100 ? 'queued' : `${progress}%`}</span>}</label></div>;
}
