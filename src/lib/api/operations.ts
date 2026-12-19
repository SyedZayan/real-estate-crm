import { apiRequest } from './client';

export const nodeOperationsApi = {
  async listFollowUps() {
    const res = await apiRequest<{ items: unknown[] }>('/follow-ups');
    return res.items;
  },

  async updateFollowUp(id: string, payload: Record<string, unknown>) {
    return apiRequest(`/follow-ups/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async listInbox() {
    return apiRequest<{ items: unknown[]; unread_count: number }>('/inbox');
  },

  async markNoticeRead(notice: string) {
    return apiRequest(`/inbox/${encodeURIComponent(notice)}/read`, { method: 'POST' });
  },

  async listVisits(status?: string) {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    const res = await apiRequest<{ visits: unknown[] }>(`/visits${qs}`);
    return res.visits;
  },

  async visitCounts(firstDay: string, zone = 'Asia/Karachi') {
    const res = await apiRequest<{ counts: Array<{ day: string; total: number }> }>(
      `/visits/counts?first_day=${encodeURIComponent(firstDay)}&zone=${encodeURIComponent(zone)}`,
    );
    return res.counts;
  },

  async scheduleVisit(payload: Record<string, unknown>) {
    return apiRequest('/visits', { method: 'POST', body: JSON.stringify(payload) });
  },

  async updateVisit(id: string, payload: Record<string, unknown>) {
    return apiRequest(`/visits/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  async listPaymentAccounts() {
    const res = await apiRequest<{ accounts: unknown[] }>('/payments/accounts');
    return res.accounts;
  },

  async getPaymentAccountDetails(bookingId: string) {
    return apiRequest<{ installments: unknown[]; receipts: unknown[] }>(
      `/payments/accounts/${bookingId}`,
    );
  },

  async planPayments(
    bookingId: string,
    payload: { months: number; first_due: string; credit_token: boolean },
  ) {
    return apiRequest(`/payments/accounts/${bookingId}/plan`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async recordPayment(
    bookingId: string,
    payload: { seq: number; amount: number; reference: string },
  ) {
    return apiRequest(`/payments/accounts/${bookingId}/receipts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
