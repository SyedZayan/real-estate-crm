import { z } from 'zod';

export const agencySlug = z.string().min(3).max(63).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const agencyInput = z.object({
  name: z.string().trim().min(2).max(100),
  slug: agencySlug,
}).strict();
