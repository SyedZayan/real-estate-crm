import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { createHash, randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import { z } from 'zod';
import { verifyAsync } from './auth/auth.memory.js';
import { withTransaction } from '../shared/pg.js';
import {
  AppError,
  BadRequestError,
  UnauthorizedError,
  ForbiddenError,
  ConflictError,
} from '../shared/errors.js';
import { decrypt } from './security.js';
import { requireAuth } from '../middleware/auth.js';
import { branchContext } from '../shared/branch.js';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';

const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const current = () => branchContext.getStore()?.code ?? 'main';
const code = z.string().regex(/^[a-z][a-z0-9-]{2,31}$/);
const tier = z.enum(['Starter', 'Professional', 'Enterprise']);
const positive = z.number().int().min(1).max(10000000);
const price = z.number().int().min(0).max(100000000);
const log = async (db: PoolClient, hq: string | null, actor: string, event: string) => {
  await db.query('insert into platform_audit(hq,actor,event) values($1,$2,$3)', [hq, actor, event]);
};
const ownerKey = (req: FastifyRequest) => digest(req.headers.authorization ?? '');
const summary = `select a.hq,a.created,a.state,a.tier,a.ends,a.suspended,a.grace_days,b.company,x.phase,
 coalesce(u.calls,0) calls,coalesce(a.monthly_amount,p.price) price from platform_accounts a join crm_branches b on b.code=a.hq join platform_access x on x.code=a.hq join platform_plans p on p.name=a.tier left join platform_usage u on u.hq=a.hq and u.period=date_trunc('month',now())::date`;
const plan = z.object({
  name: tier,
  price,
  seats: positive,
  branches: positive.max(16),
  units: positive,
  storage_mb: positive,
  ai: positive,
  analytics: z.boolean(),
  branding: z.boolean(),
});
const edit = z.discriminatedUnion('action', [
  z.object({ action: z.literal('plan'), plan }),
  z.object({
    action: z.literal('status'),
    hq: code,
    status: z.enum(['suspend', 'resume', 'approve']),
  }),
  z.object({
    action: z.literal('terms'),
    hq: code,
    tier,
    grace_days: z.number().int().min(0).max(30),
    ends: z.string().datetime(),
  }),
  z.object({ action: z.literal('review'), invoice: positive, accept: z.boolean() }),
  z.object({ action: z.literal('invoice'), hq: code, tier, amount: positive }),
]);
async function invoice(db: PoolClient, hq: string, name: string, amount?: number) {
  const row = (await db.query('select price from platform_plans where name=$1', [name])).rows[0];
  const total = amount ?? row.price;
  if (!total) throw new BadRequestError('Contact the platform owner for a custom quote.');
  const created = await db.query(
    'insert into platform_invoices(hq,tier,amount) values($1,$2,$3) on conflict do nothing returning id',
    [hq, name, total],
  );
  if (!created.rows.length) throw new ConflictError('An unpaid invoice already exists.');
  return 'Invoice #' + created.rows[0].id + ' issued · ' + name + ' · PKR ' + total;
}
export function platform(root: Pool, open: (id: string) => Pool) {
  async function usage(hq: string, media = true, includeSessions = true) {
    const offices = (
      await root.query('select database_id from crm_branches where headquarters=$1', [hq])
    ).rows;
    const totals = { offices: offices.length, seats: 0, active: 0, units: 0, bytes: 0 };
    for (const office of offices) {
      const id = office.database_id;
      const db = id ? open(id) : root;
      const row = (
        await db.query(`select (select count(*)::int from profiles where role in ('admin','sales_rep')) seats,
 (select count(*)::int from units) units, (select coalesce(sum(bytes),0) from documents) bytes`)
      ).rows[0];
      totals.seats += row.seats;
      totals.units += row.units;
      totals.bytes += Number(row.bytes);
      if (media) {
        const files = (
          await db.query("select name from storage.objects where bucket_id='unit-media'")
        ).rows;
        for (let i = 0; i < files.length; i += 32) {
          const sizes = await Promise.all(
            files.slice(i, i + 32).map(async (f) => {
              if (!/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(webp|mp4|webm)(\.thumb\.webp)?$/.test(f.name))
                return 0;
              return (
                (await stat(resolve('uploads', id ?? '', f.name)).catch(() => null))?.size ?? 0
              );
            }),
          );
          totals.bytes += sizes.reduce((n, v) => n + v, 0);
        }
      }
    }
    if (includeSessions)
      totals.active = (
        await root.query(
          'select count(distinct s.actor)::int n from crm_sessions s join crm_branches b on b.code=s.office where b.headquarters=$1 and expires>now()',
          [hq],
        )
      ).rows[0].n;
    return totals;
  }
  let failures = 0;
  function admin(api: FastifyInstance) {
    const check = async (req: FastifyRequest) => {
      const result = await root.query(
        'select 1 from platform_sessions where digest=$1 and expires>now()',
        [ownerKey(req)],
      );
      if (!result.rows.length) throw new UnauthorizedError('Sign in to the platform console.');
    };
    api.post('/platform/login', { bodyLimit: 1024 }, async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { email, password, otp } = z
        .object({
          email: z.string().trim().email().toLowerCase(),
          password: z.string().max(128),
          otp: z.string().length(6),
        })
        .parse(req.body);
      const r = await root.query(
        `insert into crm_throttle values($1,1,now()+interval '10 minutes') on conflict(bucket) do update set hits=case when crm_throttle.expires<now() then 1 else crm_throttle.hits+1 end,expires=case when crm_throttle.expires<now() then excluded.expires else crm_throttle.expires end returning hits`,
        [digest('platform:' + req.ip)],
      );
      if (r.rows[0].hits > 8)
        throw new AppError(429, 'Please wait ten minutes before trying again.');
      const owner = (await root.query('select * from platform_owner where email=$1', [email]))
        .rows[0];
      const invalid = new UnauthorizedError('Check your owner credentials and use a fresh code.');
      if (!(await verifyAsync(password, owner?.password_hash)) || !owner) throw invalid;
      const timestamp = Date.now();
      const delta = new TOTP({
        secret: Secret.fromBase32(decrypt(owner.secret, 'platform')),
      }).validate({ token: otp, window: 1, timestamp });
      if (delta === null) throw invalid;
      const token = randomBytes(32).toString('base64url');
      await withTransaction(root, async (db) => {
        if (
          !(
            await db.query('update platform_owner set step=$1 where step<$1 returning email', [
              Math.floor(timestamp / 30000) + delta,
            ])
          ).rows.length
        )
          throw invalid;
        await db.query("insert into platform_sessions values($1,now()+interval '30 minutes')", [
          digest('Bearer ' + token),
        ]);
        await log(db, null, 'Owner', 'Console sign-in');
      });
      return { token };
    });
    api.post('/platform/logout', { preHandler: [check] }, async (req) => {
      await root.query('delete from platform_sessions where digest=$1', [ownerKey(req)]);
      return { ok: true };
    });
    api.get('/platform', { preHandler: [check] }, async (_, reply) => {
      reply.header('Cache-Control', 'no-store');
      const companies = (await root.query(summary + ' order by a.created desc')).rows;
      for (const c of companies) {
        try {
          c.usage = await usage(c.hq);
        } catch {
          c.usage = null;
        }
      }
      return {
        failures,
        asOf: new Date().toISOString(),
        readyOffices:
          process.env.USE_PREPARED_OFFICES === '1'
            ? (
                await root.query(
                  'select count(*)::int as n from crm_office_pool where claimed is null',
                )
              ).rows[0].n
            : null,
        registration:
          process.env.NODE_ENV !== 'production' || process.env.PUBLIC_REGISTRATION === '1',
        approval: process.env.REQUIRE_COMPANY_APPROVAL === '1',
        emailConfigured: !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM),
        companies,
        plans: (await root.query('select * from platform_plans order by seats')).rows,
        invoices: (
          await root.query(
            "select * from platform_invoices order by status in ('submitted','issued') desc,id desc limit 250",
          )
        ).rows,
        audit: (await root.query('select * from platform_audit order by id desc limit 80')).rows,
      };
    });
    api.post('/platform', { preHandler: [check] }, async (req) => {
      const input = edit.parse(req.body);
      return withTransaction(root, async (db) => {
        if (input.action === 'plan') {
          const p = input.plan;
          await db.query(
            'update platform_plans set price=$2,seats=$3,branches=$4,units=$5,storage_mb=$6,ai=$7,analytics=$8,branding=$9 where name=$1',
            [
              p.name,
              p.price,
              p.seats,
              p.branches,
              p.units,
              p.storage_mb,
              p.ai,
              p.analytics,
              p.branding,
            ],
          );
          await db.query(
            'update crm_branches set office_limit=$2 where code in (select hq from platform_accounts where tier=$1)',
            [p.name, p.branches],
          );
          await log(
            db,
            null,
            'Owner',
            'Updated ' +
              p.name +
              ' · PKR ' +
              p.price +
              ' · ' +
              p.seats +
              ' seats · ' +
              p.branches +
              ' offices',
          );
        } else if (input.action === 'review') {
          const bill = (
            await db.query('select * from platform_invoices where id=$1 for update', [
              input.invoice,
            ])
          ).rows[0];
          if (
            !bill ||
            !['submitted', 'issued'].includes(bill.status) ||
            (input.accept && bill.status !== 'submitted')
          )
            throw new ConflictError('Invoice is no longer ready for review.');
          if (input.accept) {
            const account = (
              await db.query('select state from platform_accounts where hq=$1 for update', [
                bill.hq,
              ])
            ).rows[0];
            if (account?.state === 'pending')
              throw new ConflictError('Approve this company before verifying a payment.');
            if (
              (
                await db.query(
                  "select 1 from platform_invoices where status='paid' and lower(reference)=lower($1)",
                  [bill.reference],
                )
              ).rows.length
            )
              throw new ConflictError('Payment reference already verified.');
            await db.query("update platform_invoices set status='paid',paid=now() where id=$1", [
              bill.id,
            ]);
            await db.query(
              "update platform_accounts set tier=$2,monthly_amount=$3,state='active',ends=greatest(now(),ends)+interval '1 month' where hq=$1",
              [bill.hq, bill.tier, bill.amount],
            );
          } else
            await db.query("update platform_invoices set status='void' where id=$1", [bill.id]);
          await log(
            db,
            bill.hq,
            'Owner',
            (input.accept ? 'Verified payment' : 'Voided invoice') + ' #' + bill.id,
          );
        } else {
          const a = (
            await db.query('select * from platform_accounts where hq=$1 for update', [input.hq])
          ).rows[0];
          if (!a) throw new BadRequestError('Choose a company.');
          let event: string;
          if (a.state === 'pending' && !(input.action === 'status' && input.status === 'approve'))
            throw new ConflictError('Approve this company before changing its subscription.');
          if (input.action === 'invoice')
            event = await invoice(db, input.hq, input.tier, input.amount);
          else if (input.action === 'status') {
            if (input.status === 'approve') {
              if (a.state !== 'pending') throw new ConflictError('Already approved.');
              await db.query(
                "update platform_accounts set state='trial',ends=now()+interval '14 days' where hq=$1",
                [input.hq],
              );
            } else {
              await db.query('update platform_accounts set suspended=$2 where hq=$1', [
                input.hq,
                input.status === 'suspend',
              ]);
              if (input.status === 'suspend')
                await db.query(
                  'delete from crm_sessions where office in (select code from crm_branches where headquarters=$1)',
                  [input.hq],
                );
            }
            event = 'Company access · ' + input.status;
          } else {
            await db.query(
              "update platform_accounts set tier=$2,monthly_amount=null,grace_days=$3,ends=$4,state='active' where hq=$1",
              [input.hq, input.tier, input.grace_days, input.ends],
            );
            event =
              'Terms · ' +
              input.tier +
              ' until ' +
              input.ends.slice(0, 10) +
              ' · ' +
              input.grace_days +
              ' grace days';
          }
          await log(db, input.hq, 'Owner', event);
        }
        return { ok: true };
      });
    });
  }
  function tenant(api: FastifyInstance, pool: Pool) {
    api.addHook('onResponse', async (_, reply) => {
      if (reply.statusCode >= 500) failures++;
    });
    const holds = new WeakMap<FastifyRequest, string>();
    api.addHook('onSend', async (req, _, payload) => {
      const key = holds.get(req);
      if (key) {
        holds.delete(req);
        await root.query('delete from platform_locks where holder=$1', [key]);
      }
      return payload;
    });
    api.decorate('subscription', async (req: FastifyRequest, a: Access) => {
      const route = req.routeOptions.url!.replace(/^\/api\/v1(?:\/w\/:branch)?/, '');
      if (route === '/auth/logout') return;
      if (a.phase === 'suspended' || a.phase === 'pending')
        throw new ForbiddenError('Workspace ' + a.phase + '. Contact the platform owner.');
      const name = (req.params as { resource?: string })?.resource ?? '';
      const body = (req.body ?? {}) as {
        action?: string;
        data?: unknown;
        values?: Record<string, unknown>;
      };
      const mutating = new Set(
        'bulk_leads custom_plan refund_payment change_commission set_goal log_message book_property_unit change_follow_up create_inventory_project edit_listing edit_listing_media log_lead_contact make_share plan_payments record_payment save_visit team_access team_assign'.split(
          ' ',
        ),
      );
      const write =
        route === '/crm/:resource'
          ? !!body.action ||
            mutating.has(name) ||
            (name === 'rep_permissions' && body.values?.disabled !== undefined)
          : req.method !== 'GET' &&
            ![
              '/files/links',
              '/auth/security',
              '/auth/password',
              '/subscription/invoice',
              '/subscription/payment',
            ].includes(route);
      if (a.phase === 'expired' && write)
        throw new ForbiddenError('Read-only workspace. Renew your subscription to make changes.');
      if (!a.analytics && ['analytics', 'sales_board'].includes(name))
        throw new ForbiddenError('Advanced reporting requires Professional.');
      const insert = name === 'units' && body.action === 'insert';
      const seat =
        (name === 'team_access' && body.values?.deactivate !== true) || route === '/branches';
      const file = route === '/documents' || route === '/files/*';
      if (!(insert || seat || file)) return;
      const holder = crypto.randomUUID();
      const reserve = () =>
        root.query(
          "insert into platform_locks values($1,$2,now()+interval '90 seconds') on conflict(hq) do update set holder=excluded.holder,expires=excluded.expires where platform_locks.expires<now() returning holder",
          [a.hq, holder],
        );
      let held = await reserve();
      for (let i = 1; i <= 10 && !held.rows.length; i++) {
        await new Promise((resolve) => setTimeout(resolve, i * 35));
        held = await reserve();
      }
      if (!held.rows.length)
        throw new ConflictError('An inventory or access update is in progress. Retry shortly.');
      holds.set(req, holder);
      const used = await usage(a.hq, file, false);
      if (insert && used.units + (Array.isArray(body.data) ? body.data.length : 1) > a.units)
        throw new ForbiddenError('Unit limit reached.');
      if (
        file &&
        Buffer.isBuffer(req.body) &&
        used.bytes + req.body.length > a.storage_mb * 1048576
      )
        throw new ForbiddenError('Storage limit reached.');
      if (seat && used.seats >= a.seats) {
        const member = body.values?.member;
        if (
          !member ||
          route === '/branches' ||
          !(await pool.query("select id from profiles where id=$1 and role='sales_rep'", [member]))
            .rows.length
        )
          throw new ForbiddenError('User limit reached.');
      }
    });
    api.decorate('countAI', async () => {
      const result = await root.query(
        `insert into platform_usage(hq,period,calls) select hq,date_trunc('month',now())::date,1 from platform_access where code=$1 on conflict(hq,period) do update set calls=platform_usage.calls+1 where platform_usage.calls<(select ai from platform_access where code=$1) returning calls`,
        [current()],
      );
      if (!result.rows.length) throw new AppError(429, 'Monthly NestAI allowance reached.');
    });
    api.addHook('preHandler', async (req) => {
      const path = req.routeOptions.url?.replace(/^\/api\/v1(?:\/w\/:branch)?/, '') ?? '';
      if (
        ![
          '/portal/activate',
          '/portal/overview',
          '/portal/schedule/:id',
          '/portal/agreement/:id',
          '/files/read/:token',
          '/auth/signup',
          '/auth/activate',
          '/auth/login',
          '/brand',
        ].includes(path) &&
        !(
          path === '/crm/:resource' &&
          (req.params as { resource: string }).resource === 'open_share'
        )
      )
        return;
      const r = (await root.query('select phase from platform_access where code=$1', [current()]))
        .rows[0];
      if (
        !r ||
        ['pending', 'suspended'].includes(r.phase) ||
        (r.phase === 'expired' && ['/auth/signup', '/auth/activate'].includes(path))
      )
        throw new ForbiddenError('Workspace access is paused.');
    });
    const director = async (req: FastifyRequest) => {
      await requireAuth(req);
      if (
        !(await pool.query("select 1 from profiles where id=$1 and role='admin'", [req.user!.id]))
          .rows.length
      )
        throw new ForbiddenError('Director access required.');
    };
    const head = async (req: FastifyRequest) => {
      await director(req);
      if (
        !(await root.query('select 1 from platform_accounts where hq=$1', [current()])).rows.length
      )
        throw new ForbiddenError('Only head office can manage billing.');
    };
    api.get(
      '/subscription/notice',
      { preHandler: [director] },
      async () =>
        (
          await root.query(
            'select a.zone,a.ends,x.phase,(a.onboarded or x.hq<>x.code) onboarded from platform_accounts a join platform_access x using(hq) where x.code=$1',
            [current()],
          )
        ).rows[0],
    );
    api.get('/brand', async (_, reply) => {
      reply.header('Cache-Control', 'private, max-age=60');
      return (
        (
          await root.query(
            `select case when x.branding then b.company else 'NestCRM' end company,a.currency,a.zone,case when x.branding then a.logo end logo,case when x.branding then a.contact end contact,case when x.branding then a.address end address,case when x.branding then a.greeting end greeting from platform_access x join platform_accounts a using(hq) join crm_branches b on b.code=x.hq where x.code=$1`,
            [current()],
          )
        ).rows[0] ?? { company: 'NestCRM' }
      );
    });
    api.get('/subscription', { preHandler: [director] }, async (_, reply) => {
      reply.header('Cache-Control', 'no-store');
      const account = (
        await root.query(
          'select x.*,a.onboarded,a.currency,a.zone,a.address,a.contact,a.logo,a.greeting,b.company from platform_access x join platform_accounts a using(hq) join crm_branches b on b.code=x.hq where x.code=$1',
          [current()],
        )
      ).rows[0];
      if (current() !== account.hq) return { account, head: false };
      const hq = current();
      return {
        head: true,
        account,
        usage: await usage(hq),
        calls: (await root.query(summary + ' where a.hq=$1', [hq])).rows[0].calls,
        plans: (await root.query('select * from platform_plans order by seats')).rows,
        invoices: (
          await root.query(
            'select * from platform_invoices where hq=$1 order by id desc limit 60',
            [hq],
          )
        ).rows,
        instructions:
          process.env.BILLING_INSTRUCTIONS ||
          'Contact the platform owner for bank transfer details.',
      };
    });
    api.post('/subscription/settings', { preHandler: [head], bodyLimit: 165000 }, async (req) => {
      const v = z
        .object({
          company: z.string().trim().min(2).max(90),
          currency: z.string().regex(/^[A-Z]{3}$/),
          zone: z.string().max(80),
          contact: z.string().trim().max(160),
          address: z.string().trim().max(240),
          greeting: z.string().trim().max(320),
          logo: z
            .string()
            .max(150000)
            .regex(/^(?:data:image\/(?:png|webp|jpeg);base64,[a-zA-Z0-9+/=]+)?$/),
          onboarded: z.boolean(),
        })
        .parse(req.body);
      try {
        new Intl.DateTimeFormat('en', { timeZone: v.zone });
      } catch {
        throw new BadRequestError('Choose a valid time zone.');
      }
      const hq = current();
      await withTransaction(root, async (db) => {
        await db.query('update crm_branches set company=$2 where headquarters=$1', [hq, v.company]);
        await db.query(
          'update platform_accounts set currency=$2,zone=$3,address=$4,contact=$5,logo=$6,greeting=$7,onboarded=$8 where hq=$1',
          [hq, v.currency, v.zone, v.address, v.contact, v.logo, v.greeting, v.onboarded],
        );
        await log(db, hq, req.user!.id, 'Company profile updated');
      });
      return { ok: true };
    });
    api.post('/subscription/invoice', { preHandler: [head] }, async (req) => {
      const data = z.object({ tier }).parse(req.body);
      await withTransaction(root, async (db) =>
        log(db, current(), req.user!.id, await invoice(db, current(), data.tier)),
      );
      return { ok: true };
    });
    api.post('/subscription/payment', { preHandler: [head] }, async (req) => {
      const data = z
        .object({ invoice: positive, reference: z.string().trim().min(4).max(100) })
        .parse(req.body);
      await withTransaction(root, async (db) => {
        const r = await db.query(
          "update platform_invoices set status='submitted',reference=$3,submitted_by=$4 where id=$1 and hq=$2 and status='issued' returning id",
          [data.invoice, current(), data.reference, req.user!.id],
        );
        if (!r.rows.length) throw new ConflictError('No matching unpaid invoice.');
        await log(db, current(), req.user!.id, 'Submitted payment #' + data.invoice);
      });
      return { ok: true };
    });
  }
  return { admin, tenant };
}
type Access = {
  hq: string;
  phase: string;
  analytics: boolean;
  seats: number;
  units: number;
  storage_mb: number;
};
declare module 'fastify' {
  interface FastifyInstance {
    subscription: (req: FastifyRequest, account: Access) => Promise<void>;
    countAI: () => Promise<void>;
  }
}
