'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { DashboardShell } from './DashboardShell';
import { useCrmWorkspace } from './CrmWorkspace';

const titles: Record<string, string> = {
  leads: 'Leads & Pipeline',
  properties: 'Property Inventory',
  bookings: 'Bookings & Reservations',
  team: 'Team',
};

export function AgencyDashboardShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const workspace = useCrmWorkspace();
  const section = path.split('/')[3];
  return <DashboardShell title={titles[section] ?? 'Sales & Portfolio Overview'} subtitle={workspace?.name}>
    {children}
  </DashboardShell>;
}
