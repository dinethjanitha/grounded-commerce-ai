import { PageHeader } from '@/components/layout/page-header';
import { PlatformPlansWorkspace } from '@/components/platform/platform-plans-workspace';
export const metadata = { title: 'Plans and pricing' };
export default function PlatformPlansPage() { return <div className="space-y-6"><PageHeader eyebrow="Commercial controls" title="Plans and pricing" description="Manage technical entitlements and commercial price versions." /><PlatformPlansWorkspace /></div>; }
