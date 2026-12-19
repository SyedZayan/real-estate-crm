import { randomUUID } from 'node:crypto';
import type { MemoryDatabase } from '../../shared/memory-db.js';
import type { Profile, UserRole } from '../../shared/types.js';
import { hashPassword } from '../auth/auth.memory.js';
import type { TeamMemberView, TeamRepository } from './team.repository.js';

export class InMemoryTeamRepository implements TeamRepository {
  constructor(private readonly db: MemoryDatabase) {}

  async isDirector(userId: string): Promise<boolean> {
    const user = this.db.profiles.get(userId);
    if (!user || user.profile.role !== 'admin') return false;
    return this.db.projectAccess.some((a) => a.user_id === userId && a.can_edit);
  }

  async listMembers(): Promise<TeamMemberView[]> {
    const unitCounts = new Map<string, number>();
    for (const unit of this.db.units.values()) {
      if (unit.assigned_to) {
        unitCounts.set(unit.assigned_to, (unitCounts.get(unit.assigned_to) ?? 0) + 1);
      }
    }

    return Array.from(this.db.profiles.values()).map(({ profile }) => ({
      ...profile,
      project_access: this.db.projectAccess
        .filter((a) => a.user_id === profile.id)
        .map(({ project_id, can_edit }) => ({ project_id, can_edit })),
      assigned_units_count: unitCounts.get(profile.id) ?? 0,
    }));
  }

  async listListingReps(): Promise<Array<Pick<Profile, 'id' | 'full_name' | 'email' | 'role'>>> {
    return Array.from(this.db.profiles.values())
      .map(({ profile }) => profile)
      .filter((p) => p.role === 'admin' || p.role === 'sales_rep')
      .map(({ id, full_name, email, role }) => ({ id, full_name, email, role }));
  }

  async updateRole(userId: string, role: UserRole): Promise<Profile | null> {
    const record = this.db.profiles.get(userId);
    if (!record) return null;
    record.profile = {
      ...record.profile,
      role,
      updated_at: new Date().toISOString(),
    };
    return record.profile;
  }

  async setProjectAccess(input: {
    user_id: string;
    project_id: string;
    grant: boolean;
    can_edit: boolean;
  }): Promise<boolean> {
    if (!this.db.profiles.has(input.user_id) || !this.db.projects.has(input.project_id)) {
      return false;
    }
    this.db.projectAccess = this.db.projectAccess.filter(
      (a) => !(a.user_id === input.user_id && a.project_id === input.project_id),
    );
    if (input.grant) {
      this.db.projectAccess.push({
        user_id: input.user_id,
        project_id: input.project_id,
        can_edit: input.can_edit,
      });
    }
    return true;
  }

  async assignUnit(unitId: string, assignedTo: string | null): Promise<boolean> {
    const unit = this.db.units.get(unitId);
    if (!unit) return false;
    if (assignedTo && !this.db.profiles.has(assignedTo)) return false;
    unit.assigned_to = assignedTo;
    unit.updated_at = new Date().toISOString();
    return true;
  }

  async findByEmail(email: string): Promise<Profile | null> {
    const normalized = email.trim().toLowerCase();
    for (const record of this.db.profiles.values()) {
      if (record.profile.email.toLowerCase() === normalized) return record.profile;
    }
    return null;
  }

  async createPendingInvite(email: string, fullName: string): Promise<Profile> {
    const now = new Date().toISOString();
    const id = randomUUID();
    const profile: Profile = {
      id,
      email: email.trim().toLowerCase(),
      full_name: fullName.trim(),
      role: 'pending',
      avatar_url: null,
      phone: null,
      created_at: now,
      updated_at: now,
    };
    this.db.profiles.set(id, {
      profile,
      passwordHash: hashPassword(randomUUID()),
    });
    return profile;
  }
}
