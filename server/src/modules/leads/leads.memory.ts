import { randomUUID } from 'node:crypto';
import type {
  LeadActivityRecord,
  LeadNoteRecord,
  LeadPriority,
  LeadRecord,
  LeadStage,
  MemoryDatabase,
} from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { MappedUnitView } from '../map/map.repository.js';
import type { LeadsRepository } from './leads.repository.js';

function normalizePhone(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

export class InMemoryLeadsRepository implements LeadsRepository {
  constructor(private readonly db: MemoryDatabase) {}

  async canWorkLead(user: AuthSessionUser, lead: LeadRecord): Promise<boolean> {
    if (user.role === 'admin') return true;
    return user.role === 'sales_rep' && lead.assigned_to === user.id;
  }

  async list(
    user: AuthSessionUser,
    filters: { stage?: LeadStage; priority?: LeadPriority; include_archived?: boolean },
  ): Promise<LeadRecord[]> {
    const items: LeadRecord[] = [];
    for (const lead of this.db.leads.values()) {
      if (!(await this.canWorkLead(user, lead))) continue;
      if (!filters.include_archived && lead.archived_at !== null) continue;
      if (filters.stage && lead.stage !== filters.stage) continue;
      if (filters.priority && lead.priority !== filters.priority) continue;
      items.push(lead);
    }
    return items.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async findById(id: string): Promise<LeadRecord | null> {
    return this.db.leads.get(id) ?? null;
  }

  async findDuplicate(
    phone: string,
    email: string | null,
    excludeId?: string,
  ): Promise<LeadRecord | null> {
    const normPhone = normalizePhone(phone);
    const normEmail = email?.trim().toLowerCase() ?? null;
    for (const lead of this.db.leads.values()) {
      if (excludeId && lead.id === excludeId) continue;
      if (lead.archived_at !== null) continue;
      if (normPhone && normalizePhone(lead.phone) === normPhone) return lead;
      if (normEmail && lead.email?.toLowerCase() === normEmail) return lead;
    }
    return null;
  }

  async create(
    actor: AuthSessionUser,
    input: Omit<LeadRecord, 'id' | 'archived_at' | 'created_at' | 'updated_at'>,
  ): Promise<LeadRecord> {
    const now = new Date().toISOString();
    const lead: LeadRecord = {
      ...input,
      id: randomUUID(),
      archived_at: null,
      created_at: now,
      updated_at: now,
    };
    this.db.leads.set(lead.id, lead);
    await this.logActivity(actor, lead.id, 'lead_created', { stage: lead.stage });
    return lead;
  }

  async update(
    actor: AuthSessionUser,
    id: string,
    patch: Partial<LeadRecord>,
  ): Promise<LeadRecord | null> {
    const existing = this.db.leads.get(id);
    if (!existing) return null;
    const updated: LeadRecord = {
      ...existing,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    this.db.leads.set(id, updated);
    await this.logActivity(actor, id, 'lead_updated', {
      fields: Object.keys(patch),
    });
    return updated;
  }

  async archive(actor: AuthSessionUser, id: string): Promise<LeadRecord | null> {
    const existing = this.db.leads.get(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: LeadRecord = {
      ...existing,
      archived_at: now,
      updated_at: now,
    };
    this.db.leads.set(id, updated);
    await this.logActivity(actor, id, 'lead_archived', {});
    return updated;
  }

  async listNotes(leadId: string): Promise<LeadNoteRecord[]> {
    return Array.from(this.db.leadNotes.values())
      .filter((n) => n.lead_id === leadId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async addNote(
    actor: AuthSessionUser,
    leadId: string,
    input: { note: string; task_type: string | null; follow_up_date: string | null },
  ): Promise<LeadNoteRecord> {
    const note: LeadNoteRecord = {
      id: randomUUID(),
      lead_id: leadId,
      author_id: actor.id,
      note: input.note,
      task_type: input.task_type,
      follow_up_date: input.follow_up_date,
      is_completed: false,
      completed_at: null,
      completed_by: null,
      created_at: new Date().toISOString(),
    };
    this.db.leadNotes.set(note.id, note);
    await this.logActivity(actor, leadId, 'note_added', {
      has_follow_up: Boolean(input.follow_up_date),
    });
    return note;
  }

  async listActivity(leadId: string): Promise<LeadActivityRecord[]> {
    return this.db.leadActivities
      .filter((a) => a.lead_id === leadId)
      .sort((a, b) => b.id - a.id);
  }

  async logActivity(
    actor: AuthSessionUser,
    leadId: string,
    event: string,
    changes: Record<string, unknown> = {},
  ): Promise<LeadActivityRecord> {
    const record: LeadActivityRecord = {
      id: this.db.nextActivityId++,
      lead_id: leadId,
      actor_id: actor.id,
      actor_name: actor.full_name,
      happened_at: new Date().toISOString(),
      event,
      changes,
    };
    this.db.leadActivities.push(record);
    return record;
  }

  async matchProperties(
    user: AuthSessionUser,
    lead: LeadRecord,
    skipRows: number,
  ): Promise<MappedUnitView[]> {
    const allowedProjects = new Set(
      this.db.projectAccess.filter((a) => a.user_id === user.id).map((a) => a.project_id),
    );
    const matches: MappedUnitView[] = [];

    for (const [unitId, loc] of this.db.unitLocations.entries()) {
      const unit = this.db.units.get(unitId);
      if (!unit || unit.status !== 'Available') continue;
      const building = this.db.buildings.get(unit.building_id);
      if (!building || !allowedProjects.has(building.project_id)) continue;
      if (user.role === 'sales_rep' && unit.assigned_to !== user.id) continue;
      const project = this.db.projects.get(building.project_id);
      if (!project) continue;

      if (lead.budget_currency && loc.currency !== lead.budget_currency) continue;
      if (lead.purpose && loc.purpose !== lead.purpose) continue;
      if (lead.desired_city && loc.city.toLowerCase() !== lead.desired_city.toLowerCase()) continue;
      if (lead.preferred_type && unit.type !== lead.preferred_type) continue;
      if (lead.budget_max > 0 && unit.price > lead.budget_max) continue;
      if (lead.budget_min > 0 && unit.price < lead.budget_min) continue;
      if (lead.min_beds !== null && (loc.bedrooms ?? 0) < lead.min_beds) continue;
      if (lead.min_baths !== null && (loc.bathrooms ?? 0) < lead.min_baths) continue;
      if (lead.min_area !== null && unit.area_sqft < lead.min_area) continue;

      matches.push({
        unit,
        location: loc,
        project_id: project.id,
        project_name: project.name,
        building_name: building.name,
      });
    }

    return matches.slice(skipRows, skipRows + 6);
  }
}
