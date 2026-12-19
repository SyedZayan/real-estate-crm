import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { ForbiddenError, NotFoundError } from '../../shared/errors.js';
import {
  readLocalMediaFile,
  saveLocalMediaFile,
  verifyMediaToken,
} from '../../shared/local-storage.js';
import {
  createBuildingSchema,
  createProjectInventorySchema,
  createUnitSchema,
  editListingSchema,
  editUnitMediaSchema,
  signReadUrlsSchema,
  signUploadSchema,
} from './projects.schemas.js';
import type { ProjectsService } from './projects.service.js';

export function createProjectsRoutes(projectsService: ProjectsService) {
  return async function projectsRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.get(
      '/projects',
      {
        preHandler: [requireAuth],
        schema: { tags: ['Projects'], summary: 'List authorized projects', security: [{ bearerAuth: [] }] },
      },
      async (req) => ({ projects: await projectsService.listProjects(req.user!) }),
    );

    server.post(
      '/projects',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Projects'],
          summary: 'Create a project (and optional initial building)',
          security: [{ bearerAuth: [] }],
          body: createProjectInventorySchema,
        },
      },
      async (req, reply) => {
        const result = await projectsService.createInventoryProject(req.user!, req.body);
        return reply.status(201).send(result);
      },
    );

    server.get(
      '/buildings',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Projects'],
          summary: 'List buildings in authorized projects',
          security: [{ bearerAuth: [] }],
          querystring: z.object({ project_id: z.string().uuid().optional() }),
        },
      },
      async (req) => ({
        buildings: await projectsService.listBuildings(req.user!, req.query.project_id),
      }),
    );

    server.post(
      '/buildings',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Projects'],
          summary: 'Create a building inside a project',
          security: [{ bearerAuth: [] }],
          body: createBuildingSchema,
        },
      },
      async (req, reply) => {
        const building = await projectsService.createBuilding(req.user!, req.body);
        return reply.status(201).send({ building });
      },
    );

    server.get(
      '/units',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Projects'],
          summary: 'List visible units',
          security: [{ bearerAuth: [] }],
          querystring: z.object({ building_id: z.string().uuid().optional() }),
        },
      },
      async (req) => ({ units: await projectsService.listUnits(req.user!, req.query.building_id) }),
    );

    server.post(
      '/units',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Projects'],
          summary: 'Create a unit inside a building',
          security: [{ bearerAuth: [] }],
          body: createUnitSchema,
        },
      },
      async (req, reply) => {
        const unit = await projectsService.createUnit(req.user!, req.body);
        return reply.status(201).send({ unit });
      },
    );

    server.patch(
      '/units/:id',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Projects'],
          summary: 'Edit unit listing details with optimistic concurrency check',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          body: editListingSchema,
        },
      },
      async (req) => ({ unit: await projectsService.editListing(req.user!, req.params.id, req.body) }),
    );

    server.patch(
      '/units/:id/media',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Projects'],
          summary: 'Update unit media references with optimistic concurrency check',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          body: editUnitMediaSchema,
        },
      },
      async (req) => ({ unit: await projectsService.editMedia(req.user!, req.params.id, req.body) }),
    );

    server.post(
      '/media/sign-upload',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Projects'],
          summary: 'Generate signed upload URL for unit/project media',
          security: [{ bearerAuth: [] }],
          body: signUploadSchema,
        },
      },
      async (req) => projectsService.signUploadUrl(req.body),
    );

    server.post(
      '/media/sign-urls',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Projects'],
          summary: 'Generate short-lived signed read URLs for private media',
          security: [{ bearerAuth: [] }],
          body: signReadUrlsSchema,
        },
      },
      async (req) => ({ urls: await projectsService.signReadUrls(req.body.paths) }),
    );

    server.put(
      '/media/upload',
      {
        schema: {
          tags: ['Projects'],
          summary: 'Upload file bytes using a signed upload token',
          querystring: z.object({ token: z.string().min(10) }),
        },
      },
      async (req, reply) => {
        const relativePath = verifyMediaToken(req.query.token, 'upload');
        if (!relativePath) throw new ForbiddenError('Invalid or expired upload token.');
        const body = req.body;
        const buffer = Buffer.isBuffer(body)
          ? body
          : typeof body === 'string'
            ? Buffer.from(body)
            : Buffer.from(JSON.stringify(body ?? ''));
        await saveLocalMediaFile(relativePath, buffer);
        return reply.status(200).send({ uploaded: true, path: relativePath });
      },
    );

    server.get(
      '/media/file',
      {
        schema: {
          tags: ['Projects'],
          summary: 'Download private media using a signed read token',
          querystring: z.object({ token: z.string().min(10) }),
        },
      },
      async (req, reply) => {
        const relativePath = verifyMediaToken(req.query.token, 'read');
        if (!relativePath) throw new ForbiddenError('Invalid or expired media token.');
        const file = await readLocalMediaFile(relativePath);
        if (!file) throw new NotFoundError('Media file not found.');
        return reply.type('application/octet-stream').send(file);
      },
    );
  };
}
