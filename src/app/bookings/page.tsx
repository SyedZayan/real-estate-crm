'use client';

import React, { useState, useEffect } from 'react';
import { Booking } from '@/lib/types/crm';
import { crmService } from '@/lib/crm-service';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { BookingModal } from '@/components/bookings/BookingModal';
import { Button } from '@/components/ui/button';
import { CrmBookingsTable } from '@/components/bookings/CrmBookingsTable';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  CheckCircle2,
  Plus,
  DollarSign,
} from 'lucide-react';

export default function BookingsPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);

  useEffect(() => {
    loadBookings();
  }, []);

  const loadBookings = async () => {
    const list = await crmService.getBookings();
    setBookings(list);
  };

  const totalClosedValue = bookings.reduce(
    (sum, b) => sum + (b.unit?.price || b.booking_amount),
    0
  );
  const totalTokensCollected = bookings.reduce((sum, b) => sum + b.booking_amount, 0);

  const headerActions = (
    <Button
      onClick={() => setIsBookingModalOpen(true)}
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
      subtitle="Complete transaction audit log of units secured with token advances."
      actionButton={headerActions}
    >
      <div className="space-y-5 sm:space-y-6">
        {/* Metric Cards */}
        <div className="grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          <Card className="shadow-2xs">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Total Closed Deals
              </CardTitle>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-foreground">
                {bookings.length} Units
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                All agreements finalized & verified
              </p>
            </CardContent>
          </Card>

          <Card className="shadow-2xs">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Total Inventory Value
              </CardTitle>
              <DollarSign className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-foreground">
                ${totalClosedValue.toLocaleString()}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Aggregate property value reserved
              </p>
            </CardContent>
          </Card>

          <Card className="shadow-2xs">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Secured Token Advances
              </CardTitle>
              <DollarSign className="h-4 w-4 text-emerald-600" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-emerald-600">
                ${totalTokensCollected.toLocaleString()}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Total non-refundable booking tokens
              </p>
            </CardContent>
          </Card>
        </div>

        <CrmBookingsTable bookings={bookings.map((booking) => ({
          id: booking.id, reference: booking.id.replace('booking-', '#BK-'), date: new Date(booking.booking_date).toLocaleDateString(), status: booking.status,
          lead: booking.lead && { href: "/leads/" + booking.lead.id, name: booking.lead.first_name + " " + booking.lead.last_name, phone: booking.lead.phone },
          property: booking.unit?.unit_number || 'Unit', type: booking.unit?.type, location: booking.unit?.building?.name || 'Main Tower',
          price: '$' + (booking.unit?.price.toLocaleString() || '—'), deposit: '$' + booking.booking_amount.toLocaleString(),
          agent: booking.booked_by_profile?.full_name?.split(' ')[0] || 'Sales Rep',
        }))} />
      </div>

      <BookingModal
        isOpen={isBookingModalOpen}
        onClose={() => setIsBookingModalOpen(false)}
        onBookingSuccess={() => loadBookings()}
      />
    </DashboardShell>
  );
}
