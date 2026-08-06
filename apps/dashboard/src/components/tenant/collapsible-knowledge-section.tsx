'use client';

import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const subscribeToHydration = () => () => undefined;
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

interface CollapsibleKnowledgeSectionProps {
  sectionId: string;
  title: string;
  description?: string;
  summary?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  contentClassName?: string;
}

export function CollapsibleKnowledgeSection({
  sectionId, title, description, summary, actions, children, defaultOpen = true, contentClassName,
}: CollapsibleKnowledgeSectionProps) {
  const hydrated = useSyncExternalStore(subscribeToHydration, getClientSnapshot, getServerSnapshot);
  const [override, setOverride] = useState<boolean | null>(null);
  const storageKey = `knowledge-center:${sectionId}:open`;
  const stored = hydrated ? readPreference(storageKey) : null;
  const open = override ?? stored ?? defaultOpen;
  const contentId = `knowledge-section-${sectionId}`;

  function toggle() {
    const next = !open;
    setOverride(next);
    try { window.localStorage.setItem(storageKey, String(next)); } catch { /* Browser storage may be unavailable. */ }
  }

  return <Card>
    <CardHeader className={cn('flex-row items-start justify-between gap-3', open && 'border-b')}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><CardTitle>{title}</CardTitle>{summary}</div>
        {description && <CardDescription>{description}</CardDescription>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {actions}
        <Button type="button" size="icon-sm" variant="ghost" onClick={toggle} aria-label={`${open ? 'Collapse' : 'Expand'} ${title}`} aria-expanded={open} aria-controls={contentId} title={`${open ? 'Collapse' : 'Expand'} ${title}`}>
          {open ? <ChevronUp className="size-4" aria-hidden="true" /> : <ChevronDown className="size-4" aria-hidden="true" />}
        </Button>
      </div>
    </CardHeader>
    {open && <CardContent id={contentId} className={cn('pt-4', contentClassName)}>{children}</CardContent>}
  </Card>;
}

function readPreference(key: string) {
  try {
    const value = window.localStorage.getItem(key);
    return value === 'true' ? true : value === 'false' ? false : null;
  } catch {
    return null;
  }
}
