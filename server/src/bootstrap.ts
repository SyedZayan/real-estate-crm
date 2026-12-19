import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createPgPool, withTransaction } from './shared/pg.js';
import { hashPassword } from './modules/auth/auth.memory.js';

const input = z
  .object({
    DIRECTOR_EMAIL: z.string().email(),
    DIRECTOR_PASSWORD: z.string().min(14).max(128),
    PROJECT_NAME: z.string().trim().min(1).max(120),
    PROJECT_LOCATION: z.string().trim().min(1).max(160),
  })
  .parse(process.env);
const pool = createPgPool();
try {
  await withTransaction(pool, async (db) => {
    await db.query('lock table public.profiles in exclusive mode');
    if ((await db.query('select id from public.profiles limit 1')).rows.length)
      throw Error('Bootstrap is for a new database only.');
    const id = randomUUID();
    await db.query(
      'insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at) values($1,$2,$3,now())',
      [id, input.DIRECTOR_EMAIL.toLowerCase(), { full_name: 'Sales Director' }],
    );
    await db.query("update profiles set role='admin' where id=$1", [id]);
    await db.query('insert into node_auth_credentials(user_id,password_hash) values($1,$2)', [
      id,
      hashPassword(input.DIRECTOR_PASSWORD),
    ]);
    const project = await db.query(
      'insert into projects(name,location) values ($1,$2) returning id',
      [input.PROJECT_NAME, input.PROJECT_LOCATION],
    );
    await db.query(
      'insert into map_project_access(user_id,project_id,can_edit) values($1,$2,true)',
      [id, project.rows[0].id],
    );
  });
  console.log(
    'First director and initial project created. Remove the bootstrap password from the environment.',
  );
} finally {
  await pool.end();
}
