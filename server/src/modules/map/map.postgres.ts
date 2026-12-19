import type { Pool } from 'pg';
import type { MapProjectAccessRecord, UnitLocationRecord } from '../../shared/memory-db.js';
import type { UserRole } from '../../shared/types.js';
import type { MapRepository, MapSearchFilters, MappedUnitView } from './map.repository.js';

export class PostgresMapRepository implements MapRepository {
  constructor(private readonly pool: Pool) {}

  async searchMappedUnits(
    userId: string,
    role: UserRole,
    filters: MapSearchFilters,
  ): Promise<MappedUnitView[]> {
    const { rows } = await this.pool.query<
      MappedUnitView['unit'] & {
        project_id: string;
        project_name: string;
        building_name: string;
        loc_country: string;
        loc_city: string;
        loc_neighborhood: string | null;
        loc_address: string | null;
        loc_lat: number;
        loc_lng: number;
        loc_currency: string;
        loc_purpose: 'Sale' | 'Rent';
        loc_bedrooms: number | null;
        loc_bathrooms: number | null;
        loc_images: string[];
      }
    >(
      `SELECT u.id, u.building_id, u.unit_number, u.listing_name, u.type, u.floor,
              u.area_sqft::float8, u.price::float8, u.status, u.assigned_to,
              COALESCE(u.media, '[]'::jsonb) AS media, u.created_at::text, u.updated_at::text,
              p.id AS project_id, p.name AS project_name, b.name AS building_name,
              ul.country AS loc_country, ul.city AS loc_city, ul.neighborhood AS loc_neighborhood,
              ul.address AS loc_address, ul.lat::float8 AS loc_lat, ul.lng::float8 AS loc_lng,
              ul.currency AS loc_currency, ul.purpose AS loc_purpose,
              ul.bedrooms AS loc_bedrooms, ul.bathrooms AS loc_bathrooms,
              COALESCE(ul.images, '[]'::jsonb) AS loc_images
       FROM public.unit_locations ul
       JOIN public.units u ON u.id = ul.unit_id
       JOIN public.buildings b ON b.id = u.building_id
       JOIN public.projects p ON p.id = b.project_id
       JOIN public.map_project_access a ON a.project_id = p.id AND a.user_id = $1
       WHERE ($2::text <> 'sales_rep' OR u.assigned_to = $1)
         AND ($3::float8 IS NULL OR ul.lat >= $3)
         AND ($4::float8 IS NULL OR ul.lat <= $4)
         AND ($5::float8 IS NULL OR ul.lng >= $5)
         AND ($6::float8 IS NULL OR ul.lng <= $6)
         AND ($7::text IS NULL OR lower(ul.city) = lower($7))
         AND ($8::text IS NULL OR lower(COALESCE(ul.neighborhood, '')) LIKE '%' || lower($8) || '%')
         AND ($9::text IS NULL OR u.type = $9)
         AND ($10::text IS NULL OR ul.purpose = $10)
         AND ($11::text IS NULL OR ul.currency = $11)
         AND ($12::int IS NULL OR COALESCE(ul.bedrooms, 0) >= $12)
         AND ($13::int IS NULL OR COALESCE(ul.bathrooms, 0) >= $13)
         AND ($14::float8 IS NULL OR u.area_sqft >= $14)
         AND ($15::float8 IS NULL OR u.price >= $15)
         AND ($16::float8 IS NULL OR u.price <= $16)`,
      [
        userId,
        role,
        filters.sw_lat ?? null,
        filters.ne_lat ?? null,
        filters.sw_lng ?? null,
        filters.ne_lng ?? null,
        filters.city ?? null,
        filters.locality ?? null,
        filters.type ?? null,
        filters.purpose ?? null,
        filters.currency ?? null,
        filters.beds ?? null,
        filters.baths ?? null,
        filters.area ?? null,
        filters.min ?? null,
        filters.max ?? null,
      ],
    );

    return rows.map((r) => ({
      project_id: r.project_id,
      project_name: r.project_name,
      building_name: r.building_name,
      unit: {
        id: r.id,
        building_id: r.building_id,
        unit_number: r.unit_number,
        listing_name: r.listing_name,
        type: r.type,
        floor: r.floor,
        area_sqft: r.area_sqft,
        price: r.price,
        status: r.status,
        assigned_to: r.assigned_to,
        media: r.media,
        created_at: r.created_at,
        updated_at: r.updated_at,
      },
      location: {
        unit_id: r.id,
        country: r.loc_country,
        city: r.loc_city,
        neighborhood: r.loc_neighborhood,
        address: r.loc_address,
        lat: r.loc_lat,
        lng: r.loc_lng,
        currency: r.loc_currency,
        purpose: r.loc_purpose,
        bedrooms: r.loc_bedrooms,
        bathrooms: r.loc_bathrooms,
        images: r.loc_images,
        updated_at: r.updated_at,
      },
    }));
  }

