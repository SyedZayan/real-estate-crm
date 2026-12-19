import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type {
  LeadActivityRecord,
  LeadNoteRecord,
  LeadPriority,
  LeadRecord,
  LeadStage,
} from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { MappedUnitView } from '../map/map.repository.js';
import { PostgresMapRepository } from '../map/map.postgres.js';
import type { LeadsRepository } from './leads.repository.js';

export class PostgresLeadsRepository implements LeadsRepository {
  private readonly mapRepo: PostgresMapRepository;

  constructor(private readonly pool: Pool) {
    this.mapRepo = new PostgresMapRepository(pool);
  }

  async canWorkLead(user: AuthSessionUser, lead: LeadRecord): Promise<boolean> {
    if (user.role === 'admin') return true;
    return user.role === 'sales_rep' && lead.assigned_to === user.id;
  }

  async list(
    user: AuthSessionUser,
    filters: { stage?: LeadStage; priority?: LeadPriority; include_archived?: boolean },
  ): Promise<LeadRecord[]> {
    const { rows } = await this.pool.query<LeadRecord>(
      `SELECT id, first_name, last_name, email, phone, budget_currency,
              budget_min::float8, budget_max::float8, preferred_type, desired_city,
              locality, purpose, min_beds, min_baths, min_area::float8,
              priority, source, stage, lost_reason, assigned_to, created_by,
              archived_at::text, created_at::text, updated_at::text
       FROM public.leads
       WHERE ($1::text = 'admin' OR assigned_to = $2::uuid)
         AND ($3::boolean = true OR archived_at IS NULL)
         AND ($4::text IS NULL OR stage = $4)
         AND ($5::text IS NULL OR priority = $5)
       ORDER BY updated_at DESC`,
      [
        user.role,
        user.id,
        filters.include_archived ?? false,
        filters.stage ?? null,
        filters.priority ?? null,
      ],
    );
    return rows;
  }

