import { BadRequestError, ForbiddenError, NotFoundError } from '../../shared/errors.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { SharesRepository } from './shares.repository.js';

export class SharesService {
  constructor(private readonly repo: SharesRepository) {}

  async listMine(user: AuthSessionUser) {
    return this.repo.listMine(user.id);
  }

  async createShare(
    user: AuthSessionUser,
    input: { units: string[]; title: string; contact: string; days: 1 | 3 | 7 },
  ) {
    const result = await this.repo.createShare(user, input);
    if (result === 'NO_ELIGIBLE_UNITS') {
      throw new BadRequestError('Select 1–10 available units that you have access to.');
    }
    return result;
  }

  async revokeShare(user: AuthSessionUser, token: string) {
    const result = await this.repo.revokeShare(user.id, token);
    if (result === 'NOT_FOUND') throw new NotFoundError('Share link not found.');
    if (result === 'FORBIDDEN') throw new ForbiddenError('Only the link creator can revoke it.');
    return { revoked: true as const };
  }

  async openPublicShare(token: string) {
    const data = await this.repo.openPublicShare(token);
    if (!data) {
      throw new NotFoundError('This shortlist is no longer available.');
    }
    return data;
  }
}