  async getLocation(unitId: string): Promise<UnitLocationRecord | null> {
    const { rows } = await this.pool.query<UnitLocationRecord>(
      `SELECT unit_id, country, city, neighborhood, address, lat::float8, lng::float8,
              currency, purpose, bedrooms, bathrooms, COALESCE(images, '[]'::jsonb) AS images,
              now()::text AS updated_at
       FROM public.unit_locations WHERE unit_id = $1 LIMIT 1`,
      [unitId],
    );
    return rows[0] ?? null;
  }

  async upsertLocation(
    unitId: string,
    input: Omit<UnitLocationRecord, 'unit_id' | 'updated_at'>,
  ): Promise<UnitLocationRecord | null> {
    const { rows } = await this.pool.query<UnitLocationRecord>(
      `INSERT INTO public.unit_locations
         (unit_id, country, city, neighborhood, address, lat, lng, currency, purpose, bedrooms, bathrooms, images)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
       ON CONFLICT (unit_id) DO UPDATE SET
         country = EXCLUDED.country,
         city = EXCLUDED.city,
         neighborhood = EXCLUDED.neighborhood,
         address = EXCLUDED.address,
         lat = EXCLUDED.lat,
         lng = EXCLUDED.lng,
         currency = EXCLUDED.currency,
         purpose = EXCLUDED.purpose,
         bedrooms = EXCLUDED.bedrooms,
         bathrooms = EXCLUDED.bathrooms,
         images = EXCLUDED.images
       RETURNING unit_id, country, city, neighborhood, address, lat::float8, lng::float8,
                 currency, purpose, bedrooms, bathrooms, COALESCE(images, '[]'::jsonb) AS images,
                 now()::text AS updated_at`,
      [
        unitId,
        input.country,
        input.city,
        input.neighborhood,
        input.address,
        input.lat,
        input.lng,
        input.currency,
        input.purpose,
        input.bedrooms,
        input.bathrooms,
        JSON.stringify(input.images),
      ],
    );
    return rows[0] ?? null;
  }

  async getPermissions(userId: string): Promise<MapProjectAccessRecord[]> {
    const { rows } = await this.pool.query<MapProjectAccessRecord>(
      `SELECT user_id, project_id, can_edit FROM public.map_project_access WHERE user_id = $1`,
      [userId],
    );
    return rows;
  }

  async canEditUnitLocation(
    userId: string,
    role: UserRole,
    unitId: string,
  ): Promise<'OK' | 'NOT_FOUND' | 'FORBIDDEN'> {
    const { rows } = await this.pool.query<{ assigned_to: string | null; can_edit: boolean }>(
      `SELECT u.assigned_to, COALESCE(a.can_edit, false) AS can_edit
       FROM public.units u
       JOIN public.buildings b ON b.id = u.building_id
       LEFT JOIN public.map_project_access a ON a.project_id = b.project_id AND a.user_id = $2
       WHERE u.id = $1 LIMIT 1`,
      [unitId, userId],
    );
    const row = rows[0];
    if (!row) return 'NOT_FOUND';
    if (row.can_edit || (role === 'sales_rep' && row.assigned_to === userId)) return 'OK';
    return 'FORBIDDEN';
  }
}
