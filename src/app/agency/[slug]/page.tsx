import Link from 'next/link';
import { Building2, CalendarCheck, Clock3, Users } from 'lucide-react';
import { agencyWorkspace } from '@/lib/agencies/server';
import type { AgencyLead } from '@/lib/agencies/leads';

export default async function AgencyPortal({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { supabase, agencyId, isAdmin } = await agencyWorkspace(slug);
  const base = '/agency/' + slug;
  const [leads, properties, bookings, followUps, recent] = await Promise.all([
    supabase.from('agency_leads').select('id', { head: true, count: 'exact' }).eq('agency_id', agencyId),
    supabase.from('agency_properties').select('id', { head: true, count: 'exact' }).eq('agency_id', agencyId),
    supabase.from('agency_bookings').select('id', { head: true, count: 'exact' }).eq('agency_id', agencyId).is('cancelled_at', null),
    supabase.from('agency_lead_notes').select('id', { head: true, count: 'exact' })
      .eq('agency_id', agencyId).is('completed_at', null).not('follow_up_on', 'is', null),
    supabase.from('agency_lead_pipeline').select('id, name, stage').eq('agency_id', agencyId)
      .order('created_at', { ascending: false }).order('id').limit(5)
      .returns<Pick<AgencyLead, 'id' | 'name' | 'stage'>[]>(),
  ]);
  const cards = [
    { label: isAdmin ? 'Leads' : 'My leads', value: leads.count, href: '/leads', icon: Users },
    { label: 'Properties', value: properties.count, href: '/properties', icon: Building2 },
    { label: 'Active bookings', value: bookings.count, href: '/bookings', icon: CalendarCheck },
    { label: 'Open follow-ups', value: followUps.count, href: '/leads', icon: Clock3 },
  ];

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-5 py-8 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <div className="flex gap-2">
          <Link href={base + '/leads'} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Open leads</Link>
          {isAdmin && <Link href={base + '/team'} className="rounded-md border border-input bg-card px-4 py-2 text-sm font-medium">Manage team</Link>}
        </div>
      </header>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {cards.map(({ label, value, href, icon: Icon }) => (
          <Link href={base + href} key={label} className="space-y-3 rounded-lg border bg-card p-4 hover:border-primary/50">
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon aria-hidden className="size-4 text-primary" />{label}</div>
            <p className="text-2xl font-semibold">{value ?? 'Unavailable'}</p>
          </Link>
        ))}
      </div>
      <section className="rounded-lg border bg-card">
        <h2 className="border-b px-4 py-3 font-semibold">{isAdmin ? 'Recent leads' : 'My recent leads'}</h2>
        {recent.error ? <p className="p-4 text-sm" role="alert">Could not load recent leads.</p>
          : recent.data.length ? <ul className="divide-y">
            {recent.data.map((lead) => <li key={lead.id}>
              <Link href={base + '/leads/' + lead.id} className="flex justify-between gap-3 p-4 text-sm hover:bg-muted">
                <span className="font-medium">{lead.name}</span><span className="text-muted-foreground">{lead.stage}</span>
              </Link>
            </li>)}
          </ul> : <p className="p-4 text-sm text-muted-foreground">There are no leads to show yet.</p>}
      </section>
    </main>
  );
}
