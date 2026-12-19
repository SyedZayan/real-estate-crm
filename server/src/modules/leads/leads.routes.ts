import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import {
  assignLeadSchema,
  createLeadNoteSchema,
  createLeadSchema,
  listLeadsQuerySchema,
  logContactSchema,
  updateLeadSchema,
  updateLeadStageSchema,
} from './leads.schemas.js';
import type { LeadsService } from './leads.service.js';

export function createLeadsRoutes(leadsService: LeadsService) {
  return async function leadsRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.get(
      '/leads',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'List leads visible to current user',
          security: [{ bearerAuth: [] }],
          querystring: listLeadsQuerySchema,
        },
      },
      async (req) => ({ leads: await leadsService.list(req.user!, req.query) }),
    );

    server.post(
      '/leads',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'Create a new lead (enforces duplicate phone/email check)',
          security: [{ bearerAuth: [] }],
          body: createLeadSchema,
        },
      },
      async (req, reply) => {
        const lead = await leadsService.create(req.user!, req.body);
        return reply.status(201).send({ lead });
      },
    );

    server.get(
      '/leads/:id',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'Get lead details',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
        },
      },
      async (req) => ({ lead: await leadsService.getById(req.user!, req.params.id) }),
    );

    server.patch(
      '/leads/:id',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'Update lead fields',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          body: updateLeadSchema,
        },
      },
      async (req) => ({ lead: await leadsService.update(req.user!, req.params.id, req.body) }),
    );

    server.patch(
      '/leads/:id/stage',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'Update lead pipeline stage',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          body: updateLeadStageSchema,
        },
      },
      async (req) => ({
        lead: await leadsService.updateStage(
          req.user!,
          req.params.id,
          req.body.stage,
          req.body.lost_reason,
        ),
      }),
    );

    server.patch(
      '/leads/:id/assign',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'Assign or unassign a lead (Director only)',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          body: assignLeadSchema,
        },
      },
      async (req) => ({
        lead: await leadsService.assign(req.user!, req.params.id, req.body.assigned_to),
      }),
    );

    server.post(
      '/leads/:id/archive',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'Archive a lead while preserving history',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
        },
      },
      async (req) => ({ lead: await leadsService.archive(req.user!, req.params.id) }),
    );

    server.get(
      '/leads/:id/notes',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'List notes and follow-ups for a lead',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
        },
      },
      async (req) => ({ notes: await leadsService.listNotes(req.user!, req.params.id) }),
    );

    server.post(
      '/leads/:id/notes',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'Add a note or scheduled follow-up to a lead',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          body: createLeadNoteSchema,
        },
      },
      async (req, reply) => {
        const note = await leadsService.addNote(req.user!, req.params.id, req.body);
        return reply.status(201).send({ note });
      },
    );

    server.get(
      '/leads/:id/activity',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'Get audit timeline for a lead',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
        },
      },
      async (req) => ({ activity: await leadsService.listActivity(req.user!, req.params.id) }),
    );

    server.post(
      '/leads/:id/contact-log',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'Record a staff contact action on a lead',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          body: logContactSchema,
        },
      },
      async (req, reply) => {
        const entry = await leadsService.logContact(req.user!, req.params.id, req.body.channel);
        return reply.status(201).send({ activity: entry });
      },
    );

    server.get(
      '/leads/:id/matches',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Leads'],
          summary: 'Match available mapped properties against lead preferences',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          querystring: z.object({ skip: z.coerce.number().int().min(0).default(0) }),
        },
      },
      async (req) => ({
        matches: await leadsService.matchProperties(req.user!, req.params.id, req.query.skip),
      }),
    );
  };
}
