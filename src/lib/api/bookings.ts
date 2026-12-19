import type { Booking, BookingTotal, DashboardMetrics } from '@/lib/types/crm';
import { apiRequest } from './client';

export const nodeBookingsApi = {
  async list(page = 1, pageSize = 20) {
    return apiRequest<{ items: Booking[]; total: number }>(
      `/bookings?page=${page}&page_size=${pageSize}`,
    );
  },

  async totals() {
    const res = await apiRequest<{ totals: BookingTotal[] }>('/bookings/totals');
    return res.totals;
  },

  async bookUnit(payload: {
    lead_id: string;
    unit_id: string;
    booking_amount: number;
    notes?: string | null;
  }) {
    const res = await apiRequest<{ booking: Booking }>('/bookings', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.booking;
  },

  async dashboardSummary(dayStart?: string, dayEnd?: string) {
    const qs = new URLSearchParams();
    if (dayStart) qs.set('day_start', dayStart);
    if (dayEnd) qs.set('day_end', dayEnd);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest<DashboardMetrics>(`/dashboard/summary${suffix}`);
  },
};
