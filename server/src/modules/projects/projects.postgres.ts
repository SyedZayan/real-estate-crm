import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type {
  BuildingRecord,
  ProjectRecord,
  ProjectStatus,
  UnitRecord,
  UnitType,
} from '../../shared/memory-db.js';
import { withTransaction } from '../../shared/pg.js';
import type { UserRole } from '../../shared/types.js';
import type { ProjectsRepository } from './projects.repository.js';

export class PostgresProjectsRepository implements ProjectsRepository {
  constructor(private readonly pool: Pool) {}

  async hasProjectAccess(userId: string, projectId: string, requireEdit = false): Promise<boolean> {
    const { rows } = await this.pool.query<{ ok: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM public.map_project_access
         WHERE user_id = $1 AND project_id = $2 AND ($3 = false OR can_edit = true)
       ) AS ok`,
      [userId, projectId, requireEdit],
    );
    return Boolean(rows[0]?.ok);
  }

  async listProjects(userId: string, _role: UserRole): Promise<ProjectRecord[]> {
    const { rows } = await this.pool.query<ProjectRecord>(
      `SELECT p.id, p.name, p.city, p.location, p.status, p.description,
              p.featured_image, COALESCE(pm.media, '[]'::jsonb) AS media,
              p.created_at::text, p.updated_at::text
       FROM public.projects p
       JOIN public.map_project_access a ON a.project_id = p.id AND a.user_id = $1
       LEFT JOIN public.project_media pm ON pm.id = p.id
       ORDER BY p.created_at DESC`,
      [userId],
    );
    return rows;
  }

  async createInventoryProject(
    actorId: string,
    input: {
      name: string;
      city: string;
      location: string;
      status: ProjectStatus;
      description: string | null;
      building_name?: string;
      total_floors?: number;
    },
  ): Promise<{ project: ProjectRecord; building: BuildingRecord | null }> {
    return withTransaction(this.pool, async (client) => {
      const projectId = randomUUID();
      const { rows: projRows } = await client.query<ProjectRecord>(
        `INSERT INTO public.projects (id, name, city, location, status, description)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, name, city, location, status, description, featured_image,
                   '[]'::json AS media, created_at::text, updated_at::text`,
        [projectId, input.name, input.city, input.location, input.status, input.description],
      );
      await client.query(
        `INSERT INTO public.map_project_access (user_id, project_id, can_edit)
         VALUES ($1, $2, true)`,
        [actorId, projectId],
      );

      let building: BuildingRecord | null = null;
      if (input.building_name) {
        const { rows: bRows } = await client.query<BuildingRecord>(
          `INSERT INTO public.buildings (id, project_id, name, total_floors)
           VALUES ($1, $2, $3, $4)
           RETURNING id, project_id, name, total_floors, created_at::text`,
          [randomUUID(), projectId, input.building_name, input.total_floors ?? 10],
        );
        building = bRows[0];
      }
      return { project: projRows[0], building };
    });
  }

  async listBuildings(userId: string, _role: UserRole, projectId?: string): Promise<BuildingRecord[]> {
    const { rows } = await this.pool.query<BuildingRecord>(
      `SELECT b.id, b.project_id, b.name, b.total_floors, b.created_at::text
       FROM public.buildings b
       JOIN public.map_project_access a ON a.project_id = b.project_id AND a.user_id = $1
       WHERE ($2::uuid IS NULL OR b.project_id = $2)
       ORDER BY b.created_at ASC`,
      [userId, projectId ?? null],
    );
    return rows;
  }

  async createBuilding(input: {
    project_id: string;
    name: string;
    total_floors: number;
  }): Promise<BuildingRecord | null> {
    const { rows } = await this.pool.query<BuildingRecord>(
      `INSERT INTO public.buildings (id, project_id, name, total_floors)
       VALUES ($1, $2, $3, $4)
       RETURNING id, project_id, name, total_floors, created_at::text`,
      [randomUUID(), input.project_id, input.name, input.total_floors],
    );
    return rows[0] ?? null;
  }

  async listUnits(userId: string, role: UserRole, buildingId?: string): Promise<UnitRecord[]> {
    const { rows } = await this.pool.query<UnitRecord>(
      `SELECT u.id, u.building_id, u.unit_number, u.listing_name, u.type, u.floor,
              u.area_sqft::float8, u.price::float8, u.status, u.assigned_to,
              COALESCE(u.media, '[]'::jsonb) AS media,
              u.created_at::text, u.updated_at::text
       FROM public.units u
       JOIN public.buildings b ON b.id = u.building_id
       JOIN public.map_project_access a ON a.project_id = b.project_id AND a.user_id = $1
       WHERE ($2::uuid IS NULL OR u.building_id = $2)
         AND ($3::text <> 'sales_rep' OR u.assigned_to = $1)
       ORDER BY u.created_at DESC`,
      [userId, buildingId ?? null, role],
    );
    return rows;
  }

  async findUnitById(unitId: string): Promise<(UnitRecord & { project_id: string }) | null> {
    const { rows } = await this.pool.query<UnitRecord & { project_id: string }>(
      `SELECT u.id, u.building_id, u.unit_number, u.listing_name, u.type, u.floor,
              u.area_sqft::float8, u.price::float8, u.status, u.assigned_to,
              COALESCE(u.media, '[]'::jsonb) AS media,
              u.created_at::text, u.updated_at::text, b.project_id
       FROM public.units u
       JOIN public.buildings b ON b.id = u.building_id
       WHERE u.id = $1 LIMIT 1`,
      [unitId],
    );
    return rows[0] ?? null;
  }

  async createUnit(input: {
    building_id: string;
    unit_number: string;
    listing_name: string | null;
    type: UnitType;
    floor: number;
    area_sqft: number;
    price: number;
    assigned_to: string | null;
  }): Promise<UnitRecord | 'DUPLICATE_UNIT' | null> {
    try {
      const { rows } = await this.pool.query<UnitRecord>(
        `INSERT INTO public.units
           (id, building_id, unit_number, listing_name, type, floor, area_sqft, price, status, assigned_to)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Available', $9)
         RETURNING id, building_id, unit_number, listing_name, type, floor,
                   area_sqft::float8, price::float8, status, assigned_to,
                   COALESCE(media, '[]'::jsonb) AS media,
                   created_at::text, updated_at::text`,
        [
          randomUUID(),
          input.building_id,
          input.unit_number,
          input.listing_name,
          input.type,
          input.floor,
          input.area_sqft,
          input.price,
          input.assigned_to,
        ],
      );
      return rows[0] ?? null;
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr.code === '23505') return 'DUPLICATE_UNIT';
      if (pgErr.code === '23503') return null;
      throw err;
    }
  }

  async editListing(
    unitId: string,
    expectedUpdatedAt: string,
    patch: Partial<
      Pick<UnitRecord, 'listing_name' | 'type' | 'floor' | 'area_sqft' | 'price' | 'assigned_to'>
    >,
  ): Promise<UnitRecord | 'CONFLICT' | null> {
    const { rows } = await this.pool.query<UnitRecord>(
      `UPDATE public.units
       SET listing_name = COALESCE($3, listing_name),
           type = COALESCE($4, type),
           floor = COALESCE($5, floor),
           area_sqft = COALESCE($6, area_sqft),
           price = COALESCE($7, price),
           assigned_to = COALESCE($8, assigned_to),
           updated_at = now()
       WHERE id = $1 AND updated_at = $2::timestamptz
       RETURNING id, building_id, unit_number, listing_name, type, floor,
                 area_sqft::float8, price::float8, status, assigned_to,
                 COALESCE(media, '[]'::jsonb) AS media,
                 created_at::text, updated_at::text`,
      [
        unitId,
        expectedUpdatedAt,
        patch.listing_name ?? null,
        patch.type ?? null,
        patch.floor ?? null,
        patch.area_sqft ?? null,
        patch.price ?? null,
        patch.assigned_to ?? null,
      ],
    );
    if (rows[0]) return rows[0];
    const exists = await this.pool.query(`SELECT 1 FROM public.units WHERE id = $1`, [unitId]);
    return exists.rowCount ? 'CONFLICT' : null;
  }

  async editMedia(
    unitId: string,
    expectedUpdatedAt: string,
    media: string[],
  ): Promise<UnitRecord | 'CONFLICT' | null> {
    const { rows } = await this.pool.query<UnitRecord>(
      `UPDATE public.units
       SET media = $3::jsonb, updated_at = now()
       WHERE id = $1 AND updated_at = $2::timestamptz
       RETURNING id, building_id, unit_number, listing_name, type, floor,
                 area_sqft::float8, price::float8, status, assigned_to,
                 COALESCE(media, '[]'::jsonb) AS media,
                 created_at::text, updated_at::text`,
      [unitId, expectedUpdatedAt, JSON.stringify(media)],
    );
    if (rows[0]) return rows[0];
    const exists = await this.pool.query(`SELECT 1 FROM public.units WHERE id = $1`, [unitId]);
    return exists.rowCount ? 'CONFLICT' : null;
  }
}
