'use client';
import { useLive } from '@/lib/live';
import {can} from '@/lib/permissions';

import React, { useState, useEffect } from 'react';
import { bookingPageSize, money } from '@/lib/booking-report';
import { crmService } from '@/lib/crm-service';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { BookingModal } from '@/components/bookings/BookingModal';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CheckCircle2, Plus, Building, User, DollarSign, ShieldCheck } from 'lucide-react';
import Link from 'next/link';

export default function BookingsPage() {
  const live = useLive('bookings');
  const [page, setPage] = useState(0);
  const [revision, refresh] = useState(0);
  const [report, setReport] = useState<Awaited<ReturnType<typeof crmService.getBookingPage>>>();
  const [failed, setFailed] = useState(false);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const reload = (next: number) => {
    setReport(undefined);
    setFailed(false);
    setPage(next);
    refresh((v) => v + 1);
  };
  useEffect(() => {
    let active = true;
    crmService
      .getBookingPage(page)
      .then((data) => {
        if (active) { setReport(data); setFailed(false); }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [page, revision, live]);
  const bookings = report?.rows ?? [];
  const totals = report?.totals ?? [];
  const amounts = (field: 'reserved' | 'tokens') =>
    totals.length
      ? totals.map((t) => (
          <div className="text-xl tabular-nums break-words" key={t.currency}>
            {money(t[field], t.currency)}
          </div>
        ))
      : '—';
  const pages = Math.ceil((report?.count ?? 0) / bookingPageSize);

  const headerActions = (
    <Button
      disabled={!can('book')} onClick={() => setIsBookingModalOpen(true)}
      size="sm"
      className="h-8 text-xs font-semibold flex items-center gap-1.5 shadow-2xs whitespace-nowrap"
    >
      <Plus className="h-3.5 w-3.5" />
      New Booking
    </Button>
  );

  return (
    <DashboardShell
      title="Bookings & Reservations"
      subtitle="Review booking history and confirmed amounts by currency."
      actionButton={headerActions}
    >
      <div className="space-y-5 sm:space-y-6">
        {failed ? (
          <div role="alert" className="space-y-3 rounded-xl border bg-card p-6 text-center">
            <p>Bookings unavailable. Check your connection and reporting access.</p>
            <Button onClick={() => reload(page)} variant="outline">
              Retry
            </Button>
          </div>
        ) : !report ? (
          <p role="status">Loading bookings…</p>
        ) : (
          <>
            <div className="grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
              <Card className="shadow-2xs">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Confirmed bookings
                  </CardTitle>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-foreground">
                    {totals.reduce((sum, t) => sum + t.count, 0)}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">Excludes cancellations</p>
                </CardContent>
              </Card>

              <Card className="shadow-2xs">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Reserved property value
                  </CardTitle>
                  <DollarSign className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-foreground">{amounts('reserved')}</div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Listing prices for confirmed bookings
                  </p>
                </CardContent>
              </Card>

              <Card className="shadow-2xs">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Recorded tokens
                  </CardTitle>
                  <DollarSign className="h-4 w-4 text-emerald-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-emerald-600">{amounts('tokens')}</div>
                  <p className="text-xs text-muted-foreground mt-1">Confirmed bookings only</p>
                </CardContent>
              </Card>
            </div>

            {totals.some((t) => t.estimated) && (
              <p className="text-xs text-muted-foreground">
                Older bookings use the listing price and currency at migration. These estimates are
                marked in the log.
              </p>
            )}
            <div className="rounded-lg border border-border bg-card shadow-2xs overflow-x-auto">
              {bookings.length === 0 ? (
                <div className="p-8 sm:p-12 text-center space-y-3 min-w-[280px]">
                  <ShieldCheck className="h-10 w-10 text-muted-foreground/60 mx-auto" />
                  <p className="text-sm text-foreground font-semibold">No units booked yet.</p>
                  <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                    Use the &quot;New Booking&quot; button or pick an available unit from the inventory
                    tab.
                  </p>
                </div>
              ) : (
                <div className="min-w-[760px]">
                  <Table>
                    <TableHeader className="bg-muted/40">
                      <TableRow>
                        <TableHead className="font-semibold text-foreground text-xs">
                          Booking ID
                        </TableHead>
                        <TableHead className="font-semibold text-foreground text-xs">
                          Customer / Lead
                        </TableHead>
                        <TableHead className="font-semibold text-foreground text-xs">
                          Property Unit
                        </TableHead>
                        <TableHead className="font-semibold text-foreground text-xs">Price</TableHead>
                        <TableHead className="font-semibold text-foreground text-xs">
                          Recorded token
                        </TableHead>
                        <TableHead className="font-semibold text-foreground text-xs">
                          Booked by
                        </TableHead>
                        <TableHead className="font-semibold text-foreground text-xs">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {bookings.map((booking) => (
                        <TableRow key={booking.id} className="hover:bg-muted/30">
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            <span className="font-semibold text-foreground">
                              {booking.id.replace('booking-', '#BK-')}
                            </span>
                              {can('documents')&&<Link prefetch={false} className="block text-xs text-primary" href={'/documents?kind=Booking&target='+booking.id}>Documents</Link>}
                            <span className="text-[10px] block">
                              {new Date(booking.booking_date).toLocaleDateString()}
                            </span>
                          </TableCell>

                          <TableCell>
                            {booking.lead ? (
                              <Link
                                href={`/leads/${booking.lead.id}`}
                                className="font-semibold text-foreground hover:text-primary text-xs block"
                              >
                                {booking.lead.first_name} {booking.lead.last_name}
                                <span className="text-[11px] text-muted-foreground font-normal block">
                                  {booking.lead.phone}
                                </span>
                              </Link>
                            ) : (
                              <span className="text-xs text-muted-foreground">Prospect</span>
                            )}
                          </TableCell>

                          <TableCell>
                            <div className="flex items-center gap-1.5 text-xs">
                              <Building className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              <div>
                                <span className="font-bold text-foreground">
                                  {booking.unit?.unit_number || 'Unit'}
                                </span>{' '}
                                <span className="text-muted-foreground">({booking.unit?.type})</span>
                                <span className="text-[11px] text-muted-foreground block truncate max-w-[150px]">
                                  {booking.unit?.building?.name || 'Main Tower'}
                                </span>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="text-xs font-semibold text-foreground">
                            {money(booking.reserved_price ?? booking.unit?.price ?? 0, booking.currency)}
                            {booking.estimated && (
                              <span className="block text-xs font-normal text-muted-foreground">
                                Price and currency estimated
                              </span>
                            )}
                          </TableCell>

                          <TableCell className="text-xs font-bold text-emerald-700">
                            {money(booking.booking_amount, booking.currency)}
                          </TableCell>

                          <TableCell className="text-xs text-muted-foreground">
                            <div className="flex items-center gap-1">
                              <User className="h-3 w-3 text-muted-foreground" />
                              <span>
                                {booking.agent_name || booking.booked_by_profile?.full_name || '—'}
                              </span>
                            </div>
                          </TableCell>

                          <TableCell>
                            <Badge
                              variant="outline"
                              className={
                                booking.status === 'Confirmed'
                                  ? 'text-emerald-700 dark:text-emerald-300'
                                  : 'text-muted-foreground'
                              }
                            >
                              {booking.status}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
            {pages > 1 && (
              <nav className="flex items-center justify-end gap-3 text-xs" aria-label="Booking pages">
                <Button variant="outline" disabled={!page} onClick={() => reload(page - 1)}>
                  Previous
                </Button>
                <span>
                  {page + 1} / {pages}
                </span>
                <Button variant="outline" disabled={page + 1 >= pages} onClick={() => reload(page + 1)}>
                  Next
                </Button>
              </nav>
            )}
          </>
        )}
      </div>

      <BookingModal
        isOpen={isBookingModalOpen}
        onClose={() => setIsBookingModalOpen(false)}
        onBookingSuccess={() => reload(0)}
      />
    </DashboardShell>
  );
}
