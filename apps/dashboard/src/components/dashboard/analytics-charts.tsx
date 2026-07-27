'use client';

import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const conversationData = [
  { day: 'Mon', conversations: 680, resolved: 510 },
  { day: 'Tue', conversations: 820, resolved: 640 },
  { day: 'Wed', conversations: 760, resolved: 615 },
  { day: 'Thu', conversations: 1040, resolved: 890 },
  { day: 'Fri', conversations: 930, resolved: 780 },
  { day: 'Sat', conversations: 1210, resolved: 1020 },
  { day: 'Sun', conversations: 1085, resolved: 945 },
];

const channelData = [
  { name: 'Web chat', value: 54, color: '#1684ff' },
  { name: 'WhatsApp', value: 31, color: '#42d39a' },
  { name: 'API', value: 15, color: '#f4bd61' },
];

const tooltipStyle = {
  background: 'var(--surface-raised)',
  border: '1px solid var(--border-strong)',
  borderRadius: '6px',
  boxShadow: '0 12px 28px rgba(0,0,0,0.28)',
  color: 'var(--foreground)',
  fontSize: '12px',
};

export function ConversationChart() {
  return (
    <div className="h-64 w-full sm:h-72">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={conversationData} margin={{ top: 12, right: 8, left: -20, bottom: 0 }}>
          <defs>
            <linearGradient id="conversation-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1684ff" stopOpacity={0.32} /><stop offset="100%" stopColor="#1684ff" stopOpacity={0} /></linearGradient>
          </defs>
          <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} dy={10} />
          <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: 'var(--border-strong)', strokeDasharray: '4 4' }} />
          <Area type="monotone" dataKey="conversations" name="Conversations" stroke="#1684ff" strokeWidth={2.5} fill="url(#conversation-fill)" activeDot={{ r: 4, fill: '#1684ff', stroke: 'var(--surface)', strokeWidth: 3 }} />
          <Area type="monotone" dataKey="resolved" name="Resolved" stroke="#42d39a" strokeWidth={1.5} fill="transparent" strokeDasharray="5 5" dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ChannelBreakdown() {
  return (
    <div className="relative h-40 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={channelData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={66} paddingAngle={3} stroke="none">
            {channelData.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
          </Pie>
          <Tooltip contentStyle={tooltipStyle} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div><p className="text-xl font-bold">2.8k</p><p className="text-[0.625rem] text-muted-foreground">total chats</p></div></div>
    </div>
  );
}
