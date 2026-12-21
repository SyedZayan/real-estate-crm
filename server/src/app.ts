import { trackChanges } from './modules/changes.js';
import { protectBrowser } from './production.js';
import { platform } from './modules/platform.js';
import { security, type Delivery } from './modules/security.js';
import { directory } from './modules/branches.js';
import { registerPortal } from './modules/portal.js';
import { registerDocuments } from './modules/documents.js';
import { registerActivation } from './modules/activation.js';
import { registerWorkspace } from './modules/workspace.js';
import { registerFiles } from './modules/files.js';
import { registerAssistant } from './modules/assistant.js';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { LogController } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { env } from './config/env.js';
import { errorHandler } from './shared/errors.js';
import { MemoryDatabase } from './shared/memory-db.js';
import { createPgPool } from './shared/pg.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { InMemoryAuthRepository } from './modules/auth/auth.memory.js';
import { PostgresAuthRepository } from './modules/auth/auth.postgres.js';
import { AuthService } from './modules/auth/auth.service.js';
import { createAuthRoutes } from './modules/auth/auth.routes.js';
import { InMemoryTeamRepository } from './modules/team/team.memory.js';
import { PostgresTeamRepository } from './modules/team/team.postgres.js';
import { TeamService } from './modules/team/team.service.js';
import { createTeamRoutes } from './modules/team/team.routes.js';
import { InMemoryProjectsRepository } from './modules/projects/projects.memory.js';
import { PostgresProjectsRepository } from './modules/projects/projects.postgres.js';
import { ProjectsService } from './modules/projects/projects.service.js';
import { createProjectsRoutes } from './modules/projects/projects.routes.js';
import { InMemoryMapRepository } from './modules/map/map.memory.js';
import { PostgresMapRepository } from './modules/map/map.postgres.js';
import { MapService } from './modules/map/map.service.js';
import { createMapRoutes } from './modules/map/map.routes.js';
import { InMemoryLeadsRepository } from './modules/leads/leads.memory.js';
import { PostgresLeadsRepository } from './modules/leads/leads.postgres.js';
import { LeadsService } from './modules/leads/leads.service.js';
import { createLeadsRoutes } from './modules/leads/leads.routes.js';
import { InMemoryFollowUpsRepository } from './modules/followups/followups.memory.js';
import { PostgresFollowUpsRepository } from './modules/followups/followups.postgres.js';
import { FollowUpsService } from './modules/followups/followups.service.js';
import { createFollowUpsRoutes } from './modules/followups/followups.routes.js';
import { InMemoryBookingsRepository } from './modules/bookings/bookings.memory.js';
import { PostgresBookingsRepository } from './modules/bookings/bookings.postgres.js';
import { BookingsService } from './modules/bookings/bookings.service.js';
import { createBookingsRoutes } from './modules/bookings/bookings.routes.js';
import { InMemorySharesRepository } from './modules/shares/shares.memory.js';
import { PostgresSharesRepository } from './modules/shares/shares.postgres.js';
import { SharesService } from './modules/shares/shares.service.js';
import { createSharesRoutes } from './modules/shares/shares.routes.js';
import {
  DashboardService,
  InMemoryDashboardRepository,
  PostgresDashboardRepository,
} from './modules/dashboard/dashboard.service.js';
import { createDashboardRoutes } from './modules/dashboard/dashboard.routes.js';
import { createNestAiRoutes } from './modules/nestai/nestai.routes.js';
import { InMemoryVisitsRepository } from './modules/visits/visits.memory.js';
import { PostgresVisitsRepository } from './modules/visits/visits.postgres.js';
import { VisitsService } from './modules/visits/visits.service.js';
import { createVisitsRoutes } from './modules/visits/visits.routes.js';
import { InMemoryPaymentsRepository } from './modules/payments/payments.memory.js';
import { PostgresPaymentsRepository } from './modules/payments/payments.postgres.js';
import { PaymentsService } from './modules/payments/payments.service.js';
import { createPaymentsRoutes } from './modules/payments/payments.routes.js';

