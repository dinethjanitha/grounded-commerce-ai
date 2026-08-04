import { Activity, Bot, Check, Clock3, MessageCircle, MoreHorizontal, ShieldCheck, UserRoundPlus, UsersRound } from 'lucide-react';
import { ChannelBreakdown, ConversationChart } from '@/components/dashboard/analytics-charts';
import { StatCard } from '@/components/dashboard/stat-card';
import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getAuthProfile } from '@/lib/auth/cookies';
import { TenantUsageStatCard, TenantUsageWorkspace } from '@/components/tenant/usage-workspace';

const recentConversations = [
  { customer: 'Maya Perera', initials: 'MP', channel: 'Web chat', topic: 'Product availability', status: 'AI resolved', time: '2 min ago' },
  { customer: 'Noah Williams', initials: 'NW', channel: 'WhatsApp', topic: 'Order delivery update', status: 'In progress', time: '8 min ago' },
  { customer: 'Amelia Chen', initials: 'AC', channel: 'Web chat', topic: 'Enterprise pricing', status: 'Lead captured', time: '14 min ago' },
  { customer: 'Liam Silva', initials: 'LS', channel: 'API', topic: 'Account verification', status: 'AI resolved', time: '22 min ago' },
];

const securityChecks = [
  { label: 'Email ownership verified', complete: true },
  { label: 'Session protection active', complete: true },
  { label: 'Account MFA enabled', complete: true },
  { label: 'Recovery codes downloaded', complete: false },
];

const channelLegend = [
  { name: 'Web chat', value: 54, color: '#1684ff' },
  { name: 'WhatsApp', value: 31, color: '#42d39a' },
  { name: 'API', value: 15, color: '#f4bd61' },
];

