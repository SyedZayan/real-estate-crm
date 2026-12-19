import type { Pool } from 'pg';
import type { LeadStage, MemoryDatabase } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import { InMemoryBookingsRepository } from '../bookings/bookings.memory.js';
import { PostgresBookingsRepository } from '../bookings/bookings.postgres.js';

export interface DashboardSummary {
  totalLeads: number;
  activeLeads: number;
  bookedLeads: number;
  availableUnits: number;
  bookedUnits: number;
  followUpsToday: number;
  leadsByStage: Record<LeadStage, number>;
  bookingTotals: Array<{ currency: string; count: number; reserved: number; tokens: number }>;
  recentBookings: unknown[];
  upcomingFollowUps: unknown[];
}

export interface DashboardRepository {
  getSummary(user: AuthSessionUser, dayStart?: string, dayEnd?: string): Promise<DashboardSummary>;
}

export class InMemoryDashboardRepository implements DashboardRepository {
  private readonly bookingsRepo: InMemoryBookingsRepository;

  constructor(private readonly db: MemoryDatabase) {
    this.bookingsRepo = new InMemoryBookingsRepository(db);
  }

  async getSummary(
    user: AuthSessionUser,
    dayStart?: string,
    dayEnd?: string,
  ): Promise<DashboardSummary> {
    const startMs = dayStart ? new Date(dayStart).getTime() : new Date().setHours(0, 0, 0, 0);
    const endMs = dayEnd ? new Date(dayEnd).getTime() : new Date().setHours(23, 59, 59, 999);

    const leadsByStage: Record<LeadStage, number> = {
      New: 0,
      Contacted: 0,
      'Site Visit': 0,
      Interested: 0,
      Negotiation: 0,
      Booked: 0,
      Lost: 0,
    };

    const visibleLeads = Array.from(this.db.leads.values()).filter((l) => {
      if (l.archived_at !== null) return false;
      if (user.role === 'admin') return true;
      return l.assigned_to === user.id;
    });

    for (const lead of visibleLeads) {
      leadsByStage[lead.stage] += 1;
    }

    const allowedProjects = new Set(
      this.db.projectAccess.filter((a) => a.user_id === user.id).map((a) => a.project_id),
    );
    const allowedBuildings = new Set(
      Array.from(this.db.buildings.values())
        .filter((b) => allowedProjects.has(b.project_id))
        .map((b) => b.id),
    );

    let availableUnits = 0;
    let bookedUnits = 0;
    for (const unit of this.db.units.values()) {
      if (!allowedBuildings.has(unit.building_id)) continue;
      if (user.role === 'sales_rep' && unit.assigned_to !== user.id) continue;
      if (unit.status === 'Available') availableUnits += 1;
      else bookedUnits += 1;
    }

    const visibleLeadIds = new Set(visibleLeads.map((l) => l.id));
    const upcomingFollowUps = Array.from(this.db.leadNotes.values())
      .filter((n) => !n.follow_up_date || n.is_completed || !visibleLeadIds.has(n.lead_id) ? false : true)
      .sort((a, b) => (a.follow_up_date ?? '').localeCompare(b.follow_up_date ?? ''));

    const followUpsToday = upcomingFollowUps.filter((n) => {
      const t = new Date(n.follow_up_date!).getTime();
      return t >= startMs && t <= endMs;
    }).length;

    const bookingTotals = await this.bookingsRepo.totals(user);
    const recent = await this.bookingsRepo.list(user, 1, 5);

    return {
      totalLeads: visibleLeads.length,
      activeLeads: visibleLeads.filter((l) => l.stage !== 'Booked' && l.stage !== 'Lost').length,
      bookedLeads: leadsByStage.Booked,
      availableUnits,
      bookedUnits,
      followUpsToday,
      leadsByStage,
      bookingTotals,
      recentBookings: recent.items,
      upcomingFollowUps: upcomingFollowUps.slice(0, 5),
    };
  }
}

export class PostgresDashboardRepository implements DashboardRepository {
  private readonly bookingsRepo: PostgresBookingsRepository;

  constructor(private readonly pool: Pool) {
    this.bookingsRepo = new PostgresBookingsRepository(pool);
  }

  async getSummary(
    user: AuthSessionUser,
    dayStart?: string,
    dayEnd?: string,
  ): Promise<DashboardSummary> {
    const startIso = dayStart ?? new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
    const endIso = dayEnd ?? new Date(new Date().setHours(23, 59, 59, 999)).toISOString();

    const leadsByStage: Record<LeadStage, number> = {
      New: 0,
      Contacted: 0,
      'Site Visit': 0,
      Interested: 0,
      Negotiation: 0,
      Booked: 0,
      Lost: 0,
    };

    const stageRes = await this.pool.query<{ stage: LeadStage; count: number }>(
      `SELECT stage, count(*)::int AS count
       FROM public.leads
       WHERE archived_at IS NULL AND ($1::text = 'admin' OR assigned_to = $2::uuid)
       GROUP BY stage`,
      [user.role, user.id],
    );
    let totalLeads = 0;
    for (const row of stageRes.rows) {
      leadsByStage[row.stage] = row.count;
      totalLeads += row.count;
    }

    const unitRes = await this.pool.query<{ available: number; booked: number }>(
      `SELECT
         count(*) FILTER (WHERE u.status = 'Available')::int AS available,
         count(*) FILTER (WHERE u.status = 'Booked')::int AS booked
       FROM public.units u
       JOIN public.buildings b ON b.id = u.building_id
       JOIN public.map_project_access a ON a.project_id = b.project_id AND a.user_id = $1
       WHERE ($2::text <> 'sales_rep' OR u.assigned_to = $1)`,
      [user.id, user.role],
    );

    const followUpRes = await this.pool.query<{
      id: string;
      lead_id: string;
      note: string;
      follow_up_date: string;
    }>(
      `SELECT n.id, n.lead_id, n.note, n.follow_up_date::text
       FROM public.lead_notes n
       JOIN public.leads l ON l.id = n.lead_id
       WHERE n.follow_up_date IS NOT NULL
         AND n.is_completed = false
         AND l.archived_at IS NULL
         AND ($1::text = 'admin' OR l.assigned_to = $2::uuid)
       ORDER BY n.follow_up_date ASC
       LIMIT 5`,
      [user.role, user.id],
    );

    const todayCountRes = await this.pool.query<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM public.lead_notes n
       JOIN public.leads l ON l.id = n.lead_id
       WHERE n.follow_up_date BETWEEN $3::timestamptz AND $4::timestamptz
         AND n.is_completed = false
         AND l.archived_at IS NULL
         AND ($1::text = 'admin' OR l.assigned_to = $2::uuid)`,
      [user.role, user.id, startIso, endIso],
    );

    const bookingTotals = await this.bookingsRepo.totals(user);
    const recent = await this.bookingsRepo.list(user, 1, 5);

    return {
      totalLeads,
      activeLeads: totalLeads - leadsByStage.Booked - leadsByStage.Lost,
      bookedLeads: leadsByStage.Booked,
      availableUnits: unitRes.rows[0]?.available ?? 0,
      bookedUnits: unitRes.rows[0]?.booked ?? 0,
      followUpsToday: todayCountRes.rows[0]?.count ?? 0,
      leadsByStage,
      bookingTotals,
      recentBookings: recent.items,
      upcomingFollowUps: followUpRes.rows,
    };
  }
}

export class DashboardService {
  constructor(private readonly repo: DashboardRepository) {}

  async getSummary(user: AuthSessionUser, dayStart?: string, dayEnd?: string) {
    return this.repo.getSummary(user, dayStart, dayEnd);
  }
}