  async findById(id: string): Promise<LeadRecord | null> {
    const { rows } = await this.pool.query<LeadRecord>(
      `SELECT id, first_name, last_name, email, phone, budget_currency,
              budget_min::float8, budget_max::float8, preferred_type, desired_city,
              locality, purpose, min_beds, min_baths, min_area::float8,
              priority, source, stage, lost_reason, assigned_to, created_by,
              archived_at::text, created_at::text, updated_at::text
       FROM public.leads WHERE id = $1 LIMIT 1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async findDuplicate(
    phone: string,
    email: string | null,
    excludeId?: string,
  ): Promise<LeadRecord | null> {
    const normPhone = phone.replace(/[^\d]/g, '');
    const { rows } = await this.pool.query<LeadRecord>(
      `SELECT id, first_name, last_name, email, phone, budget_currency,
              budget_min::float8, budget_max::float8, preferred_type, desired_city,
              locality, purpose, min_beds, min_baths, min_area::float8,
              priority, source, stage, lost_reason, assigned_to, created_by,
              archived_at::text, created_at::text, updated_at::text
       FROM public.leads
       WHERE archived_at IS NULL
         AND ($3::uuid IS NULL OR id <> $3)
         AND (
           regexp_replace(phone, '[^0-9]', '', 'g') = $1
           OR ($2::text IS NOT NULL AND lower(email) = lower($2))
         )
       LIMIT 1`,
      [normPhone, email, excludeId ?? null],
    );
    return rows[0] ?? null;
  }

  async create(
    actor: AuthSessionUser,
    input: Omit<LeadRecord, 'id' | 'archived_at' | 'created_at' | 'updated_at'>,
  ): Promise<LeadRecord> {
    const id = randomUUID();
    const { rows } = await this.pool.query<LeadRecord>(
      `INSERT INTO public.leads (
         id, first_name, last_name, email, phone, budget_currency, budget_min, budget_max,
         preferred_type, desired_city, locality, purpose, min_beds, min_baths, min_area,
         priority, source, stage, lost_reason, assigned_to, created_by
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8,
         $9, $10, $11, $12, $13, $14, $15,
         $16, $17, $18, $19, $20, $21
       )
       RETURNING id, first_name, last_name, email, phone, budget_currency,
                 budget_min::float8, budget_max::float8, preferred_type, desired_city,
                 locality, purpose, min_beds, min_baths, min_area::float8,
                 priority, source, stage, lost_reason, assigned_to, created_by,
                 archived_at::text, created_at::text, updated_at::text`,
      [
        id,
        input.first_name,
        input.last_name,
        input.email,
        input.phone,
        input.budget_currency,
        input.budget_min,
        input.budget_max,
        input.preferred_type,
        input.desired_city,
        input.locality,
        input.purpose,
        input.min_beds,
        input.min_baths,
        input.min_area,
        input.priority,
        input.source,
        input.stage,
        input.lost_reason,
        input.assigned_to,
        actor.id,
      ],
    );
    await this.logActivity(actor, id, 'lead_created', { stage: input.stage });
    return rows[0];
  }

  async update(
    actor: AuthSessionUser,
    id: string,
    patch: Partial<LeadRecord>,
  ): Promise<LeadRecord | null> {
    const allowed: Array<keyof LeadRecord> = [
      'first_name',
      'last_name',
      'email',
      'phone',
      'budget_currency',
      'budget_min',
      'budget_max',
      'preferred_type',
      'desired_city',
      'locality',
      'purpose',
      'min_beds',
      'min_baths',
      'min_area',
      'priority',
      'source',
      'stage',
      'lost_reason',
      'assigned_to',
    ];
    const sets: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    for (const key of allowed) {
      if (patch[key] !== undefined) {
        sets.push(`${key} = $${idx++}`);
        values.push(patch[key]);
      }
    }
    if (sets.length === 0) return this.findById(id);
    sets.push(`updated_at = now()`);
    values.push(id);

    const { rows } = await this.pool.query<LeadRecord>(
      `UPDATE public.leads SET ${sets.join(', ')} WHERE id = $${idx}
       RETURNING id, first_name, last_name, email, phone, budget_currency,
                 budget_min::float8, budget_max::float8, preferred_type, desired_city,
                 locality, purpose, min_beds, min_baths, min_area::float8,
                 priority, source, stage, lost_reason, assigned_to, created_by,
                 archived_at::text, created_at::text, updated_at::text`,
      values,
    );
    if (!rows[0]) return null;
    await this.logActivity(actor, id, 'lead_updated', { fields: Object.keys(patch) });
    return rows[0];
  }

  async archive(actor: AuthSessionUser, id: string): Promise<LeadRecord | null> {
    const { rows } = await this.pool.query<LeadRecord>(
      `UPDATE public.leads SET archived_at = now(), updated_at = now() WHERE id = $1
       RETURNING id, first_name, last_name, email, phone, budget_currency,
                 budget_min::float8, budget_max::float8, preferred_type, desired_city,
                 locality, purpose, min_beds, min_baths, min_area::float8,
                 priority, source, stage, lost_reason, assigned_to, created_by,
                 archived_at::text, created_at::text, updated_at::text`,
      [id],
    );
    if (!rows[0]) return null;
    await this.logActivity(actor, id, 'lead_archived', {});
    return rows[0];
  }

  async listNotes(leadId: string): Promise<LeadNoteRecord[]> {
    const { rows } = await this.pool.query<LeadNoteRecord>(
      `SELECT id, lead_id, author_id, note, task_type,
              follow_up_date::text, is_completed, completed_at::text,
              completed_by, created_at::text
       FROM public.lead_notes WHERE lead_id = $1 ORDER BY created_at DESC`,
      [leadId],
    );
    return rows;
  }

  async addNote(
    actor: AuthSessionUser,
    leadId: string,
    input: { note: string; task_type: string | null; follow_up_date: string | null },
  ): Promise<LeadNoteRecord> {
    const { rows } = await this.pool.query<LeadNoteRecord>(
      `INSERT INTO public.lead_notes (id, lead_id, author_id, note, task_type, follow_up_date)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, lead_id, author_id, note, task_type,
                 follow_up_date::text, is_completed, completed_at::text,
                 completed_by, created_at::text`,
      [randomUUID(), leadId, actor.id, input.note, input.task_type, input.follow_up_date],
    );
    await this.logActivity(actor, leadId, 'note_added', {
      has_follow_up: Boolean(input.follow_up_date),
    });
    return rows[0];
  }

  async listActivity(leadId: string): Promise<LeadActivityRecord[]> {
    const { rows } = await this.pool.query<LeadActivityRecord>(
      `SELECT id::int, lead_id, actor_id, actor_name, happened_at::text, event, changes
       FROM public.lead_activity WHERE lead_id = $1 ORDER BY id DESC`,
      [leadId],
    );
    return rows;
  }

  async logActivity(
    actor: AuthSessionUser,
    leadId: string,
    event: string,
    changes: Record<string, unknown> = {},
  ): Promise<LeadActivityRecord> {
    const { rows } = await this.pool.query<LeadActivityRecord>(
      `INSERT INTO public.lead_activity (lead_id, actor_id, actor_name, event, changes)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id::int, lead_id, actor_id, actor_name, happened_at::text, event, changes`,
      [leadId, actor.id, actor.full_name, event, JSON.stringify(changes)],
    );
    return rows[0];
  }

  async matchProperties(
    user: AuthSessionUser,
    lead: LeadRecord,
    skipRows: number,
  ): Promise<MappedUnitView[]> {
    const all = await this.mapRepo.searchMappedUnits(user.id, user.role, {
      city: lead.desired_city ?? undefined,
      type: lead.preferred_type ?? undefined,
      purpose: lead.purpose ?? undefined,
      currency: lead.budget_currency || undefined,
      beds: lead.min_beds ?? undefined,
      baths: lead.min_baths ?? undefined,
      area: lead.min_area ?? undefined,
      min: lead.budget_min > 0 ? lead.budget_min : undefined,
      max: lead.budget_max > 0 ? lead.budget_max : undefined,
    });
    return all.filter((m) => m.unit.status === 'Available').slice(skipRows, skipRows + 6);
  }
}
