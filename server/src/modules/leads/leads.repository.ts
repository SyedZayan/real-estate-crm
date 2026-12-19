import type {
  LeadActivityRecord,
  LeadNoteRecord,
  LeadPriority,
  LeadRecord,
  LeadStage,
} from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { MappedUnitView } from '../map/map.repository.js';

export interface LeadsRepository {
  canWorkLead(user: AuthSessionUser, lead: LeadRecord): Promise<boolean>;
  list(
    user: AuthSessionUser,
    filters: { stage?: LeadStage; priority?: LeadPriority; include_archived?: boolean },
  ): Promise<LeadRecord[]>;
  findById(id: string): Promise<LeadRecord | null>;
  findDuplicate(phone: string, email: string | null, excludeId?: string): Promise<LeadRecord | null>;
  create(
    actor: AuthSessionUser,
    input: Omit<LeadRecord, 'id' | 'archived_at' | 'created_at' | 'updated_at'>,
  ): Promise<LeadRecord>;
  update(actor: AuthSessionUser, id: string, patch: Partial<LeadRecord>): Promise<LeadRecord | null>;
  archive(actor: AuthSessionUser, id: string): Promise<LeadRecord | null>;
  listNotes(leadId: string): Promise<LeadNoteRecord[]>;
  addNote(
    actor: AuthSessionUser,
    leadId: string,
    input: { note: string; task_type: string | null; follow_up_date: string | null },
  ): Promise<LeadNoteRecord>;
  listActivity(leadId: string): Promise<LeadActivityRecord[]>;
  logActivity(
    actor: AuthSessionUser,
    leadId: string,
    event: string,
    changes?: Record<string, unknown>,
  ): Promise<LeadActivityRecord>;
  matchProperties(
    user: AuthSessionUser,
    lead: LeadRecord,
    skipRows: number,
  ): Promise<MappedUnitView[]>;
}
