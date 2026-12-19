import { randomUUID } from 'node:crypto';
import type { MemoryDatabase, SiteVisitRecord, VisitStatus } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { VisitCalendarItem, VisitCountDay, VisitsRepository } from './visits.repository.js';

export class InMemoryVisitsRepository implements VisitsRepository {
  constructor(private readonly db: MemoryDatabase) {}

  async findById(visitId: string): Promise<SiteVisitRecord | null> {
    return this.db.siteVisits.get(visitId) ?? null;
  }

  async list(user: AuthSessionUser, status?: VisitStatus): Promise<VisitCalendarItem[]> {
    const items: VisitCalendarItem[] = [];
    for (const v of this.db.siteVisits.values()) {
      if (user.role !== 'admin' && v.agent !== user.id) continue;
      if (status && v.status !== status) continue;
      const lead = this.db.leads.get(v.lead_id);
      const unit = this.db.units.get(v.unit_id);
      if (!lead || !unit) continue;
      items.push({
        ...v,
        person: `${lead.first_name} ${lead.last_name}`.trim(),
        listing: unit.listing_name ?? unit.unit_number,
      });
    }
    return items.sort((a, b) => a.starts.localeCompare(b.starts));
  }

  async counts(firstDay: string, _zone: string): Promise<VisitCountDay[]> {
    const start = new Date(firstDay);
    const end = new Date(start.getTime() + 31 * 86400000);
    const grouped = new Map<string, number>();

    for (const v of this.db.siteVisits.values()) {
      if (v.status === 'Cancelled') continue;
      const d = new Date(v.starts);
      if (d < start || d >= end) continue;
      const key = d.toISOString().slice(0, 10);
      grouped.set(key, (grouped.get(key) ?? 0) + 1);
    }

    return Array.from(grouped.entries()).map(([day, total]) => ({ day, total }));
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
    const lead = this.db.leads.get(input.lead_id);
    const unit = this.db.units.get(input.unit_id);
    const host = this.db.profiles.get(input.agent)?.profile;
    if (!lead || !unit || !host) return 'NOT_FOUND';

    if (actor.role !== 'admin') {
      if (lead.assigned_to !== actor.id || unit.assigned_to !== actor.id || input.agent !== actor.id) {
        return 'FORBIDDEN';
      }
    }

    let existing: SiteVisitRecord | undefined;
    if (input.visit_id) {
      existing = this.db.siteVisits.get(input.visit_id);
      if (!existing) return 'NOT_FOUND';
      if (existing.revision !== input.expected_revision || existing.status !== 'Scheduled') {
        return 'CONFLICT_REVISION';
      }
      if (actor.role !== 'admin' && existing.agent !== actor.id) {
        return 'FORBIDDEN';
      }
    } else if (input.status !== 'Scheduled') {
      return 'INVALID';
    }

    const startMs = new Date(input.starts).getTime();
    const endMs = startMs + input.minutes * 60_000;

    if (input.status === 'Scheduled') {
      if (lead.archived_at !== null || unit.status !== 'Available' || startMs <= Date.now()) {
        return 'INVALID';
      }
      for (const s of this.db.siteVisits.values()) {
        if (s.id === input.visit_id || s.status !== 'Scheduled') continue;
        const overlapsParty =
          s.agent === input.agent || s.unit_id === input.unit_id || s.lead_id === input.lead_id;
        if (!overlapsParty) continue;
        const sStart = new Date(s.starts).getTime();
        const sEnd = sStart + s.minutes * 60_000;
        if (sStart < endMs && sEnd > startMs) {
          return 'CONFLICT_TIME';
        }
      }
    } else if (!input.outcome?.trim()) {
      return 'INVALID';
    }

    const visitId = input.visit_id ?? randomUUID();
    const record: SiteVisitRecord = {
      id: visitId,
      lead_id: input.lead_id,
      unit_id: input.unit_id,
      agent: input.agent,
      agent_name: host.full_name,
      starts: input.starts,
      minutes: input.minutes,
      location: input.location,
      status: input.status,
      outcome: input.status === 'Scheduled' ? null : (input.outcome ?? null),
      revision: existing ? existing.revision + 1 : 1,
    };
    this.db.siteVisits.set(visitId, record);

    const unitName = unit.listing_name ?? unit.unit_number;
    const eventName = !existing
      ? 'Site visit scheduled'
      : input.status === 'Scheduled'
        ? 'Site visit rescheduled'
        : `Site visit · ${input.status}`;

    this.db.leadActivities.push({
      id: this.db.nextActivityId++,
      lead_id: lead.id,
      actor_id: actor.id,
      actor_name: actor.full_name,
      happened_at: new Date().toISOString(),
      event: eventName,
      changes: {
        task: `${unitName} · ${host.full_name}`,
        due: input.starts,
        ...(input.status !== 'Scheduled' ? { visit_outcome: input.outcome } : {}),
      },
    });

    return record;
  }
}
