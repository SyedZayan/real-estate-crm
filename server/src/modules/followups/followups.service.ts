import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { FollowUpsRepository } from './followups.repository.js';

export class FollowUpsService {
  constructor(private readonly repo: FollowUpsRepository) {}

  async listQueue(user: AuthSessionUser) {
    return this.repo.listQueue(user);
  }

  async changeFollowUp(
    user: AuthSessionUser,
    taskId: string,
    input: {
      expected_follow_up_date?: string | null;
      next_follow_up_date?: string | null;
      is_completed?: boolean;
    },
  ) {
    const result = await this.repo.changeFollowUp(user, taskId, input);
    if (result === null) throw new NotFoundError('Follow-up task not found.');
    if (result === 'FORBIDDEN') throw new ForbiddenError('Access denied for this follow-up.');
    if (result === 'CONFLICT') {
      throw new ConflictError('Follow-up was updated by someone else. Reload and try again.');
    }
    return result;
  }

  async listInbox(user: AuthSessionUser) {
    const items = await this.repo.listInbox(user);
    return {
      items,
      unread_count: items.filter((i) => i.unread).length,
    };
  }

  async markNoticeRead(user: AuthSessionUser, notice: string) {
    await this.repo.markNoticeRead(user.id, notice);
    return { read: true as const };
  }
}
