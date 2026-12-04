import Link from 'next/link';
import type { Route } from 'next';
import { Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

interface BrandMarkProps {
  className?: string;
  compact?: boolean;
  href?: Route;
  inverse?: boolean;
}

export function BrandMark({ className, compact = false, href = '/dashboard', inverse = false }: BrandMarkProps) {
  return (
    <Link href={href} className={cn('inline-flex items-center gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)} aria-label="AI SaaS Console home">
      <span className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
        <Sparkles className="size-4.5" aria-hidden="true" />
      </span>
      {!compact && (
        <span className="leading-tight">
          <span className={cn('block text-sm font-bold tracking-tight', inverse ? 'text-sidebar-foreground' : 'text-foreground')}>AI Chat Bot</span>
          <span className={cn('block text-[0.6875rem] font-medium', inverse ? 'text-sidebar-muted-foreground' : 'text-muted-foreground')}>Customer Console</span>
        </span>
      )}
    </Link>
  );
}
