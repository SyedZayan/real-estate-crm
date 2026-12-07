import type { Lead } from '@/lib/types/crm';

export type PipelineLead = Pick<Lead, 'id' | 'first_name' | 'last_name' | 'phone' | 'email' | 'stage' | 'preferred_type'> & {
  budget_min?: number;
  budget_max?: number;
  source?: Lead['source'];
  assigned_profile?: { full_name: string } | null;
};
