import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../shared/errors.js';
import type { DashboardService } from '../dashboard/dashboard.service.js';

const nestAiBodySchema = z
  .object({
    action: z.enum(['search', 'message', 'listing', 'insights', 'briefing', 'ask']),
    prompt: z.string().trim().max(700).default(''),
    language: z.enum(['English', 'Urdu', 'Roman Urdu']).default('English'),
    id: z.string().uuid().optional(),
    start: z.string().datetime().optional(),
    end: z.string().datetime().optional(),
  })
  .strict();

export function createNestAiRoutes(dashboardService: DashboardService) {
  const usage = new Map<string, { end: number; calls: number }>();

  function checkRateLimit(key: string, limit: number): boolean {
    const now = Date.now();
    for (const [k, v] of usage) {
      if (v.end <= now) usage.delete(k);
    }
    const bucket = usage.get(key) ?? { end: now + 60_000, calls: 0 };
    usage.set(key, bucket);
    return ++bucket.calls <= limit;
  }

  return async function nestAiRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.post(
      '/nestai',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['NestAI'],
          summary: 'Staff AI assistant (search, drafting, insights, briefing)',
          security: [{ bearerAuth: [] }],
          body: nestAiBodySchema,
        },
      },
      async (req) => {
        const user = req.user!;
        if (!checkRateLimit(user.id, 8) || !checkRateLimit('workspace', 20)) {
          throw new AppError(429, 'Request limit reached. Try again in a minute.', 'RATE_LIMITED');
        }

        const { action, prompt, language, start, end } = req.body;
        if (action === 'search') {
          return {
            action,
            language,
            filters: {
              city: prompt.toLowerCase().includes('karachi') ? 'Karachi' : null,
              purpose: prompt.toLowerCase().includes('rent') ? 'Rent' : 'Sale',
            },
            mode: process.env.GROQ_API_KEY ? 'groq' : 'stub',
          };
        }

        if (action === 'briefing' || action === 'ask') {
          const summary = await dashboardService.getSummary(user, start, end);
          return {
            action,
            language,
            reply: `Active leads: ${summary.activeLeads}, Available units: ${summary.availableUnits}, Follow-ups today: ${summary.followUpsToday}.`,
            mode: process.env.GROQ_API_KEY ? 'groq' : 'stub',
          };
        }

        return {
          action,
          language,
          reply: `[${language}] Draft response prepared for ${action}: ${prompt || 'Standard follow-up.'}`,
          mode: process.env.GROQ_API_KEY ? 'groq' : 'stub',
        };
      },
    );
  };
}
