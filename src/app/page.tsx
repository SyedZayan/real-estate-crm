import { redirect } from 'next/navigation';
import { LegacyDashboard } from '@/components/dashboard/LegacyDashboard';
import { getAgencySession } from '@/lib/agencies/server';

export default async function DashboardPage() {
  const session = await getAgencySession();
  if (session.status === 'signed-in') redirect('/agencies');
  return <LegacyDashboard />;
}
