import type { Profile } from '@/lib/types/crm';
import { apiRequest, setApiToken } from './client';

export type SessionSnapshot = { user: Profile; changes: Record<string, string> };
export let initialChanges: SessionSnapshot['changes'] = {};

export const nodeAuthApi = {
  async login(email: string, password: string, factor?: string): Promise<Profile> {
    const res = await apiRequest<SessionSnapshot & { token: string }>('/auth/login', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ email, password, factor }),
    });
    initialChanges = res.changes ?? {};
    setApiToken(res.token);
    return res.user;
  },

  async signup(input: {
    code?: string;
    email: string;
    password: string;
    full_name: string;
    phone?: string;
  }): Promise<{ user: Profile; message: string }> {
    return apiRequest<{ user: Profile; message: string }>('/auth/signup', {
      method: 'POST',
      auth: false,
      body: JSON.stringify(input),
    });
  },

  async me(): Promise<Profile> {
    const res = await apiRequest<SessionSnapshot>('/auth/me', {cache:'no-store'});
    initialChanges = res.changes ?? {};
    return res.user;
  },

  async logout(): Promise<void> {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } finally {
      setApiToken(null);
    }
  },
};
