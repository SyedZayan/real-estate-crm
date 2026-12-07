'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Building2, CalendarCheck, LayoutDashboard, Users, UsersRound } from 'lucide-react';

export function AgencyNavigation({ slug, isAdmin }: { slug: string; isAdmin: boolean }) {
  const path = usePathname();
  const base = '/agency/' + slug;
  const items = [
    { href: base, label: 'Dashboard', icon: LayoutDashboard },
    { href: base + '/leads', label: isAdmin ? 'Leads' : 'My leads', icon: Users },
    { href: base + '/properties', label: 'Properties', icon: Building2 },
    { href: base + '/bookings', label: isAdmin ? 'Bookings' : 'My bookings', icon: CalendarCheck },
    ...(isAdmin ? [{ href: base + '/team', label: 'Team', icon: UsersRound }] : []),
  ];

  return (
    <nav aria-label="Agency navigation" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible lg:px-4 lg:py-4">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === base ? path === href : path === href || path.startsWith(href + '/');
        return <Link key={href} href={href} aria-current={active ? 'page' : undefined}
          className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${active ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'hover:bg-muted'}`}>
          <Icon aria-hidden className="size-4" />{label}
        </Link>;
      })}
    </nav>
  );
}
