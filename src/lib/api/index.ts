import { apiRequest } from './client';
import { nodeAuthApi } from './auth';
import { nodeBookingsApi } from './bookings';
import { nodeLeadsApi } from './leads';
import { nodeOperationsApi } from './operations';
import { nodeProjectsApi } from './projects';

export const nodeTeamApi = {
  async listMembers() {
    const res = await apiRequest<{ members: unknown[] }>('/team/members');
    return res.members;
  },
  async listReps() {
    const res = await apiRequest<{ reps: unknown[] }>('/team/reps');
    return res.reps;
  },
  async updateRole(userId: string, role: string) {
    return apiRequest(`/team/members/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },
  async setProjectAccess(payload: {
    user_id: string;
    project_id: string;
    grant: boolean;
    can_edit: boolean;
  }) {
    return apiRequest('/team/access', { method: 'PUT', body: JSON.stringify(payload) });
  },
  async assignUnit(unit_id: string, assigned_to: string | null) {
    return apiRequest('/team/assign', {
      method: 'PUT',
      body: JSON.stringify({ unit_id, assigned_to }),
    });
  },
  async invite(email: string, name: string) {
    return apiRequest('/team/invite', { method: 'POST', body: JSON.stringify({ email, name }) });
  },
  async listShares() {
    const res = await apiRequest<{ shares: unknown[] }>('/shares');
    return res.shares;
  },
  async createShare(payload: { units: string[]; title: string; contact: string; days: 1 | 3 | 7 }) {
    return apiRequest('/shares', { method: 'POST', body: JSON.stringify(payload) });
  },
  async revokeShare(token: string) {
    return apiRequest(`/shares/${token}`, { method: 'DELETE' });
  },
  async openPublicShare(token: string) {
    return apiRequest(`/public/shares/${token}`, { auth: false });
  },
  async nestAi(payload: {
    action: 'search' | 'message' | 'listing' | 'insights' | 'briefing' | 'ask';
    prompt?: string;
    language?: 'English' | 'Urdu' | 'Roman Urdu';
    id?: string;
    start?: string;
    end?: string;
  }) {
    return apiRequest('/nestai', { method: 'POST', body: JSON.stringify(payload) });
  },
};

export const nodeApi = {
  auth: nodeAuthApi,
  leads: nodeLeadsApi,
  projects: nodeProjectsApi,
  bookings: nodeBookingsApi,
  operations: nodeOperationsApi,
  team: nodeTeamApi,
};
