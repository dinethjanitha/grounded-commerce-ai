'use client';
import { Upload } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { completeDocumentUpload, initiateDocumentUpload } from '@/lib/tenant/client';
export function DocumentUpload({ disabled = false }: { disabled?: boolean }) {
  const [progress, setProgress] = useState<number | null>(null);
  async function onFile(file: File) { setProgress(10); try { const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer()); const checksum = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join(''); const init = await initiateDocumentUpload({ filename: file.name, mime_type: file.type || 'text/plain', size_bytes: file.size, checksum_sha256: checksum }); if (init.upload_url) { const response = await fetch(init.upload_url, { method: 'PUT', headers: { 'Content-Type': file.type || 'text/plain' }, body: file }); if (!response.ok) throw new Error('Object upload failed.'); setProgress(75); await completeDocumentUpload(init.document.id); } setProgress(100); toast.success(init.idempotent ? 'File already registered.' : 'Upload accepted and queued for processing.'); } catch (error) { setProgress(null); toast.error(error instanceof Error ? error.message : 'Upload failed.'); } }
  return <label className={`inline-flex items-center gap-2 rounded-md border border-border-strong px-3 py-2 text-xs font-semibold ${disabled ? 'pointer-events-none opacity-50' : 'cursor-pointer'}`}><Upload className="size-4" aria-hidden="true" /> Upload document<input type="file" className="sr-only" disabled={disabled} accept=".pdf,.docx,.csv,.txt,.md" onChange={(e) => { const file = e.target.files?.[0]; if (file) void onFile(file); e.currentTarget.value = ''; }} />{progress !== null && <span className="text-muted-foreground">{progress === 100 ? 'queued' : `${progress}%`}</span>}</label>;
}
