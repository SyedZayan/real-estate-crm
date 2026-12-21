import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { requireAuth } from '../middleware/auth.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../shared/errors.js';
import { withTransaction } from '../shared/pg.js';
import { scoped } from './workspace.js';

const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const generate = () => randomBytes(32).toString('base64url');
const secret = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
const idPath = z.object({ id: z.string().uuid() });
const invalid = () => new UnauthorizedError('Access expired or unavailable. Request a new link.');
export function registerPortal(app: FastifyInstance, pool: Pool) {
  app.post('/portal/manage', { preHandler: [requireAuth] }, async (req, reply) => {
    const { target, operation, selected } = z
      .object({
        target: z.string().uuid(),
        operation: z.enum(['read', 'issue', 'revoke']),
        selected: z.array(z.string().uuid()).max(50).default([]),
      })
      .parse(req.body);
    const invitation = operation === 'issue' ? generate() : undefined;
    const { rows } = await scoped(pool, req.user!.id, (db) =>
      db.query('select public.manage_portal($1,$2,$3,$4) info', [
        target,
        operation,
        invitation ? digest(invitation) : null,
        selected,
      ]),
    ).catch((err) => {
      if (err.code === '42501') throw new ForbiddenError();
      if (err.code === 'P0001') throw new BadRequestError(err.message);
      throw err;
    });
    return reply.header('Cache-Control', 'no-store').send({ ...rows[0].info, invitation });
  });
  app.post('/portal/activate', async (req, reply) => {
    const { invitation } = z.object({ invitation: secret }).parse(req.body);
    const token = generate();
    const { rows } = await pool.query(
      `update public.customer_access a set session_digest=$2,invitation=null,
 opened_at=now(),expires=now()+interval '7 days' where invitation=$1 and expires>now() and revoked_at is null
 and exists(select from public.leads l where l.id=a.lead_id and l.archived_at is null)
 returning expires`,
      [digest(invitation), digest(token)],
    );
    if (!rows.length) throw invalid();
    return reply.header('Cache-Control', 'no-store').send({ token });
  });

  // Never accept a lead id from a customer request. Only the session determines the account.
  function customer<T>(
    header: string | undefined,
    run: (
      db: PoolClient,
      lead: string,
      agreements: string[],
      name: string,
      expires: Date,
    ) => Promise<T>,
  ) {
    const key = secret.safeParse(header?.startsWith('Bearer ') ? header.slice(7) : null);
    if (!key.success) throw invalid();
    return withTransaction(pool, async (db) => {
      const { rows } = await db.query(
        `select a.lead_id,a.agreements,concat_ws(' ',l.first_name,l.last_name) customer_name,a.expires from public.customer_access a
 join public.leads l on l.id=a.lead_id where a.session_digest=$1 and a.revoked_at is null and a.expires>now()
 and l.archived_at is null for share of a`,
        [digest(key.data)],
      );
      if (!rows.length) throw invalid();
      const r = rows[0];
      return run(db, r.lead_id, r.agreements, r.customer_name, r.expires);
    });
  }
  app.get('/portal/overview', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    return customer(req.headers.authorization, async (db, lead, ids, name, expires) => {
      const bookings = await db.query(
        `select b.id,b.booking_date,b.currency,b.reserved_price::float8,b.estimated,
 coalesce(u.listing_name,u.unit_number) listing,u.unit_number,p.name project,
 coalesce(sum(i.token_credit+i.paid),b.booking_amount)::float8 collected,
 coalesce(sum(i.token_credit),b.booking_amount)::float8 credit,count(i.seq)::int planned,
 min(i.due) filter(where i.amount>i.paid)::text next_due
 from public.bookings b join public.units u on u.id=b.unit_id join public.buildings h on h.id=u.building_id
 join public.projects p on p.id=h.project_id left join public.installment_balances i on i.booking_id=b.id
 where b.lead_id=$1 and b.status='Confirmed' group by b.id,u.id,p.id order by b.booking_date desc`,
        [lead],
      );
      const visits = await db.query(
        `select v.starts,v.minutes,v.location,coalesce(u.listing_name,u.unit_number) listing
 from public.site_visits v join public.units u on u.id=v.unit_id where v.lead_id=$1 and v.status='Scheduled'
 and v.starts>=now() order by v.starts limit 25`,
        [lead],
      );
      const files = await db.query(
        `select d.id,d.title,d.bytes,b.id booking_id from public.documents d join public.bookings b on b.id=d.booking_id
 where b.lead_id=$1 and b.status='Confirmed' and d.id=any($2::uuid[]) and d.category='Agreement'
 and d.status='Verified' and d.archived_at is null and (d.expires is null or d.expires>=current_date)`,
        [lead, ids],
      );
      return { name, expires, bookings: bookings.rows, visits: visits.rows, files: files.rows };
    });
  });
  app.get('/portal/schedule/:id', async (req, reply) => {
    const { id } = idPath.parse(req.params);
    reply.header('Cache-Control', 'private, no-store');
    return customer(req.headers.authorization, async (db, lead) => {
      const allowed = await db.query(
        "select id from public.bookings where id=$1 and lead_id=$2 and status='Confirmed' for share",
        [id, lead],
      );
      if (!allowed.rows.length) throw new NotFoundError();
      const { rows } = await db.query(
        `select i.seq,i.due::text,i.amount::float8,i.paid::float8,i.down_payment,
 (select coalesce(jsonb_agg(jsonb_build_object('reference',t.id,'amount',t.amount,'recorded_at',t.recorded_at) order by t.recorded_at),'[]')
 from (select id,amount,recorded_at from public.receipts where booking_id=i.booking_id and seq=i.seq
 union all select id,-amount,recorded_at from public.refunds where booking_id=i.booking_id and seq=i.seq)t) receipts
 from public.installment_balances i where i.booking_id=$1 order by i.seq`,
        [id],
      );
      return { rows };
    });
  });
  app.get('/portal/agreement/:id', async (req, reply) => {
    const { id } = idPath.parse(req.params);
    const file = await customer(req.headers.authorization, async (db, lead, ids) => {
      if (!ids.includes(id)) throw new NotFoundError();
      const { rows } = await db.query(
        `select d.mime,f.content from public.documents d join public.document_files f on f.document_id=d.id
 join public.bookings b on b.id=d.booking_id where b.lead_id=$1 and b.status='Confirmed' and d.id=$2
 and d.category='Agreement' and d.status='Verified' and d.archived_at is null and (d.expires is null or d.expires>=current_date)`,
        [lead, id],
      );
      if (!rows.length) throw new NotFoundError();
      return rows[0];
    });
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', 'attachment')
      .type(file.mime)
      .send(Buffer.from(file.content));
  });
  app.post('/portal/logout', async (req, reply) => {
    const key = secret.safeParse(req.headers.authorization?.slice(7));
    if (!key.success) throw invalid();
    await pool.query(
      'update public.customer_access set session_digest=null,revoked_at=now() where session_digest=$1',
      [digest(key.data)],
    );
    return reply.header('Cache-Control', 'no-store').send({ ok: true });
  });
}
