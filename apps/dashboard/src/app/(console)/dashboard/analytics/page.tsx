import { PageHeader } from '@/components/layout/page-header';
import { OperationalAnalyticsWorkspace } from '@/components/tenant/operational-analytics-workspace';
export default function AnalyticsPage(){return <div className="space-y-5"><PageHeader eyebrow="Operations" title="SLA and analytics" description="Queue performance, human workload, AI containment, and provider cost."/><OperationalAnalyticsWorkspace/></div>}
