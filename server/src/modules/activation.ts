import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { withTransaction } from '../shared/pg.js';
import { BadRequestError, ForbiddenError } from '../shared/errors.js';
import { hashPassword } from './auth/auth.memory.js';
const digest = (secret: string) => createHash('sha256').update(secret).digest('hex');
export function registerActivation(app: FastifyInstance, pool: Pool) {
  app.post('/auth/invite', { preHandler: [requireAuth] }, async (req, reply) => {
    const { name, email } = z
      .object({
        name: z.string().trim().min(1).max(100),
        email: z.string().trim().email().toLowerCase(),
      })
      .parse(req.body);
    const token = randomBytes(32).toString('base64url');
    await withTransaction(pool, async (db) => {
      const can = await db.query(
        "select p.id from profiles p join map_project_access a on a.user_id=p.id where p.id=$1 and p.role='admin' and a.can_edit",
        [req.user!.id],
      );
      if (!can.rows.length) throw new ForbiddenError('Director required');
      await db.query(
        'insert into auth.users(id,email,raw_user_meta_data,invited_at) values($1,$2,$3,now()) on conflict do nothing',
        [randomUUID(), email, { full_name: name }],
      );
      const { rows } = await db.query(
        "select p.id from public.profiles p join auth.users u on u.id=p.id where lower(u.email)=$1 and p.role='pending' and u.email_confirmed_at is null for update",
        [email],
      );
      if (!rows.length)
        throw new BadRequestError('Already registered. Review access in Team Management.');
      await db.query(
        "insert into account_links values ($1,$2,now()+interval '24 hours') on conflict(user_id) do update set digest=excluded.digest,expires=excluded.expires",
        [rows[0].id, digest(token)],
      );
    });
    return reply.header('Cache-Control', 'no-store').send({ token });
  });
  app.post('/auth/activate', async (req) => {
    const { token, password } = z
      .object({ token: z.string().length(43), password: z.string().min(10).max(128) })
      .parse(req.body);
    await withTransaction(pool, async (db) => {
      const { rows } = await db.query(
        'delete from account_links where digest=$1 and expires>now() returning user_id',
        [digest(token)],
      );
      if (!rows.length) throw new BadRequestError('Link expired or already used.');
      await db.query(
        'insert into node_auth_credentials(user_id,password_hash) values($1,$2) on conflict(user_id) do update set password_hash=excluded.password_hash,updated_at=now()',
        [rows[0].user_id, hashPassword(password)],
      );
      await db.query('update auth.users set email_confirmed_at=now() where id=$1', [
        rows[0].user_id,
      ]);
    });
    return { ok: true };
  });
}
