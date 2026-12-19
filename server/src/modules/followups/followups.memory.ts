import type { LeadNoteRecord, MemoryDatabase } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { FollowUpItem, FollowUpsRepository, InboxNotice } from './followups.repository.js';

export class InMemoryFollowUpsRepository implements FollowUpsRepository {
  constructor(private readonly db: MemoryDatabase) {}

  private canAccessLead(user: AuthSessionUser, leadAssignedTo: string | null): boolean {
    if (user.role === 'admin') return true;
    return user.role === 'sales_rep' && leadAssignedTo === user.id;
  }

  async listQueue(user: AuthSessionUser): Promise<FollowUpItem[]> {
    const items: FollowUpItem[] = [];
    for (const note of this.db.leadNotes.values()) {
      if (!note.follow_up_date) continue;
      const lead = this.db.leads.get(note.lead_id);
      if (!lead || lead.archived_at !== null) continue;
      if (!this.canAccessLead(user, lead.assigned_to)) continue;
      items.push({
        ...note,
        lead: {
          id: lead.id,
          first_name: lead.first_name,
          last_name: lead.last_name,
          stage: lead.stage,
          phone: lead.phone,
        },
      });
    }
    return items.sort((a, b) =>
      (a.follow_up_date ?? '').localeCompare(b.follow_up_date ?? ''),
    );
  }

  async changeFollowUp(
    user: AuthSessionUser,
    taskId: string,
    input: {
      expected_follow_up_date?: string | null;
      next_follow_up_date?: string | null;
      is_completed?: boolean;
    },
  ): Promise<LeadNoteRecord | 'CONFLICT' | 'FORBIDDEN' | null> {
    const note = this.db.leadNotes.get(taskId);
    if (!note) return null;
    const lead = this.db.leads.get(note.lead_id);
    if (!lead || !this.canAccessLead(user, lead.assigned_to)) return 'FORBIDDEN';

    if (
      input.expected_follow_up_date !== undefined &&
      note.follow_up_date !== input.expected_follow_up_date
    ) {
      return 'CONFLICT';
    }

    const updated: LeadNoteRecord = {
      ...note,
      follow_up_date:
        input.next_follow_up_date !== undefined ? input.next_follow_up_date : note.follow_up_date,
      is_completed: input.is_completed ?? note.is_completed,
      completed_at: input.is_completed ? new Date().toISOString() : note.completed_at,
      completed_by: input.is_completed ? user.id : note.completed_by,
    };
    this.db.leadNotes.set(taskId, updated);
    return updated;
  }

  async listInbox(user: AuthSessionUser): Promise<InboxNotice[]> {
    const queue = await this.listQueue(user);
    return queue
      .filter((item) => !item.is_completed && item.follow_up_date)
      .map((item) => {
        const notice = `followup:${item.id}`;
        return {
          notice,
          kind: 'follow_up' as const,
          title: `${item.lead.first_name} ${item.lead.last_name}: ${item.note}`,
          lead_id: item.lead_id,
          due_at: item.follow_up_date!,
          unread: !this.db.noticeReads.has(`${user.id}:${notice}`),
        };
      });
  }

  async markNoticeRead(userId: string, notice: string): Promise<void> {
    this.db.noticeReads.add(`${userId}:${notice}`);
  }
}