export default async function DashboardPage() {
  const profile = await getAuthProfile();
  const firstName = profile?.user.full_name.split(/\s+/)[0] || 'there';
  return (
    <div className="space-y-4 lg:space-y-5">
      <PageHeader
        title={`Welcome back, ${firstName}`}
        description="Here is what is happening across your customer operations today."
        actions={<><Badge variant="outline" className="h-9 rounded-md px-3"><span className="size-1.5 rounded-full bg-success" /> Live workspace</Badge><Button size="sm"><UserRoundPlus className="size-4" aria-hidden="true" /> Invite member</Button></>}
      />

      <section aria-labelledby="workspace-overview">
        <h2 id="workspace-overview" className="sr-only">Workspace overview</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard title="Conversations today" value="1,248" change="+18.2%" trend="up" icon={MessageCircle} description="from yesterday" />
          <StatCard title="AI resolution rate" value="87.4%" change="+4.1%" trend="up" icon={Bot} description="this week" />
          <StatCard title="Active team members" value="12" change="9 online" trend="neutral" icon={UsersRound} description="right now" />
          <TenantUsageStatCard />
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-8">
          <CardHeader className="flex-row items-start justify-between gap-4">
            <div><CardTitle>Conversation performance</CardTitle><CardDescription>Customer conversations and AI-resolved requests</CardDescription></div>
            <div className="flex rounded-md border bg-surface-subtle p-0.5" aria-label="Chart period">
              {['7D', '30D', '90D'].map((period, index) => <button key={period} type="button" className={index === 0 ? 'h-7 rounded-sm bg-primary px-2.5 text-[0.6875rem] font-semibold text-white' : 'h-7 rounded-sm px-2.5 text-[0.6875rem] font-semibold text-muted-foreground hover:text-foreground'}>{period}</button>)}
            </div>
          </CardHeader>
          <CardContent className="pt-1"><ConversationChart /></CardContent>
        </Card>

        <Card className="xl:col-span-4">
          <CardHeader className="flex-row items-start justify-between"><div><CardTitle>Channel mix</CardTitle><CardDescription>Conversation traffic by source</CardDescription></div><Button variant="ghost" size="icon-sm" aria-label="Channel options"><MoreHorizontal className="size-4" aria-hidden="true" /></Button></CardHeader>
          <CardContent>
            <ChannelBreakdown />
            <div className="mt-2 grid grid-cols-3 gap-2">
              {channelLegend.map((channel) => (
                <div key={channel.name} className="rounded-md border bg-surface-subtle p-2.5">
                  <div className="flex items-center gap-1.5"><span className="size-1.5 rounded-full" style={{ backgroundColor: channel.color }} /><span className="truncate text-[0.625rem] text-muted-foreground">{channel.name}</span></div>
                  <p className="mt-1.5 text-sm font-bold">{channel.value}%</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="overflow-hidden xl:col-span-8">
          <CardHeader className="flex-row items-start justify-between"><div><CardTitle>Recent conversations</CardTitle><CardDescription>Latest activity across connected customer channels</CardDescription></div><Button variant="outline" size="sm">View all</Button></CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left">
              <thead className="border-y bg-surface-subtle text-[0.625rem] uppercase text-muted-foreground"><tr><th className="px-5 py-2.5 font-semibold">Customer</th><th className="px-4 py-2.5 font-semibold">Topic</th><th className="px-4 py-2.5 font-semibold">Channel</th><th className="px-4 py-2.5 font-semibold">Status</th><th className="px-5 py-2.5 text-right font-semibold">Last activity</th></tr></thead>
              <tbody className="divide-y">
                {recentConversations.map((conversation) => (
                  <tr key={conversation.customer} className="transition-colors hover:bg-surface-muted/45">
                    <td className="px-5 py-3"><div className="flex items-center gap-2.5"><span className="grid size-7 place-items-center rounded-full bg-primary-soft text-[0.625rem] font-bold text-primary">{conversation.initials}</span><span className="text-xs font-semibold">{conversation.customer}</span></div></td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{conversation.topic}</td>
                    <td className="px-4 py-3 text-xs">{conversation.channel}</td>
                    <td className="px-4 py-3"><Badge variant={conversation.status === 'AI resolved' ? 'success' : conversation.status === 'Lead captured' ? 'default' : 'warning'}>{conversation.status}</Badge></td>
                    <td className="px-5 py-3 text-right text-[0.6875rem] text-muted-foreground">{conversation.time}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="xl:col-span-4">
          <CardHeader className="flex-row items-start justify-between"><div><CardTitle>Security posture</CardTitle><CardDescription>Account and workspace protection</CardDescription></div><Badge variant="success">Strong</Badge></CardHeader>
          <CardContent>
            <div className="flex items-center gap-4 border-b pb-4">
              <div className="grid size-20 shrink-0 place-items-center rounded-full" style={{ background: 'conic-gradient(var(--success) 0 92%, var(--surface-muted) 92% 100%)' }}>
                <div className="grid size-15 place-items-center rounded-full bg-surface"><div className="text-center"><p className="text-xl font-bold">92</p><p className="text-[0.5625rem] text-muted-foreground">of 100</p></div></div>
              </div>
              <div><p className="text-sm font-semibold">Workspace protected</p><p className="mt-1 text-xs leading-5 text-muted-foreground">All critical security controls are currently active.</p></div>
            </div>
            <ul className="mt-4 space-y-3">
              {securityChecks.map((item) => (
                <li key={item.label} className="flex items-center gap-2.5 text-xs">
                  <span className={item.complete ? 'grid size-5 place-items-center rounded-full bg-success-soft text-success' : 'grid size-5 place-items-center rounded-full bg-warning-soft text-warning'}>{item.complete ? <Check className="size-3" aria-hidden="true" /> : <Clock3 className="size-3" aria-hidden="true" />}</span>
                  <span className="flex-1 text-muted-foreground">{item.label}</span>
                  {!item.complete && <span className="font-semibold text-warning">Pending</span>}
                </li>
              ))}
            </ul>
            <Button variant="outline" size="sm" className="mt-5 w-full"><ShieldCheck className="size-4" aria-hidden="true" /> Review security</Button>
          </CardContent>
        </Card>
      </div>

      <TenantUsageWorkspace canManage={profile?.user.role === 'owner' || profile?.user.role === 'admin'} />

      <div className="flex items-center justify-between border-t pt-4 text-[0.6875rem] text-muted-foreground"><p>Updated just now</p><p className="inline-flex items-center gap-1.5"><Activity className="size-3.5 text-success" aria-hidden="true" /> Live data connection</p></div>
    </div>
  );
}
