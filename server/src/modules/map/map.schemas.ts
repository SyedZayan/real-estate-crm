import { z } from 'zod';
import { unitTypeEnum } from '../projects/projects.schemas.js';

export const mapSearchQuerySchema = z.object({
  sw_lat: z.coerce.number().min(-90).max(90).optional(),
  sw_lng: z.coerce.number().min(-180).max(180).optional(),
  ne_lat: z.coerce.number().min(-90).max(90).optional(),
  ne_lng: z.coerce.number().min(-180).max(180).optional(),
  city: z.string().trim().max(80).optional(),
  locality: z.string().trim().max(80).optional(),
  type: unitTypeEnum.optional(),
  purpose: z.enum(['Sale', 'Rent']).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  beds: z.coerce.number().int().min(0).max(100).optional(),
  baths: z.coerce.number().int().min(0).max(100).optional(),
  area: z.coerce.number().positive().optional(),
  min: z.coerce.number().nonnegative().optional(),
  max: z.coerce.number().positive().optional(),
});

export const upsertUnitLocationSchema = z.object({
  country: z.string().trim().min(2).max(80).default('Pakistan'),
  city: z.string().trim().min(2).max(80),
  neighborhood: z.string().trim().max(120).nullable().optional(),
  address: z.string().trim().max(250).nullable().optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  currency: z.string().regex(/^[A-Z]{3}$/).default('PKR'),
  purpose: z.enum(['Sale', 'Rent']).default('Sale'),
  bedrooms: z.number().int().min(0).max(100).nullable().optional(),
  bathrooms: z.number().int().min(0).max(100).nullable().optional(),
  images: z.array(z.string().min(1)).max(20).default([]),
});
