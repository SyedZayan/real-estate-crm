import 'dotenv/config';
import { z } from 'zod';

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(4000),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    CORS_ORIGIN: z.string().default('http://localhost:3000'),
    JWT_SECRET: z.string().min(16).default('dev-only-change-in-production-min-32-chars'),
    DATA_MODE: z.enum(['memory', 'postgres']).default('memory'),
    DATABASE_URL: z.string().url().optional(),
    DATABASE_SSL: z.enum(['true','false']).default('false').transform(v=>v==='true'),
    GROQ_API_KEY: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    if(val.NODE_ENV==='production'&&(val.DATA_MODE!=='postgres'||!process.env.JWT_SECRET||val.JWT_SECRET.length<32||val.JWT_SECRET.startsWith('dev-only')))ctx.addIssue({code:z.ZodIssueCode.custom,message:'Production requires postgres and an explicit strong JWT_SECRET of 32+ characters.'});
    if (val.DATA_MODE === 'postgres' && !val.DATABASE_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL is required when DATA_MODE=postgres.',
      });
    }
  });

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
