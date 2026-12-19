import { z } from 'zod';
import { unitTypeEnum } from '../projects/projects.schemas.js';

export const leadStageEnum = z.enum([
  'New',
  'Contacted',
  'Site Visit',
  'Interested',
  'Negotiation',
  'Booked',
  'Lost',
]);

export const leadPriorityEnum = z.enum(['Hot', 'Warm', 'Cold']);

export const leadSourceEnum = z.enum([
  'Website',
  'Walk-in',
  'Referral',
  'Social Media',
  'Real Estate Portal',
  'Cold Call',
]);

export const listLeadsQuerySchema = z.object({
  stage: leadStageEnum.optional(),
  priority: leadPriorityEnum.optional(),
  include_archived: z.coerce.boolean().default(false),
});

export const createLeadSchema = z.object({
  first_name: z.string().trim().min(1).max(80),
  last_name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().nullable().optional(),
  phone: z.string().trim().min(7).max(30),
  budget_currency: z.string().regex(/^[A-Z]{3}$/).default('PKR'),
  budget_min: z.number().nonnegative().default(0),
  budget_max: z.number().nonnegative().default(0),
  preferred_type: unitTypeEnum.nullable().optional(),
  desired_city: z.string().trim().max(80).nullable().optional(),
  locality: z.string().trim().max(80).nullable().optional(),
  purpose: z.enum(['Sale', 'Rent']).nullable().optional(),
  min_beds: z.number().int().min(0).max(50).nullable().optional(),
  min_baths: z.number().int().min(0).max(50).nullable().optional(),
  min_area: z.number().positive().nullable().optional(),
  priority: leadPriorityEnum.default('Warm'),
  source: leadSourceEnum.default('Website'),
  stage: leadStageEnum.default('New'),
  assigned_to: z.string().uuid().nullable().optional(),
});

export const updateLeadSchema = createLeadSchema.partial().extend({
  lost_reason: z.string().trim().max(300).nullable().optional(),
});

export const updateLeadStageSchema = z.object({
  stage: leadStageEnum,
  lost_reason: z.string().trim().max(300).nullable().optional(),
});

export const assignLeadSchema = z.object({
  assigned_to: z.string().uuid().nullable(),
});

export const createLeadNoteSchema = z.object({
  note: z.string().trim().min(1).max(2000),
  task_type: z.string().trim().max(60).nullable().optional(),
  follow_up_date: z.string().datetime().nullable().optional(),
});

export const logContactSchema = z.object({
  channel: z.enum(['call', 'whatsapp', 'email', 'sms']),
});
