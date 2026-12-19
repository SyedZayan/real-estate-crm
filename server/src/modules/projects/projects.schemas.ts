import { z } from 'zod';

export const projectStatusEnum = z.enum([
  'Planning',
  'Under Construction',
  'Ready to Move',
  'Sold Out',
]);

export const unitTypeEnum = z.enum([
  '1BHK',
  '2BHK',
  '3BHK',
  '4BHK',
  'Penthouse',
  'Studio',
  'Villa',
]);

export const createProjectInventorySchema = z.object({
  name: z.string().trim().min(2).max(150),
  city: z.string().trim().min(2).max(80),
  location: z.string().trim().min(2).max(200),
  status: projectStatusEnum.default('Planning'),
  description: z.string().trim().max(2000).nullable().optional(),
  building_name: z.string().trim().min(1).max(120).optional(),
  total_floors: z.number().int().min(1).max(200).optional(),
});

export const createBuildingSchema = z.object({
  project_id: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  total_floors: z.number().int().min(1).max(200),
});

export const createUnitSchema = z.object({
  building_id: z.string().uuid(),
  unit_number: z.string().trim().min(1).max(40),
  listing_name: z.string().trim().max(150).nullable().optional(),
  type: unitTypeEnum,
  floor: z.number().int().min(0).max(200),
  area_sqft: z.number().positive(),
  price: z.number().positive(),
  assigned_to: z.string().uuid().nullable().optional(),
});

export const editListingSchema = z.object({
  expected_updated_at: z.string().datetime(),
  listing_name: z.string().trim().max(150).nullable().optional(),
  type: unitTypeEnum.optional(),
  floor: z.number().int().min(0).max(200).optional(),
  area_sqft: z.number().positive().optional(),
  price: z.number().positive().optional(),
  assigned_to: z.string().uuid().nullable().optional(),
});

export const editUnitMediaSchema = z.object({
  expected_updated_at: z.string().datetime(),
  media: z.array(z.string().min(1)).max(25),
});

export const signUploadSchema = z.object({
  unit_id: z.string().uuid().optional(),
  project_id: z.string().uuid().optional(),
  filename: z.string().trim().min(1).max(200),
  content_type: z.string().trim().min(3).max(100),
});

export const signReadUrlsSchema = z.object({
  paths: z.array(z.string().min(1)).min(1).max(50),
});