export async function buildApp(
  testPool?: import('pg').Pool,
  factory?: (database: string) => import('pg').Pool,
  delivery?: Delivery,
) {
  const app = Fastify({
    trustProxy: env.NODE_ENV === 'production' ? '127.0.0.1' : false,
    requestTimeout: 90000,
    logger:
      env.NODE_ENV === 'test'
        ? false
        : {
            redact: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers["set-cookie"]',
              'req.url',
            ],
          },
    logController: new LogController({ disableRequestLogging: true }),
    routerOptions: { maxParamLength: 512 },
  });

  trackChanges(app);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);

  if (env.NODE_ENV === 'production') protectBrowser(app, env.CORS_ORIGIN);
  else {
    await app.register(cors, {
      origin: env.CORS_ORIGIN.split(',').map((item) => item.trim()),
      credentials: true,
    });

    await app.register(swagger, {
      openapi: {
        info: {
          title: 'NestCRM API',
          description: 'Standalone Node.js API for NestCRM',
          version: '0.1.0',
        },
        components: {
          securitySchemes: {
            bearerAuth: {
              type: 'http',
              scheme: 'bearer',
              bearerFormat: 'JWT',
            },
          },
        },
      },
      transform: jsonSchemaTransform,
    });

    await app.register(swaggerUi, {
      routePrefix: '/docs',
    });
  }
  const isPostgres = !!testPool || env.DATA_MODE === 'postgres';
  const pool = isPostgres ? (testPool ?? createPgPool()) : null;
  const db = isPostgres ? null : new MemoryDatabase();

  const branches = pool ? directory(pool, factory) : null;
  if (pool) {
    app.addHook('onClose', async () => {
      await branches!.close();
      await pool.end();
    });
  }

  const saas = pool && branches ? platform(pool, branches.open) : null;
  const authService = new AuthService(
    pool ? new PostgresAuthRepository(pool) : new InMemoryAuthRepository(db!),
  );
  const teamService = new TeamService(
    pool ? new PostgresTeamRepository(pool) : new InMemoryTeamRepository(db!),
  );
  const projectsService = new ProjectsService(
    pool ? new PostgresProjectsRepository(pool) : new InMemoryProjectsRepository(db!),
  );
  const mapService = new MapService(
    pool ? new PostgresMapRepository(pool) : new InMemoryMapRepository(db!),
  );
  const leadsService = new LeadsService(
    pool ? new PostgresLeadsRepository(pool) : new InMemoryLeadsRepository(db!),
  );
  const followUpsService = new FollowUpsService(
    pool ? new PostgresFollowUpsRepository(pool) : new InMemoryFollowUpsRepository(db!),
  );
  const bookingsService = new BookingsService(
    pool ? new PostgresBookingsRepository(pool) : new InMemoryBookingsRepository(db!),
  );
  const sharesService = new SharesService(
    pool ? new PostgresSharesRepository(pool) : new InMemorySharesRepository(db!),
  );
  const dashboardService = new DashboardService(
    pool ? new PostgresDashboardRepository(pool) : new InMemoryDashboardRepository(db!),
  );
  const visitsService = new VisitsService(
    pool ? new PostgresVisitsRepository(pool) : new InMemoryVisitsRepository(db!),
  );
  const paymentsService = new PaymentsService(
    pool ? new PostgresPaymentsRepository(pool) : new InMemoryPaymentsRepository(db!),
  );

  await app.register(
    async (v1) => {
      v1.get('/live', async () => ({ status: 'ok' }));
      if (!pool) await v1.register(healthRoutes);
      if (pool && saas) {
        saas.tenant(v1, pool);
        saas.admin(v1);
      }
      const guard = pool ? security(pool, pool, v1, delivery) : undefined;
      await v1.register(createAuthRoutes(authService, guard));
      if (pool) {
        v1.get('/health', async (_, reply) => {
          try {
            await pool.query(
              'select id from public.node_auth_credentials c join public.profiles p on p.id=c.user_id cross join public.platform_access limit 0',
            );
            return { status: 'ok', mode: 'postgres' };
          } catch {
            return reply.code(503).send({ status: 'unavailable' });
          }
        });
        branches!.register(v1, pool, true, guard!);
        registerWorkspace(v1, pool, guard!.revoke);
        registerActivation(v1, pool);
        registerFiles(v1, pool);
        registerDocuments(v1, pool);
        registerPortal(v1, pool);
        registerAssistant(v1, pool);
        return;
      }
      await v1.register(createTeamRoutes(teamService));
      await v1.register(createProjectsRoutes(projectsService));
      await v1.register(createMapRoutes(mapService));
      await v1.register(createLeadsRoutes(leadsService));
      await v1.register(createFollowUpsRoutes(followUpsService));
      await v1.register(createBookingsRoutes(bookingsService));
      await v1.register(createSharesRoutes(sharesService));
      await v1.register(createDashboardRoutes(dashboardService));
      await v1.register(createVisitsRoutes(visitsService));
      await v1.register(createPaymentsRoutes(paymentsService));
      await v1.register(createNestAiRoutes(dashboardService));
    },
    { prefix: '/api/v1' },
  );

  if (branches)
    await app.register(
      async (api) => {
        branches.route(api);
        const branch = branches.routed;
        saas!.tenant(api, branch);
        const guard = security(pool!, branch, api, delivery);
        await api.register(
          createAuthRoutes(new AuthService(new PostgresAuthRepository(branch)), guard),
        );
        branches.register(api, branch, false, guard);
        registerWorkspace(api, branch, guard.revoke);
        registerActivation(api, branch);
        registerFiles(api, branch);
        registerDocuments(api, branch);
        registerPortal(api, branch);
        registerAssistant(api, branch);
      },
      { prefix: '/api/v1/w/:branch' },
    );
  return app;
}
