import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { withTransaction } from '../../shared/pg.js';
import type { Profile } from '../../shared/types.js';
import type {
  AuthRepository,
  CreateUserInput,
  StoredUserRecord,
  UpdateProfileInput,
} from './auth.repository.js';

export class PostgresAuthRepository implements AuthRepository {
  constructor(private readonly pool: Pool) {}

  async findByEmail(email: string): Promise<StoredUserRecord | null> {
    const { rows } = await this.pool.query<Profile & { password_hash: string }>(
      `SELECT p.id, p.email, p.full_name, p.role, p.avatar_url, p.phone,
              p.created_at::text, p.updated_at::text, c.password_hash
       FROM public.profiles p
       JOIN public.node_auth_credentials c ON c.user_id = p.id
       WHERE lower(p.email) = lower($1)
       LIMIT 1`,
      [email.trim()],
    );
    const row = rows[0];
    if (!row) return null;
    const { password_hash, ...profile } = row;
    return { profile, passwordHash: password_hash };
  }

  async findById(id: string): Promise<StoredUserRecord | null> {
    const { rows } = await this.pool.query<Profile & { password_hash: string }>(
      `SELECT p.id, p.email, p.full_name, p.role, p.avatar_url, p.phone,
              p.created_at::text, p.updated_at::text,
              COALESCE(c.password_hash, '') AS password_hash
       FROM public.profiles p
       LEFT JOIN public.node_auth_credentials c ON c.user_id = p.id
       WHERE p.id = $1
       LIMIT 1`,
      [id],
    );
    const row = rows[0];
    if (!row) return null;
    const { password_hash, ...profile } = row;
    return { profile, passwordHash: password_hash };
  }

  async create(input: CreateUserInput): Promise<StoredUserRecord> {
    return withTransaction(this.pool, async (client) => {
      const id = randomUUID();
      const { rows } = await client.query<Profile>(
        `INSERT INTO public.profiles (id, email, full_name, phone, role)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, email, full_name, role, avatar_url, phone,
                   created_at::text, updated_at::text`,
        [id, input.email.trim().toLowerCase(), input.full_name.trim(), input.phone ?? null, input.role ?? 'pending'],
      );
      await client.query(
        `INSERT INTO public.node_auth_credentials (user_id, password_hash)
         VALUES ($1, $2)`,
        [id, input.passwordHash],
      );
      return { profile: rows[0], passwordHash: input.passwordHash };
    });
  }

  async updateProfile(id: string, patch: UpdateProfileInput): Promise<Profile | null> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (patch.full_name !== undefined) {
      fields.push(`full_name = $${idx++}`);
      values.push(patch.full_name);
    }
    if (patch.phone !== undefined) {
      fields.push(`phone = $${idx++}`);
      values.push(patch.phone);
    }
    if (patch.avatar_url !== undefined) {
      fields.push(`avatar_url = $${idx++}`);
      values.push(patch.avatar_url);
    }
    if (fields.length === 0) return (await this.findById(id))?.profile ?? null;

    fields.push(`updated_at = now()`);
    values.push(id);

    const { rows } = await this.pool.query<Profile>(
      `UPDATE public.profiles
       SET ${fields.join(', ')}
       WHERE id = $${idx}
       RETURNING id, email, full_name, role, avatar_url, phone,
                 created_at::text, updated_at::text`,
      values,
    );
    return rows[0] ?? null;
  }

  async updatePassword(id: string, passwordHash: string): Promise<boolean> {
    const res = await this.pool.query(
      `INSERT INTO public.node_auth_credentials (user_id, password_hash, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now()`,
      [id, passwordHash],
    );
    return (res.rowCount ?? 0) > 0;
  }
}
