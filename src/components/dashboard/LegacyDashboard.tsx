'use client';

import { useCallback, useEffect, useState } from 'react';
import { BookingModal } from '@/components/bookings/BookingModal';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { LeadModal } from '@/components/leads/LeadModal';
import { crmService } from '@/lib/crm-service';
import type { DashboardMetrics } from '@/lib/types/crm';
import { CrmOverview } from './CrmOverview';
import { OverviewActions } from './OverviewActions';

export function LegacyDashboard() {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [leadOpen, setLeadOpen] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const load = useCallback(async () => setMetrics(await crmService.getDashboardMetrics()), []);

  useEffect(() => {
    void Promise.resolve().then(load);
    window.addEventListener('crm-user-changed', load);
    window.addEventListener('crm-data-reset', load);
    return () => {
      window.removeEventListener('crm-user-changed', load);
      window.removeEventListener('crm-data-reset', load);
    };
  }, [load]);

  return <DashboardShell title="Sales & Portfolio Overview" subtitle="Your deals, perfectly organized.">
    {metrics ? <CrmOverview name={crmService.getCurrentUser().full_name} actions={
      <OverviewActions onAddLead={() => setLeadOpen(true)} booking={{ onClick: () => setBookingOpen(true) }} />
    } metrics={{
      ...metrics,
      value: `$${(metrics.totalRevenue / 1000).toFixed(0)}k`,
      bookings: metrics.recentBookings.map((booking) => ({
        id: booking.id,
        initials: `${booking.lead?.first_name?.[0] || 'U'}${booking.lead?.last_name?.[0] || 'N'}`,
        name: [booking.lead?.first_name, booking.lead?.last_name].filter(Boolean).join(' '),
        property: `Unit ${booking.unit?.unit_number ?? '—'}${booking.unit?.type ? ` (${booking.unit.type})` : ''}`,
        value: `$${booking.unit?.price.toLocaleString() || '—'}`,
        deposit: `$${booking.booking_amount.toLocaleString()}`,
      })),
      followUps: metrics.upcomingFollowUps.map((note) => ({
        id: note.id, note: note.note,
        date: note.follow_up_date ? new Date(note.follow_up_date).toLocaleDateString() : 'Today',
        lead: note.lead && { id: note.lead.id, name: `${note.lead.first_name} ${note.lead.last_name}`, stage: note.lead.stage },
      })),
    }} /> : <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">Loading dashboard…</div>}
    <LeadModal isOpen={leadOpen} onClose={() => setLeadOpen(false)} onSuccess={load} />
    <BookingModal isOpen={bookingOpen} onClose={() => setBookingOpen(false)} onBookingSuccess={load} />
  </DashboardShell>;
}
