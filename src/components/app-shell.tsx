'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useQuery } from '@tanstack/react-query';
import {
  Bell, Building2, ClipboardCheck, FileCheck2, FileSearch, FileText, Gavel, KeyRound, LayoutDashboard, ListChecks, LogOut, Menu,
  ScrollText, Settings, ShieldAlert, ShieldCheck, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { ROLE_LABELS, type AppRole, type NavIcon, type NavItem } from '@/lib/auth/permissions';
import { cn } from '@/lib/utils';
import { signOut } from '@/server/actions/auth';
import { Brand } from './brand';
import { Dialog } from './ui/dialog';

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard, offers: FileText, compensation: Wallet, sharing: KeyRound, reports: ShieldAlert,
  company: Building2, members: Users, references: ListChecks, confirmations: FileCheck2, verifications: ClipboardCheck,
  companies: Building2, documents: FileSearch, cases: ShieldAlert, registry: ShieldCheck, appeals: Gavel, audit: ScrollText,
  users: Users, notifications: Bell, settings: Settings,
};

function isActive(pathname: string, href: string): boolean {
  return href === '/app' ? pathname === '/app' : pathname === href || pathname.startsWith(`${href}/`);
}

function NavLinks({ items, onNavigate }: { items: readonly NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  // The most specific matching item is the current page.
  const active = [...items].filter((item) => isActive(pathname, item.href)).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <ul className="space-y-0.5">
      {items.map((item) => {
        const Icon = ICONS[item.icon];
        const current = active?.href === item.href;
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                current ? 'bg-white/10 text-white' : 'text-navy-100 hover:bg-white/5 hover:text-white',
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

interface NotificationItem {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

function NotificationBell() {
  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: async (): Promise<{ unread: number; items: NotificationItem[] }> => {
      const response = await fetch('/api/notifications', { cache: 'no-store' });
      if (!response.ok) throw new Error('Failed to load notifications');
      return response.json() as Promise<{ unread: number; items: NotificationItem[] }>;
    },
    refetchInterval: 30_000,
  });
  const unread = data?.unread ?? 0;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="relative rounded-md p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread > 0 ? (
          <span aria-hidden="true" className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={8} className="z-50 w-80 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
          <DropdownMenu.Label className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Notifications</DropdownMenu.Label>
          {(data?.items ?? []).length === 0 ? (
            <p className="px-3 py-4 text-sm text-slate-600">You are all caught up.</p>
          ) : (
            data?.items.map((item) => (
              <DropdownMenu.Item key={item.id} asChild>
                <Link href={item.link ?? '/app/notifications'} className="block rounded-md px-3 py-2 outline-none data-[highlighted]:bg-slate-100">
                  <span className={cn('block text-sm', item.read_at ? 'text-slate-700' : 'font-semibold text-slate-900')}>{item.title}</span>
                  {item.body ? <span className="line-clamp-2 block text-xs text-slate-600">{item.body}</span> : null}
                </Link>
              </DropdownMenu.Item>
            ))
          )}
          <DropdownMenu.Separator className="my-1 h-px bg-slate-100" />
          <DropdownMenu.Item asChild>
            <Link href="/app/notifications" className="block rounded-md px-3 py-2 text-sm font-medium text-navy-700 outline-none data-[highlighted]:bg-slate-100">
              View all notifications
            </Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function UserMenu({ name, role }: { name: string; role: AppRole }) {
  const initials = name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="flex items-center gap-2 rounded-md p-1 pr-2 hover:bg-slate-100" aria-label={`Account menu for ${name}`}>
        <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full bg-navy-800 text-xs font-semibold text-white">{initials}</span>
        <span className="hidden text-left sm:block">
          <span className="block text-sm font-medium leading-tight text-slate-900">{name}</span>
          <span className="block text-xs leading-tight text-slate-600">{ROLE_LABELS[role]}</span>
        </span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={8} className="z-50 w-56 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
          <DropdownMenu.Item asChild>
            <Link href="/app/settings" className="flex items-center gap-2 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-slate-100">
              <Settings className="size-4" aria-hidden="true" />Profile & settings
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild>
            <Link href="/app/notifications" className="flex items-center gap-2 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-slate-100">
              <Bell className="size-4" aria-hidden="true" />Notifications
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-slate-100" />
          <form action={signOut}>
            <DropdownMenu.Item asChild>
              <button type="submit" className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-red-700 outline-none data-[highlighted]:bg-red-50">
                <LogOut className="size-4" aria-hidden="true" />Sign out
              </button>
            </DropdownMenu.Item>
          </form>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function AppShell({ navigation, name, role, children }: { navigation: readonly NavItem[]; name: string; role: AppRole; children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_1fr]">
      <aside className="hidden bg-navy-900 lg:flex lg:flex-col" aria-label="Primary">
        <div className="px-5 py-5"><Brand href="/app" inverted /></div>
        <nav aria-label="Main navigation" className="flex-1 px-3">
          <NavLinks items={navigation} />
        </nav>
        <p className="px-5 py-4 text-xs text-navy-300">Trust every offer. Verify every opportunity.</p>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-40 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3 lg:hidden">
            <Dialog
              open={mobileOpen}
              onOpenChange={setMobileOpen}
              title="Navigation"
              trigger={
                <button type="button" className="rounded-md p-2 text-slate-700 hover:bg-slate-100" aria-label="Open navigation menu">
                  <Menu className="size-5" aria-hidden="true" />
                </button>
              }
            >
              <nav aria-label="Mobile navigation" className="-mx-2 rounded-lg bg-navy-900 p-2">
                <NavLinks items={navigation} onNavigate={() => setMobileOpen(false)} />
              </nav>
            </Dialog>
            <Brand href="/app" />
          </div>
          <div className="hidden lg:block" />
          <div className="flex items-center gap-2">
            <NotificationBell />
            <UserMenu name={name} role={role} />
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
