import type { Profile } from '@/lib/types/crm';
import { apiRequest, setApiToken } from './client';

export const nodeAuthApi = {
  async login(email: string, password: string): Promise<Profile> {
    const res = await apiRequest<{ token: string; user: Profile }>('/auth/login', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ email, password }),
    });
    setApiToken(res.token);
    return res.user;
  },

  async signup(input: {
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
    const res = await apiRequest<{ user: Profile }>('/auth/me');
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
