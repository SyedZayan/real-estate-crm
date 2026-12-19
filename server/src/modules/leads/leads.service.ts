import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js';
import type { LeadPriority, LeadRecord, LeadSource, LeadStage, UnitType } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { LeadsRepository } from './leads.repository.js';

export class LeadsService {
  constructor(private readonly repo: LeadsRepository) {}

  private async getAccessibleLead(user: AuthSessionUser, id: string): Promise<LeadRecord> {
    const lead = await this.repo.findById(id);
    if (!lead) throw new NotFoundError('Lead not found.');
    if (!(await this.repo.canWorkLead(user, lead))) {
      throw new ForbiddenError('You do not have access to this lead.');
    }
    return lead;
  }

  async list(
    user: AuthSessionUser,
    filters: { stage?: LeadStage; priority?: LeadPriority; include_archived?: boolean },
  ) {
    return this.repo.list(user, filters);
  }

  async getById(user: AuthSessionUser, id: string) {
    return this.getAccessibleLead(user, id);
  }

  async create(
    user: AuthSessionUser,
    input: {
      first_name: string;
      last_name: string;
      email?: string | null;
      phone: string;
      budget_currency: string;
      budget_min: number;
      budget_max: number;
      preferred_type?: UnitType | null;
      desired_city?: string | null;
      locality?: string | null;
      purpose?: 'Sale' | 'Rent' | null;
      min_beds?: number | null;
      min_baths?: number | null;
      min_area?: number | null;
      priority: LeadPriority;
      source: LeadSource;
      stage: LeadStage;
      assigned_to?: string | null;
    },
  ) {
    const dup = await this.repo.findDuplicate(input.phone, input.email ?? null);
    if (dup) {
      throw new ConflictError('A lead with this phone number or email already exists.');
    }

    return this.repo.create(user, {
      first_name: input.first_name,
      last_name: input.last_name,
      email: input.email ?? null,
      phone: input.phone,
      budget_currency: input.budget_currency,
      budget_min: input.budget_min,
      budget_max: input.budget_max,
      preferred_type: input.preferred_type ?? null,
      desired_city: input.desired_city ?? null,
      locality: input.locality ?? null,
      purpose: input.purpose ?? null,
      min_beds: input.min_beds ?? null,
      min_baths: input.min_baths ?? null,
      min_area: input.min_area ?? null,
      priority: input.priority,
      source: input.source,
      stage: input.stage,
      lost_reason: null,
      assigned_to: input.assigned_to ?? (user.role === 'sales_rep' ? user.id : null),
      created_by: user.id,
    });
  }

  async update(user: AuthSessionUser, id: string, patch: Partial<LeadRecord>) {
    const existing = await this.getAccessibleLead(user, id);
    if (patch.phone !== undefined || patch.email !== undefined) {
      const dup = await this.repo.findDuplicate(
        patch.phone ?? existing.phone,
        patch.email !== undefined ? patch.email : existing.email,
        id,
      );
      if (dup) {
        throw new ConflictError('Another lead already uses this phone number or email.');
      }
    }
    const updated = await this.repo.update(user, id, patch);
    if (!updated) throw new NotFoundError('Lead not found.');
    return updated;
  }

  async updateStage(
    user: AuthSessionUser,
    id: string,
    stage: LeadStage,
    lostReason?: string | null,
  ) {
    await this.getAccessibleLead(user, id);
    const updated = await this.repo.update(user, id, {
      stage,
      lost_reason: stage === 'Lost' ? (lostReason ?? null) : null,
    });
    if (!updated) throw new NotFoundError('Lead not found.');
    return updated;
  }

  async assign(user: AuthSessionUser, id: string, assignedTo: string | null) {
    if (user.role !== 'admin') {
      throw new ForbiddenError('Only directors/admins can reassign leads.');
    }
    await this.getAccessibleLead(user, id);
    const updated = await this.repo.update(user, id, { assigned_to: assignedTo });
    if (!updated) throw new NotFoundError('Lead not found.');
    return updated;
  }

  async archive(user: AuthSessionUser, id: string) {
    await this.getAccessibleLead(user, id);
    const archived = await this.repo.archive(user, id);
    if (!archived) throw new NotFoundError('Lead not found.');
    return archived;
  }

  async listNotes(user: AuthSessionUser, id: string) {
    await this.getAccessibleLead(user, id);
    return this.repo.listNotes(id);
  }

  async addNote(
    user: AuthSessionUser,
    id: string,
    input: { note: string; task_type?: string | null; follow_up_date?: string | null },
  ) {
    await this.getAccessibleLead(user, id);
    return this.repo.addNote(user, id, {
      note: input.note,
      task_type: input.task_type ?? null,
      follow_up_date: input.follow_up_date ?? null,
    });
  }

  async listActivity(user: AuthSessionUser, id: string) {
    await this.getAccessibleLead(user, id);
    return this.repo.listActivity(id);
  }

  async logContact(user: AuthSessionUser, id: string, channel: string) {
    await this.getAccessibleLead(user, id);
    return this.repo.logActivity(user, id, 'lead_contacted', { channel });
  }

  async matchProperties(user: AuthSessionUser, id: string, skipRows: number) {
    const lead = await this.getAccessibleLead(user, id);
    return this.repo.matchProperties(user, lead, skipRows);
  }
}
