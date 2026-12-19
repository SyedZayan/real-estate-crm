import { z } from 'zod';

export const teamMemberSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  full_name: z.string(),
  role: z.enum(['admin', 'sales_rep', 'pending', 'inactive']),
  avatar_url: z.string().nullable(),
  phone: z.string().nullable(),
  project_access: z.array(
    z.object({
      project_id: z.string().uuid(),
      can_edit: z.boolean(),
    }),
  ),
  assigned_units_count: z.number().int().nonnegative(),
});

export const updateRoleBodySchema = z.object({
  role: z.enum(['admin', 'sales_rep', 'pending', 'inactive']),
});

export const updateProjectAccessBodySchema = z.object({
  user_id: z.string().uuid(),
  project_id: z.string().uuid(),
  grant: z.boolean(),
  can_edit: z.boolean().default(false),
});

export const assignUnitBodySchema = z.object({
  unit_id: z.string().uuid(),
  assigned_to: z.string().uuid().nullable(),
});

export const inviteMemberBodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  name: z.string().trim().min(1).max(100),
});
