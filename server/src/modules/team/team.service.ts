import { randomUUID } from 'node:crypto';
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js';
import type { UserRole } from '../../shared/types.js';
import type { TeamRepository } from './team.repository.js';

export class TeamService {
  constructor(private readonly repo: TeamRepository) {}

  private async assertDirector(actorId: string): Promise<void> {
    if (!(await this.repo.isDirector(actorId))) {
      throw new ForbiddenError('Director access required.');
    }
  }

  async listMembers(actorId: string) {
    await this.assertDirector(actorId);
    return this.repo.listMembers();
  }

  async listListingReps() {
    return this.repo.listListingReps();
  }

  async updateRole(actorId: string, targetUserId: string, role: UserRole) {
    await this.assertDirector(actorId);
    const updated = await this.repo.updateRole(targetUserId, role);
    if (!updated) throw new NotFoundError('Team member not found.');
    return updated;
  }

  async setProjectAccess(
    actorId: string,
    input: { user_id: string; project_id: string; grant: boolean; can_edit: boolean },
  ) {
    await this.assertDirector(actorId);
    const ok = await this.repo.setProjectAccess(input);
    if (!ok) throw new NotFoundError('User or project not found.');
    return { updated: true as const };
  }

  async assignUnit(actorId: string, unitId: string, assignedTo: string | null) {
    await this.assertDirector(actorId);
    const ok = await this.repo.assignUnit(unitId, assignedTo);
    if (!ok) throw new NotFoundError('Unit or assignee not found.');
    return { updated: true as const };
  }

  async inviteMember(actorId: string, email: string, name: string) {
    await this.assertDirector(actorId);
    const existing = await this.repo.findByEmail(email);
    if (existing) {
      throw new ConflictError('This email is already registered.');
    }
    const profile = await this.repo.createPendingInvite(email, name);
    return {
      sent: true as const,
      invitedUserId: profile.id,
      registrationToken: randomUUID(),
    };
  }
}
