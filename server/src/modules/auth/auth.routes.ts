import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import type { AuthService } from './auth.service.js';

const profileSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  full_name: z.string(),
  role: z.enum(['admin', 'sales_rep', 'pending', 'inactive']),
  avatar_url: z.string().nullable(),
  phone: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export function createAuthRoutes(authService: AuthService) {
  return async function authRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.post(
      '/auth/login',
      {
        schema: {
          tags: ['Auth'],
          summary: 'Sign in with email and password',
          body: z.object({
            email: z.string().trim().email(),
            password: z.string().min(6),
          }),
          response: {
            200: z.object({
              token: z.string(),
              user: profileSchema,
            }),
          },
        },
      },
      async (req) => authService.login(req.body.email, req.body.password),
    );

    server.post(
      '/auth/signup',
      {
        schema: {
          tags: ['Auth'],
          summary: 'Register a new staff account (starts as pending)',
          body: z.object({
            email: z.string().trim().email(),
            password: z.string().min(8).max(128),
            full_name: z.string().trim().min(2).max(100),
            phone: z.string().trim().max(30).nullable().optional(),
          }),
          response: {
            201: z.object({
              user: profileSchema,
              message: z.string(),
            }),
          },
        },
      },
      async (req, reply) => {
        const result = await authService.signup(req.body);
        return reply.status(201).send(result);
      },
    );

    server.get(
      '/auth/me',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Auth'],
          summary: 'Get the authenticated user profile',
          security: [{ bearerAuth: [] }],
          response: {
            200: z.object({ user: profileSchema }),
          },
        },
      },
      async (req) => ({ user: await authService.getMe(req.user!.id) }),
    );

    server.patch(
      '/auth/profile',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Auth'],
          summary: 'Update the authenticated user profile',
          security: [{ bearerAuth: [] }],
          body: z
            .object({
              full_name: z.string().trim().min(2).max(100).optional(),
              phone: z.string().trim().max(30).nullable().optional(),
              avatar_url: z.string().url().nullable().optional(),
            })
            .refine((val) => Object.keys(val).length > 0, {
              message: 'Provide at least one field to update.',
            }),
          response: {
            200: z.object({ user: profileSchema }),
          },
        },
      },
      async (req) => ({ user: await authService.updateProfile(req.user!.id, req.body) }),
    );

    server.patch(
      '/auth/password',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Auth'],
          summary: 'Change current password',
          security: [{ bearerAuth: [] }],
          body: z.object({
            current_password: z.string().min(1),
            new_password: z.string().min(8).max(128),
          }),
          response: {
            200: z.object({ updated: z.literal(true) }),
          },
        },
      },
      async (req) => {
        await authService.changePassword(
          req.user!.id,
          req.body.current_password,
          req.body.new_password,
        );
        return { updated: true as const };
      },
    );

    server.post(
      '/auth/logout',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Auth'],
          summary: 'Sign out current session',
          security: [{ bearerAuth: [] }],
          response: {
            200: z.object({ signedOut: z.literal(true) }),
          },
        },
      },
      async () => ({ signedOut: true as const }),
    );
  };
}
