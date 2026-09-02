import { PageHeader } from '@/components/layout/page-header';
import { PlatformFailuresWorkspace } from '@/components/platform/platform-failures-workspace';
export const metadata = { title: 'Failed requests' };
export default function PlatformFailuresPage() { return <div className="space-y-5"><PageHeader eyebrow="Platform operations" title="Failed requests" description="Inspect sanitized request diagnostics without exposing customer content or provider payloads." /><PlatformFailuresWorkspace /></div>; }
