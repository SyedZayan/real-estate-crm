import type { SiteVisitRecord, VisitStatus } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';

export interface VisitCalendarItem extends SiteVisitRecord {
  person: string;
  listing: string;
}

export interface VisitCountDay {
  day: string;
  total: number;
}

export interface VisitsRepository {
  list(user: AuthSessionUser, status?: VisitStatus): Promise<VisitCalendarItem[]>;
  counts(firstDay: string, zone: string): Promise<VisitCountDay[]>;
  saveVisit(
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
  ): Promise<SiteVisitRecord | 'CONFLICT_TIME' | 'CONFLICT_REVISION' | 'FORBIDDEN' | 'NOT_FOUND' | 'INVALID'>;
  findById(visitId: string): Promise<SiteVisitRecord | null>;
}
