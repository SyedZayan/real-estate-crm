import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import {
  assignUnitBodySchema,
  inviteMemberBodySchema,
  teamMemberSchema,
  updateProjectAccessBodySchema,
  updateRoleBodySchema,
} from './team.schemas.js';
import type { TeamService } from './team.service.js';

export function createTeamRoutes(teamService: TeamService) {
  return async function teamRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.get(
      '/team/members',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Team'],
          summary: 'List all team members and project access (Director only)',
          security: [{ bearerAuth: [] }],
          response: {
            200: z.object({ members: z.array(teamMemberSchema) }),
          },
        },
      },
      async (req) => ({ members: await teamService.listMembers(req.user!.id) }),
    );

    server.get(
      '/team/reps',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Team'],
          summary: 'List active staff eligible for unit/lead assignment',
          security: [{ bearerAuth: [] }],
          response: {
            200: z.object({
              reps: z.array(
                z.object({
                  id: z.string().uuid(),
                  full_name: z.string(),
                  email: z.string().email(),
                  role: z.enum(['admin', 'sales_rep', 'pending', 'inactive']),
                }),
              ),
            }),
          },
        },
      },
      async () => ({ reps: await teamService.listListingReps() }),
    );

    server.patch(
      '/team/members/:id/role',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Team'],
          summary: 'Approve, promote, or deactivate a team member (Director only)',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          body: updateRoleBodySchema,
        },
      },
      async (req) => ({
        member: await teamService.updateRole(req.user!.id, req.params.id, req.body.role),
      }),
    );

    server.put(
      '/team/access',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Team'],
          summary: 'Grant or revoke project access for a user (Director only)',
          security: [{ bearerAuth: [] }],
          body: updateProjectAccessBodySchema,
        },
      },
      async (req) => teamService.setProjectAccess(req.user!.id, req.body),
    );

    server.put(
      '/team/assign',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Team'],
          summary: 'Assign or unassign a unit to a team member (Director only)',
          security: [{ bearerAuth: [] }],
          body: assignUnitBodySchema,
        },
      },
      async (req) => teamService.assignUnit(req.user!.id, req.body.unit_id, req.body.assigned_to),
    );

    server.post(
      '/team/invite',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Team'],
          summary: 'Invite a new staff member (Director only)',
          security: [{ bearerAuth: [] }],
          body: inviteMemberBodySchema,
        },
      },
      async (req, reply) => {
        const result = await teamService.inviteMember(req.user!.id, req.body.email, req.body.name);
        return reply.status(201).send(result);
      },
    );
  };
}
