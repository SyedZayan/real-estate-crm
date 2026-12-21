import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { withTransaction } from '../shared/pg.js';
import { ForbiddenError, BadRequestError } from '../shared/errors.js';

const resources = new Set(
  'document_targets document_index finance_ledger cancelled_accounts finance_forecast lead_sources lead_signals payment_alerts projects buildings units profiles map_project_access unit_locations mapped_units map_permissions bookings leads lead_notes lead_activity project_media client_shares follow_up_queue inbox notice_reads installments payment_accounts visit_calendar'.split(
    ' ',
  ),
);
const sets = new Set(
  'sales_board team_members listing_reps visit_counts match_properties search_mapped_units'.split(
    ' ',
  ),
);
const scalar = new Set(
  // booking_totals returns one JSON array, already grouped by currency.
  'booking_totals rep_permissions analytics custom_plan refund_payment change_commission set_goal log_message open_share book_property_unit change_follow_up create_inventory_project dashboard_summary edit_listing edit_listing_media log_lead_contact make_share plan_payments record_payment save_visit team_access team_assign team_director'.split(
    ' ',
  ),
);
const mutations = new Set(
  'leads.insert leads.update lead_notes.insert profiles.update units.insert client_shares.update unit_locations.upsert unit_locations.delete notice_reads.upsert'.split(
    ' ',
  ),
);
const key = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);
const id = (v: string) => '"' + key.parse(v) + '"';
const payload = z
  .object({
    columns: z.string().max(900).default('*'),
    action: z.enum(['insert', 'update', 'upsert', 'delete']).optional(),
    data: z.unknown(),
    values: z.record(z.unknown()).optional(),
    filters: z
      .array(
        z.tuple([
          z.enum(['eq', 'gt', 'gte', 'lt', 'lte', 'ilike', 'is', 'not']),
          z.string(),
          z.unknown(),
        ]),
      )
      .max(25)
      .default([]),
    sorts: z
      .array(z.tuple([key, z.boolean(), z.boolean()]))
      .max(5)
      .default([]),
    any: z.string().max(1000).optional(),
    limit: z.number().int().min(1).max(1000).default(500),
    offset: z.number().int().nonnegative().default(0),
    one: z.enum(['optional', 'required']).optional(),
    count: z.literal('exact').optional(),
    head: z.boolean().optional(),
  })
  .strict();
const building =
  "(select to_jsonb(b)||jsonb_build_object('project',(select to_jsonb(p) from public.projects p where p.id=b.project_id)) from public.buildings b where b.id=t.building_id)";
