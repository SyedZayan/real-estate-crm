import type { Lead, LeadNote, LeadPriority, LeadStage } from '@/lib/types/crm';
import { apiRequest } from './client';

export const nodeLeadsApi = {
  async list(filters?: { stage?: LeadStage; priority?: LeadPriority; include_archived?: boolean }) {
    const qs = new URLSearchParams();
    if (filters?.stage) qs.set('stage', filters.stage);
    if (filters?.priority) qs.set('priority', filters.priority);
    if (filters?.include_archived) qs.set('include_archived', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await apiRequest<{ leads: Lead[] }>(`/leads${suffix}`);
    return res.leads;
  },

  async getById(id: string) {
    const res = await apiRequest<{ lead: Lead }>(`/leads/${id}`);
    return res.lead;
  },

  async create(payload: Record<string, unknown>) {
    const res = await apiRequest<{ lead: Lead }>('/leads', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.lead;
  },

  async update(id: string, patch: Record<string, unknown>) {
    const res = await apiRequest<{ lead: Lead }>(`/leads/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return res.lead;
  },

  async updateStage(id: string, stage: LeadStage, lost_reason?: string | null) {
    const res = await apiRequest<{ lead: Lead }>(`/leads/${id}/stage`, {
      method: 'PATCH',
      body: JSON.stringify({ stage, lost_reason }),
    });
    return res.lead;
  },

  async assign(id: string, assigned_to: string | null) {
    const res = await apiRequest<{ lead: Lead }>(`/leads/${id}/assign`, {
      method: 'PATCH',
      body: JSON.stringify({ assigned_to }),
    });
    return res.lead;
  },

  async archive(id: string) {
    const res = await apiRequest<{ lead: Lead }>(`/leads/${id}/archive`, { method: 'POST' });
    return res.lead;
  },

  async listNotes(id: string) {
    const res = await apiRequest<{ notes: LeadNote[] }>(`/leads/${id}/notes`);
    return res.notes;
  },

  async addNote(id: string, payload: { note: string; task_type?: string | null; follow_up_date?: string | null }) {
    const res = await apiRequest<{ note: LeadNote }>(`/leads/${id}/notes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.note;
  },

  async listActivity(id: string) {
    const res = await apiRequest<{ activity: unknown[] }>(`/leads/${id}/activity`);
    return res.activity;
  },

  async logContact(id: string, channel: 'call' | 'whatsapp' | 'email' | 'sms') {
    return apiRequest(`/leads/${id}/contact-log`, {
      method: 'POST',
      body: JSON.stringify({ channel }),
    });
  },

  async matchProperties(id: string, skip = 0) {
    const res = await apiRequest<{ matches: unknown[] }>(`/leads/${id}/matches?skip=${skip}`);
    return res.matches;
  },
};
