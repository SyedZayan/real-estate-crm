import { z } from 'zod';

export const visitStatusEnum = z.enum(['Scheduled', 'Completed', 'Cancelled', 'No show']);

export const createVisitSchema = z.object({
  lead_id: z.string().uuid(),
  unit_id: z.string().uuid(),
  agent: z.string().uuid().optional(),
  starts: z.string().datetime(),
  minutes: z.union([z.literal(30), z.literal(60), z.literal(90), z.literal(120)]).default(60),
  location: z.string().trim().min(1).max(180),
});

export const updateVisitSchema = z.object({
  expected_revision: z.number().int().min(1),
  agent: z.string().uuid().optional(),
  starts: z.string().datetime().optional(),
  minutes: z.union([z.literal(30), z.literal(60), z.literal(90), z.literal(120)]).optional(),
  location: z.string().trim().min(1).max(180).optional(),
  status: visitStatusEnum.default('Scheduled'),
  outcome: z.string().trim().max(800).nullable().optional(),
});
