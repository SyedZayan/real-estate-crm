import type { ReactNode } from 'react';
import { AgencyDashboardShell } from '@/components/layout/AgencyDashboardShell';
import { CrmWorkspace } from '@/components/layout/CrmWorkspace';
import { agencyWorkspace } from '@/lib/agencies/server';

export default async function AgencyLayout({ children, params }: {
  children: ReactNode; params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { agencyName, user } = await agencyWorkspace(slug);

  return <CrmWorkspace value={{ slug, name: agencyName, user }}>
    <AgencyDashboardShell>{children}</AgencyDashboardShell>
  </CrmWorkspace>;
}
