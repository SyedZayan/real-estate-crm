import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { ClientShareRecord } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { PublicShareItem, PublicShareResponse, SharesRepository } from './shares.repository.js';

export class PostgresSharesRepository implements SharesRepository {
  constructor(private readonly pool: Pool) {}

  async listMine(ownerId: string): Promise<ClientShareRecord[]> {
    const { rows } = await this.pool.query<ClientShareRecord>(
      `SELECT token, owner_id, units, title, contact,
              expires_at::text, revoked_at::text, opens, created_at::text
       FROM public.client_shares WHERE owner_id = $1 ORDER BY created_at DESC`,
      [ownerId],
    );
    return rows;
  }

  async createShare(
    owner: AuthSessionUser,
    input: { units: string[]; title: string; contact: string; days: 1 | 3 | 7 },
  ): Promise<ClientShareRecord | 'NO_ELIGIBLE_UNITS'> {
    const eligibleRes = await this.pool.query<{ id: string }>(
      `SELECT u.id
       FROM public.units u
       JOIN public.buildings b ON b.id = u.building_id
       JOIN public.map_project_access a ON a.project_id = b.project_id AND a.user_id = $1
       WHERE u.id = ANY($2::uuid[])
         AND u.status = 'Available'
         AND ($3::text <> 'sales_rep' OR u.assigned_to = $1)`,
      [owner.id, input.units, owner.role],
    );
    const eligibleIds = eligibleRes.rows.map((r) => r.id);
    if (eligibleIds.length === 0) return 'NO_ELIGIBLE_UNITS';

    const { rows } = await this.pool.query<ClientShareRecord>(
      `INSERT INTO public.client_shares (token, owner_id, units, title, contact, expires_at)
       VALUES ($1, $2, $3::uuid[], $4, $5, now() + ($6 || ' days')::interval)
       RETURNING token, owner_id, units, title, contact,
                 expires_at::text, revoked_at::text, opens, created_at::text`,
      [randomUUID(), owner.id, eligibleIds, input.title, input.contact, String(input.days)],
    );
    return rows[0];
  }

  async revokeShare(ownerId: string, token: string): Promise<boolean | 'NOT_FOUND' | 'FORBIDDEN'> {
    const check = await this.pool.query<{ owner_id: string }>(
      `SELECT owner_id FROM public.client_shares WHERE token = $1 LIMIT 1`,
      [token],
    );
    const row = check.rows[0];
    if (!row) return 'NOT_FOUND';
    if (row.owner_id !== ownerId) return 'FORBIDDEN';
    await this.pool.query(`UPDATE public.client_shares SET revoked_at = now() WHERE token = $1`, [token]);
    return true;
  }

  async openPublicShare(token: string): Promise<PublicShareResponse | null> {
    const shareRes = await this.pool.query<ClientShareRecord & { agent_name: string; owner_role: string }>(
      `SELECT s.token, s.owner_id, s.units, s.title, s.contact,
              s.expires_at::text, s.revoked_at::text, s.opens, s.created_at::text,
              p.full_name AS agent_name, p.role AS owner_role
       FROM public.client_shares s
       JOIN public.profiles p ON p.id = s.owner_id
       WHERE s.token = $1
         AND s.revoked_at IS NULL
         AND s.expires_at > now()
         AND p.role IN ('admin', 'sales_rep')
       LIMIT 1`,
      [token],
    );
    const share = shareRes.rows[0];
    if (!share) return null;

    const itemsRes = await this.pool.query<PublicShareItem>(
      `SELECT u.id, u.unit_number, u.listing_name, u.type, u.floor,
              u.area_sqft::float8, u.price::float8,
              COALESCE(ul.currency, 'PKR') AS currency,
              COALESCE(ul.purpose, 'Sale') AS purpose,
              COALESCE(ul.city, 'Karachi') AS city,
              ul.neighborhood, ul.bedrooms, ul.bathrooms,
              COALESCE(ul.images, '{}'::text[]) AS images,
              round(ul.lat::numeric, 2)::float8 AS lat,
              round(ul.lng::numeric, 2)::float8 AS lng
       FROM public.units u
       JOIN public.buildings b ON b.id = u.building_id
       JOIN public.map_project_access a ON a.project_id = b.project_id AND a.user_id = $1
       LEFT JOIN public.unit_locations ul ON ul.unit_id = u.id
       WHERE u.id = ANY($2::uuid[])
         AND u.status = 'Available'
         AND ($3::text <> 'sales_rep' OR u.assigned_to = $1)`,
      [share.owner_id, share.units, share.owner_role],
    );

    if (itemsRes.rows.length === 0) return null;
    await this.pool.query(`UPDATE public.client_shares SET opens = opens + 1 WHERE token = $1`, [token]);

    return {
      token: share.token,
      title: share.title,
      contact: share.contact,
      agent_name: share.agent_name,
      expires_at: share.expires_at,
      items: itemsRes.rows,
    };
  }
}
