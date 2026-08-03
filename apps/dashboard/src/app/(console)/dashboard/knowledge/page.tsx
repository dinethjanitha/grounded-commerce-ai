import { ShieldCheck } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { KnowledgeWorkspace } from '@/components/tenant/knowledge-workspace';
import { getAuthProfile } from '@/lib/auth/cookies';
import type { TenantRole } from '@/lib/tenant/client';
import { DocumentUpload } from '@/components/tenant/document-upload';
import { CatalogImportReview } from '@/components/tenant/catalog-import-review';
import { FaqImportReview } from '@/components/tenant/faq-import-review';
import { DocumentImportReview } from '@/components/tenant/document-import-review';
import { KnowledgeIndexStatus } from '@/components/tenant/knowledge-index-status';
import { RetrievalInspector } from '@/components/tenant/retrieval-inspector';

export const metadata = { title: 'Knowledge center' };

export default async function KnowledgePage() {
  const profile = await getAuthProfile();
  if (!profile) return null;
  const canManage = ['owner', 'admin'].includes(profile.user.role as TenantRole);
  return <div className="space-y-5"><PageHeader eyebrow="AI workspace" title="Knowledge center" description="Create, review and publish the facts your customer assistant can use." />{canManage && <div className="flex justify-end"><DocumentUpload /></div>}<KnowledgeIndexStatus canManage={canManage} /><RetrievalInspector /><DocumentImportReview canManage={canManage} /><FaqImportReview canManage={canManage} /><CatalogImportReview canManage={canManage} />{canManage ? <KnowledgeWorkspace canManage /> : <div className="space-y-5"><KnowledgeWorkspace canManage={false} /><div className="flex items-start gap-3 rounded-lg border border-warning/25 bg-warning-soft p-4 text-xs text-warning"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><p>Only company owners and administrators can create, edit or publish knowledge.</p></div></div>}</div>;
}
