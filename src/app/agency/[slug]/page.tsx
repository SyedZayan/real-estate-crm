import { z } from 'zod';
import Link from 'next/link';
import { CrmOverview, type OverviewMetrics } from '@/components/dashboard/CrmOverview';
import { AgencyCode } from '@/components/layout/AgencyCode';
import { agencyWorkspace } from '@/lib/agencies/server';
import { LEAD_STAGES, type LeadStage } from '@/lib/types/crm';
import { AgencyOverviewActions } from './OverviewActions';

const totals = z.object({
  stage_counts: z.record(z.string(), z.number()),
  inventory: z.object({ available: z.number(), booked: z.number() }),
  due_today: z.number(),
  booking_values: z.record(z.string(), z.number()),
});
const dateLabel = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

type BookingSummary = {
  id: string; asking_price: number; deposit: number; currency: string;
  lead: { name: string } | null; property: { name: string } | null;
};
type FollowUp = { id: string; lead_id: string; body: string; follow_up_on: string };

function money(value: number, currency: string, compact = false) {
  return new Intl.NumberFormat('en', { style: 'currency', currency, notation: compact ? 'compact' : 'standard' }).format(value);
}

export default async function AgencyPortal({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ welcome?: string }>;
}) {
  const { slug } = await params;
  const { supabase, agencyId, user, isAdmin } = await agencyWorkspace(slug);
  const welcome = (await searchParams).welcome === '1' && isAdmin;
  const [summary, bookings, followUps, joinCode] = await Promise.all([
    supabase.rpc('agency_overview', { p_agency: agencyId, p_today: new Date().toISOString().slice(0, 10) }),
    supabase.from('agency_bookings').select('id, asking_price, deposit, currency, lead:agency_leads(name), property:agency_properties(name)')
      .eq('agency_id', agencyId).is('cancelled_at', null).order('booked_at', { ascending: false }).limit(3)
      .overrideTypes<BookingSummary[], { merge: false }>(),
    supabase.from('agency_lead_notes').select('id, lead_id, body, follow_up_on').eq('agency_id', agencyId)
      .is('completed_at', null).not('follow_up_on', 'is', null).order('follow_up_on').order('id').limit(6)
      .returns<FollowUp[]>(),
    welcome ? supabase.rpc('agency_join_code', { p_agency: agencyId }) : null,
  ]);
  const parsed = totals.safeParse(summary.data);
  if (summary.error || !parsed.success || bookings.error || followUps.error) {
    console.error('Agency overview request failed', { summary: summary.error?.code, bookings: bookings.error?.code, followUps: followUps.error?.code });
    throw new Error('Could not load the agency overview');
  }

  const leadIds = [...new Set(followUps.data.map(({ lead_id }) => lead_id))];
  const leads = leadIds.length ? await supabase.from('agency_lead_pipeline').select('id, name, stage')
    .eq('agency_id', agencyId).in('id', leadIds).returns<{ id: string; name: string; stage: LeadStage }[]>() : null;
  if (leads?.error) throw new Error('Could not load follow-up leads');

  const leadInfo = new Map(leads?.data?.map((lead) => [lead.id, lead]));
  const counts = Object.fromEntries(LEAD_STAGES.map((stage) => [stage, parsed.data.stage_counts[stage] ?? 0])) as Record<LeadStage, number>;
  const totalLeads = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const metrics: OverviewMetrics = {
    totalLeads, activeLeads: totalLeads - counts.Booked - counts.Lost, bookedLeads: counts.Booked, leadsByStage: counts,
    availableUnits: parsed.data.inventory.available, bookedUnits: parsed.data.inventory.booked, followUpsToday: parsed.data.due_today,
    value: Object.entries(parsed.data.booking_values).map(([currency, value]) => money(value, currency, true)).join(' · ') || '—',
    bookings: bookings.data.map((booking) => ({
      id: booking.id,
      name: booking.lead?.name ?? 'Buyer',
      initials: booking.lead?.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'B',
      property: booking.property?.name ?? 'Property',
      value: money(booking.asking_price, booking.currency),
      deposit: money(booking.deposit, booking.currency),
    })),
    followUps: followUps.data.map((note) => ({
      id: note.id, note: note.body, date: dateLabel.format(new Date(note.follow_up_on)), lead: leadInfo.get(note.lead_id),
    })),
  };

  return <>
    {joinCode && !joinCode.error && typeof joinCode.data === 'string' && (
      <section className="space-y-2 rounded-lg border bg-card p-4">
        <h2 className="font-semibold">Your agency code</h2>
        <p className="text-sm text-muted-foreground">Share this code with your team and approve their requests in <Link href={`/agency/${slug}/team`} className="text-primary hover:underline">Team</Link>.</p>
        <AgencyCode code={joinCode.data} />
      </section>
    )}
    <CrmOverview metrics={metrics} name={user.full_name} base={`/agency/${slug}`} valueLabel="Booked Property Value"
      actions={<AgencyOverviewActions slug={slug} />} />
  </>;
}
