import type { Pool } from 'pg';
import type { LeadNoteRecord } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { FollowUpItem, FollowUpsRepository, InboxNotice } from './followups.repository.js';

export class PostgresFollowUpsRepository implements FollowUpsRepository {
  constructor(private readonly pool: Pool) {}

  async listQueue(user: AuthSessionUser): Promise<FollowUpItem[]> {
    const { rows } = await this.pool.query<
      LeadNoteRecord & {
        lead_first_name: string;
        lead_last_name: string;
        lead_stage: FollowUpItem['lead']['stage'];
        lead_phone: string;
      }
    >(
      `SELECT n.id, n.lead_id, n.author_id, n.note, n.task_type,
              n.follow_up_date::text, n.is_completed, n.completed_at::text,
              n.completed_by, n.created_at::text,
              l.first_name AS lead_first_name, l.last_name AS lead_last_name,
              l.stage AS lead_stage, l.phone AS lead_phone
       FROM public.lead_notes n
       JOIN public.leads l ON l.id = n.lead_id
       WHERE n.follow_up_date IS NOT NULL
         AND l.archived_at IS NULL
         AND ($1::text = 'admin' OR l.assigned_to = $2::uuid)
       ORDER BY n.follow_up_date ASC`,
      [user.role, user.id],
    );

    return rows.map((r) => ({
      id: r.id,
      lead_id: r.lead_id,
      author_id: r.author_id,
      note: r.note,
      task_type: r.task_type,
      follow_up_date: r.follow_up_date,
      is_completed: r.is_completed,
      completed_at: r.completed_at,
      completed_by: r.completed_by,
      created_at: r.created_at,
      lead: {
        id: r.lead_id,
        first_name: r.lead_first_name,
        last_name: r.lead_last_name,
        stage: r.lead_stage,
        phone: r.lead_phone,
      },
    }));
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
    const check = await this.pool.query<{ assigned_to: string | null; follow_up_date: string | null }>(
      `SELECT l.assigned_to, n.follow_up_date::text
       FROM public.lead_notes n
       JOIN public.leads l ON l.id = n.lead_id
       WHERE n.id = $1 LIMIT 1`,
      [taskId],
    );
    const existing = check.rows[0];
    if (!existing) return null;
    if (user.role !== 'admin' && existing.assigned_to !== user.id) return 'FORBIDDEN';
    if (
      input.expected_follow_up_date !== undefined &&
      existing.follow_up_date !== input.expected_follow_up_date
    ) {
      return 'CONFLICT';
    }

    const { rows } = await this.pool.query<LeadNoteRecord>(
      `UPDATE public.lead_notes
       SET follow_up_date = COALESCE($2::timestamptz, follow_up_date),
           is_completed = COALESCE($3, is_completed),
           completed_at = CASE WHEN $3 = true THEN now() ELSE completed_at END,
           completed_by = CASE WHEN $3 = true THEN $4::uuid ELSE completed_by END
       WHERE id = $1
       RETURNING id, lead_id, author_id, note, task_type,
                 follow_up_date::text, is_completed, completed_at::text,
                 completed_by, created_at::text`,
      [taskId, input.next_follow_up_date ?? null, input.is_completed ?? null, user.id],
    );
    return rows[0] ?? null;
  }

  async listInbox(user: AuthSessionUser): Promise<InboxNotice[]> {
    const { rows } = await this.pool.query<{
      id: string;
      lead_id: string;
      note: string;
      follow_up_date: string;
      first_name: string;
      last_name: string;
      unread: boolean;
    }>(
      `SELECT n.id, n.lead_id, n.note, n.follow_up_date::text,
              l.first_name, l.last_name,
              (nr.notice IS NULL) AS unread
       FROM public.lead_notes n
       JOIN public.leads l ON l.id = n.lead_id
       LEFT JOIN public.notice_reads nr
         ON nr.user_id = $2::uuid AND nr.notice = ('followup:' || n.id::text)
       WHERE n.follow_up_date IS NOT NULL
         AND n.is_completed = false
         AND l.archived_at IS NULL
         AND ($1::text = 'admin' OR l.assigned_to = $2::uuid)
       ORDER BY n.follow_up_date ASC`,
      [user.role, user.id],
    );

    return rows.map((r) => ({
      notice: `followup:${r.id}`,
      kind: 'follow_up' as const,
      title: `${r.first_name} ${r.last_name}: ${r.note}`,
      lead_id: r.lead_id,
      due_at: r.follow_up_date,
      unread: r.unread,
    }));
  }

  async markNoticeRead(userId: string, notice: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO public.notice_reads (user_id, notice)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [userId, notice],
    );
  }
}