const extras: Record<string, Record<string, string>> = {
  units: {
    building,
    unit_locations:
      "(select jsonb_build_object('currency',l.currency,'purpose',l.purpose) from public.unit_locations l where l.unit_id=t.id)",
  },
  projects: {
    building_count: '(select count(*) from public.buildings b where b.project_id=t.id)',
    unit_count:
      '(select count(*) from public.units u join public.buildings b on b.id=u.building_id where b.project_id=t.id)',
  },
  buildings: { project: '(select to_jsonb(p) from public.projects p where p.id=t.project_id)' },
  map_project_access: {
    project: '(select to_jsonb(p) from public.projects p where p.id=t.project_id)',
  },
  lead_notes: {
    author_profile:
      "(select jsonb_build_object('full_name',p.full_name) from public.profiles p where p.id=t.author_id)",
    lead: "(select jsonb_build_object('id',l.id,'first_name',l.first_name,'last_name',l.last_name,'stage',l.stage) from public.leads l where l.id=t.lead_id)",
  },
  bookings: {
    lead: "(select jsonb_build_object('id',l.id,'first_name',l.first_name,'last_name',l.last_name,'phone',l.phone) from public.leads l where l.id=t.lead_id)",
    unit: "(select jsonb_build_object('unit_number',u.unit_number,'type',u.type,'building',jsonb_build_object('name',b.name)) from public.units u join public.buildings b on b.id=u.building_id where u.id=t.unit_id)",
  },
  installments: {
    receipts:
      "(select coalesce(jsonb_agg(jsonb_build_object('amount',r.amount,'reference',r.reference,'recorded_at',r.recorded_at) order by recorded_at),'[]') from public.receipts r where r.booking_id=t.booking_id and r.seq=t.seq)",
  },
};
function projection(table: string, columns: string) {
  let depth = 0,
    top = '';
  for (const ch of columns.replace(/\s/g, '')) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (!depth) top += ch;
  }
  return top
    .split(',')
    .map((part) => {
      const field = part.split(':')[0];
      if (field === '*') return 't.*';
      const extra = extras[table]?.[field];
      return typeof extra === 'string' ? extra + ' as ' + id(field) : 't.' + id(field);
    })
    .join(',');
}
const restrictions: Record<string, string> = {
  'leads.insert': 'create',
  'leads.update': 'edit',
  'lead_notes.insert': 'tasks',
  change_follow_up: 'tasks',
  log_message: 'tasks',
  log_lead_contact: 'tasks',
  save_visit: 'visits',
  book_property_unit: 'book',
  make_share: 'share',
  client_shares: 'share',
  document_index: 'documents',
  document_targets: 'documents',
  analytics: 'reports',
  payment_accounts: 'ledger',
  cancelled_accounts: 'ledger',
  finance_ledger: 'ledger',
  finance_forecast: 'ledger',
  sales_board: 'ledger',
  installments: 'ledger',
  payment_alerts: 'ledger',
};
export function checkAccess(blocked: string[], action: string) {
  if (blocked.includes(action)) throw new ForbiddenError('Your role does not allow this action.');
}
export async function scoped<T>(
  pool: Pool,
  user: string | undefined,
  run: (db: PoolClient, blocked: string[]) => Promise<T>,
) {
  return withTransaction(pool, async (db) => {
    let blocked: string[] = [];
    if (user) {
      const active = await db.query(
        "select id,disabled_actions from public.profiles where id=$1 and role in ('admin','sales_rep')",
        [user],
      );
      if (!active.rows.length) throw new ForbiddenError('Account inactive');
      blocked = active.rows[0].disabled_actions;
      await db.query("select set_config('crm.user_id',$1,true)", [user]);
      await db.query('set local role authenticated');
    } else await db.query('set local role anon');
    await db.query("set local statement_timeout='8s'");
    return run(db, blocked);
  });
}
export async function execute(db: PoolClient, resource: string, raw: unknown) {
  const a = payload.parse(raw);
  if (resource === 'bulk_leads') {
    const { rows, owner, stage, reason } = z
      .object({
        rows: z
          .array(z.object({ id: z.string().uuid(), updated_at: z.string().max(64) }))
          .min(1)
          .max(100),
        owner: z.string().uuid().optional(),
        stage: z
          .enum(['New', 'Contacted', 'Interested', 'Site Visit', 'Negotiation', 'Lost'])
          .optional(),
        reason: z.string().trim().max(300).optional(),
      })
      .parse(a.values);
    if (Boolean(owner) === Boolean(stage) || (stage === 'Lost' && !reason))
      throw new BadRequestError('Choose an action and include a reason for losses.');
    if (!(await db.query('select public.team_director() as allowed')).rows[0].allowed)
      throw new ForbiddenError('Director required');
    const result = await db.query(
      `update public.leads l set
      ${owner ? 'assigned_to=$2::uuid' : 'stage=$2, lost_reason=$3'}
      from jsonb_to_recordset($1::jsonb) as expected(id uuid,updated_at timestamptz)
      where expected.id=l.id and l.updated_at=expected.updated_at and l.archived_at is null
      and l.stage <> 'Booked'`,
      owner ? [JSON.stringify(rows), owner] : [JSON.stringify(rows), stage, reason ?? null],
    );
    if (result.rowCount !== rows.length)
      throw new BadRequestError('Selection changed. Refresh the list and retry.');
    return { data: result.rowCount, count: null, error: null };
  }
  const params: unknown[] = [];
  const bind = (x: unknown) => '$' + params.push(x);
  let source = 'public.' + id(resource);
  if (sets.has(resource) || scalar.has(resource)) {
    if (a.action) throw new BadRequestError('Invalid action');
    const values = a.values ?? {};
    source +=
      '(' +
      Object.entries(values)
        .map(([k, v]) => {
          // pg serializes JS arrays as SQL arrays. Only these arguments are JSON lists.
          const jsonList =
            (resource === 'team_assign' && k === 'changes') ||
            (resource === 'custom_plan' && k === 'schedule');
          return id(k) + '=>' + bind(jsonList && Array.isArray(v) ? JSON.stringify(v) : v);
        })
        .join(',') +
      ')';
    if (scalar.has(resource)) {
      const { rows } = await db.query('select to_jsonb(' + source + ') as result', params);
      return { data: rows[0].result ?? null, count: null, error: null };
    }
  } else if (!resources.has(resource)) throw new BadRequestError('Unknown resource');
  const conditions = a.filters.map(([op, k, v]) => {
    if (resource === 'units' && k === 'building.project_id' && op === 'eq')
      return (
        'exists(select from public.buildings b where b.id=t.building_id and b.project_id=' +
        bind(v) +
        ')'
      );
    if (resource === 'lead_notes' && k === 'lead.archived_at')
      return 'exists(select 1 from public.leads l where l.id=t.lead_id and l.archived_at is null)';
    const col = 't.' + id(k);
    if (op === 'not' || op === 'is')
      return (
        col +
        (op === 'not' ? ' is not ' : ' is ') +
        (v === true ? 'true' : v === false ? 'false' : 'null')
      );
    return (
      col +
      ' ' +
      { eq: '=', lt: '<', gt: '>', lte: '<=', gte: '>=', ilike: 'ilike' }[op] +
      ' ' +
      bind(v)
    );
  });
  if (a.any)
    conditions.push(
      '(' +
        a.any
          .split(',')
          .map((condition) => {
            const [k, pattern] = condition.split('.ilike.');
            if (!pattern) throw new BadRequestError('Invalid search');
            return 't.' + id(k) + ' ilike ' + bind(pattern.replaceAll('*', '%'));
          })
          .join(' or ') +
        ')',
    );
  let where = conditions.length ? ' where ' + conditions.join(' and ') : '';
  let cte = '';
  if (a.action) {
    if (!mutations.has(resource + '.' + a.action)) throw new ForbiddenError('Action unavailable');
    const objects = z
      .array(z.record(z.unknown()))
      .min(1)
      .max(100)
      .parse(Array.isArray(a.data) ? a.data : [a.data ?? {}]);
    const keys = Object.keys(objects[0]);
    let sql = '';
    if (a.action === 'update' || a.action === 'delete') {
      if (!a.filters.some(([op, k]) => op === 'eq' && ['id', 'unit_id', 'token'].includes(k)))
        throw new BadRequestError('Record ID required');
      sql =
        (a.action === 'delete'
          ? 'delete from ' + source + ' t'
          : 'update ' +
            source +
            ' t set ' +
            keys.map((k) => id(k) + '=' + bind(objects[0][k])).join(',')) + where;
    } else {
      if (where) throw new BadRequestError('Unexpected filters');
      sql =
        'insert into ' +
        source +
        ' (' +
        keys.map(id).join(',') +
        ') values ' +
        objects
          .map(
            (row) =>
              '(' +
              keys
                .map((k) =>
                  resource === 'leads' && k === 'assigned_to' && row[k] === 'Round robin'
                    ? 'public.rotate_lead()'
                    : bind(row[k]),
                )
                .join(',') +
              ')',
          )
          .join(',');
      if (a.action === 'upsert')
        sql +=
          resource === 'notice_reads'
            ? ' on conflict do nothing'
            : ' on conflict(unit_id) do update set ' +
              keys
                .filter((k) => k !== 'unit_id')
                .map((k) => id(k) + '=excluded.' + id(k))
                .join(',');
    }
    cte = 'with changed as (' + sql + ' returning *) ';
    source = 'changed';
    where = '';
  }
  const order = a.sorts.length
    ? ' order by ' +
      a.sorts
        .map(
          ([k, asc, first]) =>
            't.' + id(k) + (asc ? ' asc' : ' desc') + (first ? ' nulls first' : ' nulls last'),
        )
        .join(',')
    : '';
  const from = ' from ' + source + ' t' + where;
  const count =
    a.count && !cte
      ? Number((await db.query('select count(*)' + from, params)).rows[0].count)
      : null;
  if (a.head) return { data: null, count, error: null };
  const sql =
    cte +
    'select to_jsonb(item) as value from (select ' +
    projection(resource, a.columns) +
    from +
    order +
    ' limit ' +
    bind(a.one ? 2 : a.limit) +
    ' offset ' +
    bind(a.offset) +
    ') item';
  const { rows } = await db.query(sql, params);
  if (a.one && (rows.length > 1 || (!rows.length && a.one === 'required')))
    throw new BadRequestError('Record unavailable or changed');
  return { data: a.one ? (rows[0]?.value ?? null) : rows.map((r) => r.value), count, error: null };
}
export function registerWorkspace(
  app: FastifyInstance,
  pool: Pool,
  revoke: (id: string) => Promise<unknown>,
) {
  app.post<{ Params: { resource: string } }>(
    '/crm/:resource',
    {
      preHandler: async (req) => {
        if (req.params.resource !== 'open_share') await requireAuth(req);
      },
    },
    async (req, reply) => {
      try {
        const access =
          req.params.resource === 'team_access'
            ? z
                .object({
                  values: z.object({ member: z.string().uuid(), deactivate: z.boolean() }),
                })
                .parse(req.body).values
            : null;
        const result = await scoped(pool, req.user?.id, (db, blocked) => {
          const name = req.params.resource;
          const operation =
            restrictions[name] ??
            restrictions[name + '.' + (req.body as { action?: string } | null)?.action];
          if (operation) checkAccess(blocked, operation);
          return execute(db, name, req.body);
        });
        if (access?.deactivate) await revoke(access.member);
        return result;
      } catch (err) {
        if (err instanceof z.ZodError) throw new BadRequestError('Invalid operation');
        const e = err as { code?: string; message: string };
        if (e.code && /^[0-9A-Z]{5}$/.test(e.code))
          return reply.code(e.code === '42501' ? 403 : e.code === '23505' ? 409 : 400).send({
            code: e.code,
            error:
              e.code === '23505' && req.params.resource === 'leads'
                ? 'Duplicate phone or email. Check existing and archived leads.'
                : e.code === 'P0001'
                  ? e.message
                  : 'Database operation failed (' + e.code + ')',
          });
        throw err;
      }
    },
  );
}
