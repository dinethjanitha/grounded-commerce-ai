'use client';

import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface ConversationChartPoint { day:string;conversations:number;ai_contained:number }
export interface ChannelChartPoint { name:string;value:number;color:string }

const tooltipStyle = {
  background: 'var(--surface-raised)',
  border: '1px solid var(--border-strong)',
  borderRadius: '6px',
  boxShadow: '0 12px 28px rgba(0,0,0,0.28)',
  color: 'var(--foreground)',
  fontSize: '12px',
};

export function ConversationChart({ data }: { data: ConversationChartPoint[] }) {
  return (
    <div className="h-64 w-full sm:h-72">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 8, left: -20, bottom: 0 }}>
          <defs>
            <linearGradient id="conversation-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1684ff" stopOpacity={0.32} /><stop offset="100%" stopColor="#1684ff" stopOpacity={0} /></linearGradient>
          </defs>
          <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="day" tickFormatter={(value) => new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined,{month:'short',day:'numeric',timeZone:'UTC'})} minTickGap={24} axisLine={false} tickLine={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} dy={10} />
          <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: 'var(--border-strong)', strokeDasharray: '4 4' }} />
          <Area type="monotone" dataKey="conversations" name="Conversations" stroke="#1684ff" strokeWidth={2.5} fill="url(#conversation-fill)" activeDot={{ r: 4, fill: '#1684ff', stroke: 'var(--surface)', strokeWidth: 3 }} />
          <Area type="monotone" dataKey="ai_contained" name="AI contained" stroke="#42d39a" strokeWidth={1.5} fill="transparent" strokeDasharray="5 5" dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ChannelBreakdown({ data, total }: { data: ChannelChartPoint[];total:number }) {
  return (
    <div className="relative h-40 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={48} outerRadius={66} paddingAngle={3} stroke="none">
            {data.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
          </Pie>
          <Tooltip contentStyle={tooltipStyle} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div><p className="text-xl font-bold">{total.toLocaleString()}</p><p className="text-[0.625rem] text-muted-foreground">total chats</p></div></div>
    </div>
  );
}
