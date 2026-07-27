import type { LucideIcon } from 'lucide-react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface StatCardProps {
  title: string;
  value: string;
  change?: string;
  trend?: 'up' | 'down' | 'neutral';
  icon: LucideIcon;
  description: string;
}

export function StatCard({ title, value, change, trend = 'neutral', icon: Icon, description }: StatCardProps) {
  return (
    <Card className="group transition-colors duration-150 hover:border-border-strong">
      <CardContent className="p-4 sm:p-4">
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-md border border-primary/20 bg-primary-soft text-primary"><Icon className="size-4.5" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-muted-foreground">{title}</p>
            <p className="mt-1 text-xl font-bold">{value}</p>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-1.5 border-t pt-3 text-[0.6875rem]">
          {change && (
            <span className={cn('inline-flex items-center gap-0.5 font-semibold', trend === 'up' && 'text-success', trend === 'down' && 'text-danger', trend === 'neutral' && 'text-muted-foreground')}>
              {trend === 'up' && <ArrowUpRight className="size-3.5" aria-hidden="true" />}
              {trend === 'down' && <ArrowDownRight className="size-3.5" aria-hidden="true" />}
              {change}
            </span>
          )}
          <span className="text-muted-foreground">{description}</span>
        </div>
      </CardContent>
    </Card>
  );
}
