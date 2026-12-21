import { AppError } from '../shared/errors.js';
import type { Security } from './security.js';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { env } from '../config/env.js';
import { createPgPool, withTransaction } from '../shared/pg.js';
import { branchContext, branchPool } from '../shared/branch.js';
import { requireAuth } from '../middleware/auth.js';
import { hashPassword } from './auth/auth.memory.js';
import { install } from '../schema.js';

const code = z.string().regex(/^[a-z][a-z0-9-]{2,31}$/);
const name = z.string().trim().min(2).max(90);
const details = z.object({
  code: code.optional(),
  branch: name,
  director: name,
  email: z.string().trim().email().max(254),
});
const company = details.extend({
  company: name,
  branch: name.default('Head office'),
  verification: z.string().length(8),
  password: z.string().min(14).max(128),
});
type Factory = (database: string) => Pool;
export function directory(root: Pool, factory?: Factory) {
  const pools = new Map<string, Pool>();
  const current = () => branchContext.getStore()?.code ?? 'main';
  const routed = new Proxy(root, {
    get(_, key) {
      const db = branchPool();
      const member = Reflect.get(db, key);
      return typeof member === 'function' ? member.bind(db) : member;
    },
  });
  const open = (id: string) => {
    const dbName = 'nest_' + z.string().uuid().parse(id).replaceAll('-', '');
    if (!pools.has(id)) {
      const db = (factory ?? createPgPool)(dbName);
      pools.set(id, db);
    }
    return pools.get(id)!;
  };
  function route(api: FastifyInstance) {
    api.addHook('onRequest', (req, reply, done) => {
      const value = code.safeParse((req.params as { branch: string }).branch);
      if (!value.success || value.data === 'main')
        return reply.code(404).send({ error: 'Unknown workspace' });
      root
        .query('select database_id from public.crm_branches where code=$1', [value.data])
        .then(({ rows }) => {
          const id = rows[0]?.database_id;
          if (!id) return reply.code(404).send({ error: 'Unknown workspace' });
          branchContext.run({ id, code: value.data, pool: open(id) }, done);
        })
        .catch(done);
    });
  }
  const prepared = !factory && process.env.USE_PREPARED_OFFICES === '1';
  let provisioning = false;
  const attempts = new Map<string, number>();
  function register(api: FastifyInstance, pool: Pool, main: boolean, guard: Security) {
    const admin = async (user: string) =>
      !!(await pool.query("select 1 from profiles where id=$1 and role='admin'", [user])).rows
        .length;
    api.get('/branches', { preHandler: [requireAuth] }, async (req, reply) => {
      if (!(await admin(req.user!.id)))
        return reply.code(403).send({ error: 'Director access required' });
      const { rows } = await root.query(
        'select b.code,b.company,b.branch,b.headquarters,b.office_limit,a.tier as plan from crm_branches b join platform_accounts a on a.hq=b.headquarters where b.headquarters=$1 or b.code=$1 order by b.created_at',
        [current()],
      );
      return { items: rows, current: current() };
    });
    async function provision(data: z.infer<typeof details>, newCompany?: z.infer<typeof company>) {
      if (provisioning) return null;
      provisioning = true;
      try {
        return await withTransaction(root, async (tx) => {
          await tx.query('lock table public.crm_branches in share row exclusive mode');
          const count = await tx.query(
            'select code,company,headquarters,office_limit from crm_branches',
          );
          // Allocate the sign-in address under the same lock as the directory insert.
          if (!data.code) {
            const label = newCompany?.company ?? data.branch;
            const slug = label
              .normalize('NFKD')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^[^a-z]+/, '')
              .slice(0, 23)
              .replace(/-+$/, '');
            const base = slug.length >= 3 ? slug : 'office';
            data.code = base;
            while (count.rows.some((row) => row.code === data.code)) {
              data.code = base + '-' + randomUUID().slice(0, 8);
            }
          }
          const parent = count.rows.find((r) => r.code === current());
          if (
            count.rows.length >= 16 ||
            count.rows.some((r) => r.code === data.code) ||
            !parent ||
            parent.headquarters !== parent.code ||
            (!newCompany &&
              count.rows.filter((r) => r.headquarters === parent.code).length >=
                parent.office_limit)
          )
            return null;
          // Claim outside the directory transaction. Failed setups must never be handed to another customer.
          const id = prepared
            ? (
                await root.query(
                  'update crm_office_pool set claimed=now() where database_id=(select database_id from crm_office_pool where claimed is null order by prepared limit 1 for update skip locked) returning database_id',
                )
              ).rows[0]?.database_id
            : randomUUID();
          if (!id)
            throw new AppError(
              503,
              'Workspace capacity is being prepared. Contact the platform owner.',
            );
          const database = 'nest_' + id.replaceAll('-', '');
          if (!factory && !prepared) {
            await root.query('create database "' + database + '" template template0');
            await root.query('revoke connect on database "' + database + '" from public');
          }
          const db = open(id);
          if (
            !factory &&
            (await db.query('select current_database() as name')).rows[0]?.name !== database
          )
            throw Error('Workspace target mismatch');
          if (!prepared) await install(db, false);
          await withTransaction(db, async (client) => {
            if (prepared && (await client.query('select id from auth.users limit 1')).rows.length)
              throw Error('Office is not empty');
            const user = randomUUID();
            await client.query(
              newCompany
                ? 'insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at) values($1,$2,$3,now())'
                : 'insert into auth.users(id,email,raw_user_meta_data,invited_at) values($1,$2,$3,now())',
              [user, data.email.toLowerCase(), { full_name: data.director }],
            );
            await client.query("update profiles set role='admin' where id=$1", [user]);
            if (newCompany)
              await client.query(
                'insert into node_auth_credentials(user_id,password_hash) values($1,$2)',
                [user, hashPassword(newCompany.password)],
              );
          });
          await tx.query(
            'insert into crm_branches(code,company,branch,headquarters,database_id) values($1,$2,$3,$4,$5)',
            [
              data.code,
              newCompany?.company ?? parent.company,
              data.branch,
              newCompany ? data.code : current(),
              id,
            ],
          );
          if (newCompany && process.env.REQUIRE_COMPANY_APPROVAL === '1')
            await tx.query("update platform_accounts set state='pending' where hq=$1", [data.code]);
          await tx.query(
            "insert into platform_audit(hq,actor,event) values($1,'Registration',$2)",
            [
              newCompany ? data.code : current(),
              newCompany ? 'New company' : 'New branch ' + data.code,
            ],
          );
          return {
            code: data.code,
            pending: !!newCompany && process.env.REQUIRE_COMPANY_APPROVAL === '1',
          };
        });
      } finally {
        provisioning = false;
      }
    }
    const production = env.NODE_ENV === 'production' && prepared;
    const enabled =
      production ||
      !!factory ||
      (env.NODE_ENV === 'development' &&
        !!env.DATABASE_URL &&
        ['localhost', '127.0.0.1'].includes(new URL(env.DATABASE_URL).hostname));
    if (main)
      api.get('/registration', async (req, reply) => {
        reply.header('Cache-Control', 'no-store');
        return {
          open:
            enabled &&
            (production
              ? process.env.PUBLIC_REGISTRATION === '1'
              : !!factory || ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip)),
          approval: process.env.REQUIRE_COMPANY_APPROVAL === '1',
        };
      });
    for (const signup of main ? [true, false] : [false]) {
      api.post(
        signup ? '/companies' : '/branches',
        { bodyLimit: 2048, preHandler: signup ? [] : [requireAuth] },
        async (req, reply) => {
          if (production && signup && process.env.PUBLIC_REGISTRATION !== '1')
            return reply.code(403).send({ error: 'Company registration is currently closed.' });
          if (
            !enabled ||
            (!production && !factory && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip))
          )
            return reply.code(403).send({ error: 'Registration is limited to the local pilot.' });
          if (!signup && !(await admin(req.user!.id)))
            return reply.code(403).send({ error: 'Director access required' });
          const parsed = (signup ? company : details).safeParse(req.body);
          if (!parsed.success)
            return reply
              .code(400)
              .send({ error: 'Check the workspace code, email and director details.' });
          if ((attempts.get(req.ip) ?? 0) > Date.now())
            return reply
              .code(429)
              .send({ error: 'Please wait before creating another workspace.' });
          const input = signup ? company.parse(req.body) : undefined;
          if (input) await guard.verify(input.email, 'company', input.verification);
          if (!factory) {
            for (const [ip, until] of attempts) if (until < Date.now()) attempts.delete(ip);
            attempts.set(req.ip, Date.now() + 15000);
          }
          const result = await provision(parsed.data, input);
          return (
            result ??
            reply
              .code(409)
              .send({
                error:
                  'This office could not be created. Ask the administrator to check available offices and the company limit.',
              })
          );
        },
      );
    }
  }
  return {
    open,
    routed,
    route,
    register,
    close: async () => {
      await Promise.all([...pools.values()].map((db) => db.end()));
    },
  };
}
