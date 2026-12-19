import type { LeadNoteRecord, LeadRecord } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';

export interface FollowUpItem extends LeadNoteRecord {
  lead: Pick<LeadRecord, 'id' | 'first_name' | 'last_name' | 'stage' | 'phone'>;
}

export interface InboxNotice {
  notice: string;
  kind: 'follow_up';
  title: string;
  lead_id: string;
  due_at: string;
  unread: boolean;
}

export interface FollowUpsRepository {
  listQueue(user: AuthSessionUser): Promise<FollowUpItem[]>;
  changeFollowUp(
    user: AuthSessionUser,
    taskId: string,
    input: {
      expected_follow_up_date?: string | null;
      next_follow_up_date?: string | null;
      is_completed?: boolean;
    },
  ): Promise<LeadNoteRecord | 'CONFLICT' | 'FORBIDDEN' | null>;
  listInbox(user: AuthSessionUser): Promise<InboxNotice[]>;
  markNoticeRead(userId: string, notice: string): Promise<void>;
}
