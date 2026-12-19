import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js';
import type { VisitStatus } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { VisitsRepository } from './visits.repository.js';

export class VisitsService {
  constructor(private readonly repo: VisitsRepository) {}

  async list(user: AuthSessionUser, status?: VisitStatus) {
    return this.repo.list(user, status);
  }

  async counts(firstDay: string, zone: string) {
    return this.repo.counts(firstDay, zone);
  }

  async schedule(
    actor: AuthSessionUser,
    input: {
      lead_id: string;
      unit_id: string;
      agent?: string;
      starts: string;
      minutes: 30 | 60 | 90 | 120;
      location: string;
    },
  ) {
    return this.handleSaveResult(
      await this.repo.saveVisit(actor, {
        ...input,
        agent: input.agent ?? actor.id,
        status: 'Scheduled',
      }),
    );
  }

  async update(
    actor: AuthSessionUser,
    visitId: string,
    input: {
      expected_revision: number;
      agent?: string;
      starts?: string;
      minutes?: 30 | 60 | 90 | 120;
      location?: string;
      status: VisitStatus;
      outcome?: string | null;
    },
  ) {
    const existing = await this.repo.findById(visitId);
    if (!existing) throw new NotFoundError('Site visit not found.');

    return this.handleSaveResult(
      await this.repo.saveVisit(actor, {
        visit_id: visitId,
        expected_revision: input.expected_revision,
        lead_id: existing.lead_id,
        unit_id: existing.unit_id,
        agent: input.agent ?? existing.agent,
        starts: input.starts ?? existing.starts,
        minutes: input.minutes ?? existing.minutes,
        location: input.location ?? existing.location,
        status: input.status,
        outcome: input.outcome,
      }),
    );
  }

  private handleSaveResult<T>(
    result: T | 'CONFLICT_TIME' | 'CONFLICT_REVISION' | 'FORBIDDEN' | 'NOT_FOUND' | 'INVALID',
  ): T {
    if (result === 'NOT_FOUND') throw new NotFoundError('Visit, lead, unit, or agent not found.');
    if (result === 'FORBIDDEN') throw new ForbiddenError('Visit access denied.');
    if (result === 'CONFLICT_REVISION') {
      throw new ConflictError('Visit changed or is no longer scheduled. Reload and try again.');
    }
    if (result === 'CONFLICT_TIME') {
      throw new ConflictError('Time conflict for this agent, property, or lead.');
    }
    if (result === 'INVALID') {
      throw new BadRequestError('Choose an active lead, available unit, future time, or valid outcome.');
    }
    return result;
  }
}
