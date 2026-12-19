import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { SiteVisitRecord, VisitStatus } from '../../shared/memory-db.js';
import { withTransaction } from '../../shared/pg.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { VisitCalendarItem, VisitCountDay, VisitsRepository } from './visits.repository.js';

export class PostgresVisitsRepository implements VisitsRepository {
  constructor(private readonly pool: Pool) {}

  async findById(visitId: string): Promise<SiteVisitRecord | null> {
    const { rows } = await this.pool.query<SiteVisitRecord>(
      `SELECT id, lead_id, unit_id, agent, agent_name, starts::text, minutes, location, status, outcome, revision
       FROM public.site_visits WHERE id = $1 LIMIT 1`,
      [visitId],
    );
    return rows[0] ?? null;
  }

  async list(user: AuthSessionUser, status?: VisitStatus): Promise<VisitCalendarItem[]> {
    const { rows } = await this.pool.query<VisitCalendarItem>(
      `SELECT v.id, v.lead_id, v.unit_id, v.agent, v.agent_name, v.starts::text,
              v.minutes, v.location, v.status, v.outcome, v.revision,
              concat_ws(' ', l.first_name, l.last_name) AS person,
              coalesce(u.listing_name, u.unit_number) AS listing
       FROM public.site_visits v
       JOIN public.leads l ON l.id = v.lead_id
       JOIN public.units u ON u.id = v.unit_id
       WHERE ($1::text = 'admin' OR v.agent = $2::uuid)
         AND ($3::text IS NULL OR v.status = $3)
       ORDER BY v.starts ASC`,
      [user.role, user.id, status ?? null],
    );
    return rows;
  }

  async counts(firstDay: string, zone: string): Promise<VisitCountDay[]> {
    const { rows } = await this.pool.query<VisitCountDay>(
      `SELECT (starts AT TIME ZONE $2)::date::text AS day, count(*)::int AS total
       FROM public.site_visits
       WHERE starts >= ($1::date::timestamp AT TIME ZONE $2)
         AND starts < (($1::date + 31)::timestamp AT TIME ZONE $2)
         AND status <> 'Cancelled'
       GROUP BY 1
       ORDER BY 1`,
      [firstDay, zone],
    );
    return rows;
  }

  async saveVisit(
    actor: AuthSessionUser,
    input: {
      visit_id?: string;
      expected_revision?: number;
      lead_id: string;
      unit_id: string;
      agent: string;
      starts: string;
      minutes: 30 | 60 | 90 | 120;
      location: string;
      status: VisitStatus;
      outcome?: string | null;
    },
  ): Promise<
    SiteVisitRecord | 'CONFLICT_TIME' | 'CONFLICT_REVISION' | 'FORBIDDEN' | 'NOT_FOUND' | 'INVALID'
  > {
    return withTransaction(this.pool, async (client) => {
      const leadRes = await client.query<{ assigned_to: string | null; archived: boolean }>(
        `SELECT assigned_to, archived_at IS NOT NULL AS archived FROM public.leads WHERE id = $1`,
        [input.lead_id],
      );
      const unitRes = await client.query<{
        assigned_to: string | null;
        status: string;
        listing: string;
      }>(
        `SELECT assigned_to, status, coalesce(listing_name, unit_number) AS listing
         FROM public.units WHERE id = $1`,
        [input.unit_id],
      );
      const hostRes = await client.query<{ full_name: string }>(
        `SELECT full_name FROM public.profiles WHERE id = $1`,
        [input.agent],
      );
      const lead = leadRes.rows[0];
      const unit = unitRes.rows[0];
      const host = hostRes.rows[0];
      if (!lead || !unit || !host) return 'NOT_FOUND';

      if (actor.role !== 'admin') {
        if (lead.assigned_to !== actor.id || unit.assigned_to !== actor.id || input.agent !== actor.id) {
          return 'FORBIDDEN';
        }
      }

      if (input.visit_id) {
        const curRes = await client.query<SiteVisitRecord>(
          `SELECT id, status, revision, agent FROM public.site_visits WHERE id = $1 FOR UPDATE`,
          [input.visit_id],
        );
        const cur = curRes.rows[0];
        if (!cur) return 'NOT_FOUND';
        if (cur.revision !== input.expected_revision || cur.status !== 'Scheduled') {
          return 'CONFLICT_REVISION';
        }
      } else if (input.status !== 'Scheduled') {
        return 'INVALID';
      }

      if (input.status === 'Scheduled') {
        if (lead.archived || unit.status !== 'Available' || new Date(input.starts) <= new Date()) {
          return 'INVALID';
        }
        const conflict = await client.query(
          `SELECT 1 FROM public.site_visits
           WHERE id IS DISTINCT FROM $1::uuid
             AND status = 'Scheduled'
             AND (agent = $2::uuid OR unit_id = $3::uuid OR lead_id = $4::uuid)
             AND starts < ($5::timestamptz + make_interval(mins => $6))
             AND (starts + make_interval(mins => minutes)) > $5::timestamptz
           LIMIT 1`,
          [input.visit_id ?? null, input.agent, input.unit_id, input.lead_id, input.starts, input.minutes],
        );
        if ((conflict.rowCount ?? 0) > 0) return 'CONFLICT_TIME';
      } else if (!input.outcome?.trim()) {
        return 'INVALID';
      }

      let saved: SiteVisitRecord;
      if (!input.visit_id) {
        const { rows } = await client.query<SiteVisitRecord>(
          `INSERT INTO public.site_visits (id, lead_id, unit_id, agent, agent_name, starts, minutes, location, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id, lead_id, unit_id, agent, agent_name, starts::text, minutes, location, status, outcome, revision`,
          [
            randomUUID(),
            input.lead_id,
            input.unit_id,
            input.agent,
            host.full_name,
            input.starts,
            input.minutes,
            input.location,
            input.status,
          ],
        );
        saved = rows[0];
      } else {
        const { rows } = await client.query<SiteVisitRecord>(
          `UPDATE public.site_visits
           SET agent = $2, agent_name = $3, starts = $4, minutes = $5,
               location = $6, status = $7,
               outcome = CASE WHEN $7 <> 'Scheduled' THEN $8 ELSE NULL END,
               revision = revision + 1
           WHERE id = $1
           RETURNING id, lead_id, unit_id, agent, agent_name, starts::text, minutes, location, status, outcome, revision`,
          [
            input.visit_id,
            input.agent,
            host.full_name,
            input.starts,
            input.minutes,
            input.location,
            input.status,
            input.outcome ?? null,
          ],
        );
        saved = rows[0];
      }

      const eventName = !input.visit_id
        ? 'Site visit scheduled'
        : input.status === 'Scheduled'
          ? 'Site visit rescheduled'
          : `Site visit · ${input.status}`;

      await client.query(
        `INSERT INTO public.lead_activity (lead_id, actor_id, actor_name, event, changes)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [
          input.lead_id,
          actor.id,
          actor.full_name,
          eventName,
          JSON.stringify({
            task: `${unit.listing} · ${host.full_name}`,
            due: input.starts,
            ...(input.status !== 'Scheduled' ? { visit_outcome: input.outcome } : {}),
          }),
        ],
      );

      return saved;
    });
  }
}
