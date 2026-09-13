import { BookOpenText, Building2, KeyRound, LayoutDashboard, MessagesSquare, ShieldCheck, UsersRound, ListChecks, UserRoundCog, Inbox, ChartNoAxesCombined, MessageCircleMore, ShoppingBag } from 'lucide-react';
import type { Route } from 'next';

interface EnabledNavigationItem {
  label: string;
  href: Route;
  icon: typeof LayoutDashboard;
  disabled?: false;
}

interface DisabledNavigationItem {
  label: string;
  icon: typeof LayoutDashboard;
  disabled: true;
}

export type NavigationItem = EnabledNavigationItem | DisabledNavigationItem;

export interface NavigationGroup {
  label: string;
  items: NavigationItem[];
}

export const tenantNavigation: NavigationGroup[] = [
  {
    label: 'Workspace',
    items: [
      { label: 'Overview', href: '/dashboard', icon: LayoutDashboard },
      { label: 'Orders & Payments', href: '/dashboard/orders' as Route, icon: ShoppingBag },
      { label: 'Knowledge center', href: '/dashboard/knowledge', icon: BookOpenText },
      { label: 'Chat playground', href: '/dashboard/playground', icon: MessagesSquare },
      { label: 'Inbox', href: '/dashboard/inbox', icon: Inbox },
      { label: 'Analytics', href: '/dashboard/analytics', icon: ChartNoAxesCombined },
      { label: 'Company', href: '/dashboard/company', icon: Building2 },
      { label: 'Team members', href: '/dashboard/team', icon: UsersRound },
      { label: 'Queues', href: '/dashboard/queues', icon: ListChecks },
      { label: 'Handoff policy', href: '/dashboard/handoff-policy', icon: UserRoundCog },
      { label: 'WhatsApp', href: '/dashboard/whatsapp', icon: MessageCircleMore },
    ],
  },
  {
    label: 'Security',
    items: [
      { label: 'Account security', href: '/dashboard/security', icon: ShieldCheck },
      { label: 'API keys', href: '/dashboard/api-keys', icon: KeyRound },
    ],
  },
];
