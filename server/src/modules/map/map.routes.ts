import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { mapSearchQuerySchema, upsertUnitLocationSchema } from './map.schemas.js';
import type { MapService } from './map.service.js';

export function createMapRoutes(mapService: MapService) {
  return async function mapRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.get(
      '/map/units',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Map'],
          summary: 'Search mapped units by bounding box and filters',
          security: [{ bearerAuth: [] }],
          querystring: mapSearchQuerySchema,
        },
      },
      async (req) => ({ units: await mapService.searchMappedUnits(req.user!, req.query) }),
    );

    server.get(
      '/map/units/:id/location',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Map'],
          summary: 'Get map location details for a unit',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
        },
      },
      async (req) => ({ location: await mapService.getLocation(req.params.id) }),
    );

    server.put(
      '/map/units/:id/location',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Map'],
          summary: 'Create or update map pin and listing metadata for a unit',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          body: upsertUnitLocationSchema,
        },
      },
      async (req) => ({
        location: await mapService.upsertLocation(req.user!, req.params.id, req.body),
      }),
    );

    server.get(
      '/map/permissions',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Map'],
          summary: 'List current user map project permissions',
          security: [{ bearerAuth: [] }],
        },
      },
      async (req) => ({ permissions: await mapService.getPermissions(req.user!) }),
    );
  };
}
