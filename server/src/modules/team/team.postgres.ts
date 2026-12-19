import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { withTransaction } from '../../shared/pg.js';
import type { Profile, UserRole } from '../../shared/types.js';
import { hashPassword } from '../auth/auth.memory.js';
import type { TeamMemberView, TeamRepository } from './team.repository.js';

export class PostgresTeamRepository implements TeamRepository {
  constructor(private readonly pool: Pool) {}

  async isDirector(userId: string): Promise<boolean> {
    const { rows } = await this.pool.query<{ ok: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM public.profiles p
         JOIN public.map_project_access a ON a.user_id = p.id
         WHERE p.id = $1 AND p.role = 'admin' AND a.can_edit = true
       ) AS ok`,
      [userId],
    );
    return Boolean(rows[0]?.ok);
  }

  async listMembers(): Promise<TeamMemberView[]> {
    const { rows } = await this.pool.query<
      Profile & {
        project_access: Array<{ project_id: string; can_edit: boolean }>;
        assigned_units_count: number;
      }
    >(
      `SELECT p.id, p.email, p.full_name, p.role, p.avatar_url, p.phone,
              p.created_at::text, p.updated_at::text,
              COALESCE(
                (SELECT json_agg(json_build_object('project_id', a.project_id, 'can_edit', a.can_edit))
                 FROM public.map_project_access a WHERE a.user_id = p.id),
                '[]'::json
              ) AS project_access,
              (SELECT count(*)::int FROM public.units u WHERE u.assigned_to = p.id) AS assigned_units_count
       FROM public.profiles p
       ORDER BY p.created_at DESC`,
    );
    return rows;
  }

  async listListingReps(): Promise<Array<Pick<Profile, 'id' | 'full_name' | 'email' | 'role'>>> {
    const { rows } = await this.pool.query<Pick<Profile, 'id' | 'full_name' | 'email' | 'role'>>(
      `SELECT id, full_name, email, role
       FROM public.profiles
       WHERE role IN ('admin', 'sales_rep')
       ORDER BY full_name ASC`,
    );
    return rows;
  }

  async updateRole(userId: string, role: UserRole): Promise<Profile | null> {
    const { rows } = await this.pool.query<Profile>(
      `UPDATE public.profiles
       SET role = $2, updated_at = now()
       WHERE id = $1
       RETURNING id, email, full_name, role, avatar_url, phone,
                 created_at::text, updated_at::text`,
      [userId, role],
    );
    return rows[0] ?? null;
  }

  async setProjectAccess(input: {
    user_id: string;
    project_id: string;
    grant: boolean;
    can_edit: boolean;
  }): Promise<boolean> {
    return withTransaction(this.pool, async (client) => {
      await client.query(
        `DELETE FROM public.map_project_access WHERE user_id = $1 AND project_id = $2`,
        [input.user_id, input.project_id],
      );
      if (input.grant) {
        await client.query(
          `INSERT INTO public.map_project_access (user_id, project_id, can_edit)
           VALUES ($1, $2, $3)`,
          [input.user_id, input.project_id, input.can_edit],
        );
      }
      return true;
    });
  }

  async assignUnit(unitId: string, assignedTo: string | null): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE public.units SET assigned_to = $2, updated_at = now() WHERE id = $1`,
      [unitId, assignedTo],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async findByEmail(email: string): Promise<Profile | null> {
    const { rows } = await this.pool.query<Profile>(
      `SELECT id, email, full_name, role, avatar_url, phone,
              created_at::text, updated_at::text
       FROM public.profiles WHERE lower(email) = lower($1) LIMIT 1`,
      [email.trim()],
    );
    return rows[0] ?? null;
  }

  async createPendingInvite(email: string, fullName: string): Promise<Profile> {
    return withTransaction(this.pool, async (client) => {
      const id = randomUUID();
      const { rows } = await client.query<Profile>(
        `INSERT INTO public.profiles (id, email, full_name, role)
         VALUES ($1, $2, $3, 'pending')
         RETURNING id, email, full_name, role, avatar_url, phone,
                   created_at::text, updated_at::text`,
        [id, email.trim().toLowerCase(), fullName.trim()],
      );
      await client.query(
        `INSERT INTO public.node_auth_credentials (user_id, password_hash)
         VALUES ($1, $2)`,
        [id, hashPassword(randomUUID())],
      );
      return rows[0];
    });
  }
}
