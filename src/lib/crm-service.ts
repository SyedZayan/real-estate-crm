import { nodeAuthApi } from './api/auth';
import { setApiToken } from './api/client';
import { bookingPageSize } from './booking-report';
import {
  Lead,
  LeadStage,
  PropertyUnit,
  Project,
  Building,
  Booking,
  BookingTotal,
  LeadNote,
  Profile,
  DashboardMetrics,
  UserRole,
} from './types/crm';
import { createClient } from './api/database';
const isBrowser = () => typeof window !== 'undefined';
const crmStore = { profiles: [] as Profile[], currentUserId: '', isAuthenticated: false };
export const crmService = {
  async restoreProfile(id: string): Promise<Profile> {
    {
      const profile = await nodeAuthApi.me();
      crmStore.profiles = [profile];
      crmStore.currentUserId = profile.id;
      crmStore.isAuthenticated = true;
      window.dispatchEvent(new Event('crm-auth-changed'));
      window.dispatchEvent(new Event('crm-user-changed'));
      return profile;
    }
  },
  syncProfile(profile: Profile) {
    if (!crmStore.isAuthenticated || crmStore.currentUserId !== profile.id) return;
    crmStore.profiles = [profile];
    window.dispatchEvent(new Event('crm-user-changed'));
  },
  isAuthenticated() {
    return crmStore.isAuthenticated;
  },
  async loginWithCredentials(email: string, password?: string,factor?:string): Promise<Profile> {
    const cleanEmail = email.toLowerCase().trim();
    {
      if (!password) throw new Error('Password is required.');
      const profile = await nodeAuthApi.login(cleanEmail, password,factor);
      crmStore.profiles = [profile];
      crmStore.currentUserId = profile.id;
      crmStore.isAuthenticated = true;
      window.dispatchEvent(new Event('crm-auth-changed'));
      window.dispatchEvent(new Event('crm-user-changed'));
      return profile;
    }
  },
  async signUpWithCredentials(params: {code?:string;
    email: string;
    password: string;
    fullName: string;
    role?: 'admin' | 'sales_rep' | 'pending';
    phone?: string;
  }): Promise<{ user: Profile; requiresEmailConfirmation?: boolean }> {
    const cleanEmail = params.email.toLowerCase().trim();
    const cleanName = params.fullName.trim();
    // Newly registered users default to 'pending' until an administrator assigns a role

    {
      const result = await nodeAuthApi.signup({code:params.code,
        email: cleanEmail,
        password: params.password,
        full_name: cleanName,
        phone: params.phone || undefined,
      });
      return {
        user: result.user,
        requiresEmailConfirmation: false,
      };
    }
  },
  async logout(): Promise<void> {
    {
      try {
        await nodeAuthApi.logout();
      } catch {
        setApiToken(null);
      }
      crmStore.isAuthenticated = false;
      if (isBrowser()) {
        window.dispatchEvent(new Event('crm-auth-changed'));
        window.dispatchEvent(new Event('crm-user-changed'));
      }
      return;
    }
  },
  getCurrentUser(): Profile {
    const user = crmStore.profiles.find((p) => p.id === crmStore.currentUserId);
    return user || crmStore.profiles[0];
  },

  async updateUserRole(_id: string, _role: UserRole): Promise<Profile> {
    throw Error('Use Team Management to change access.');
  },
  async getAllProfiles(): Promise<Profile[]> {
    const client = createClient();

    const current = this.getCurrentUser();
    if (!current) return [];
    if (current.role !== 'admin') return [current];
    const { data, error } = await client.rpc('team_members');
    return error
      ? [current]
      : (data as Profile[]).filter((p) => p.role === 'admin' || p.role === 'sales_rep');
  },
  async updateProfile(userId: string, updates: Partial<Profile>): Promise<Profile> {
    const database = createClient();

    // Live mode: write straight to CRM and surface any error.
    // (Never silently fall back to local mock here — otherwise the UI says
    // "saved" while the database never changes.)
    const { data, error } = await database
      .from('profiles')
      .update({
        ...updates,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    // Keep the local session copy in sync so Navbar/dropdowns update instantly.

    const liveIndex = crmStore.profiles.findIndex((p) => p.id === userId);
    if (liveIndex !== -1) {
      crmStore.profiles[liveIndex] = {
        ...crmStore.profiles[liveIndex],
        ...(data as Profile),
      };
    }
    return data as Profile;
  },

  // --------------------------------------------------------------------------
  // LEADS
  // --------------------------------------------------------------------------
  async getLeads(filters?: {
    stage?: LeadStage | 'All';
    assignedTo?: string | 'All';
    search?: string;
    archived?: boolean;
    priority?: string;
    offset?: number;
    limit?: number;
    signal?: AbortSignal;
  }): Promise<Lead[]> {
    const database = createClient();

    try {
      let query = database
        .from('leads')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });
      query = filters?.archived
        ? query.not('archived_at', 'is', null)
        : query.is('archived_at', null);
      if (filters?.priority) query = query.eq('priority', filters.priority);
      if (filters?.limit)
        query = query.range(filters.offset ?? 0, (filters.offset ?? 0) + filters.limit - 1);
      if (filters?.signal) query = query.abortSignal(filters.signal);

      if (filters?.stage && filters.stage !== 'All') {
        query = query.eq('stage', filters.stage);
      }
      if (filters?.assignedTo && filters.assignedTo !== 'All') {
        query = query.eq('assigned_to', filters.assignedTo);
      }
      const term = filters?.search
        ?.trim()
        .replace(/[^\p{L}\p{N}@.+ -]/gu, '')
        .slice(0, 100);
      if (term)
        query = query.or(
          ['first_name', 'last_name', 'phone', 'email']
            .map((k) => k + '.ilike.%' + term + '%')
            .join(','),
        );
      const { data, error } = await query;
      if (error)
        throw Error(
          error.code === '42703'
            ? 'Apply the lead management update (011) in CRM.'
            : 'Could not load leads.',
        );
      return data as Lead[];
    } catch (error) {
      if (filters?.limit) throw error;
      return [];
    }
  },

  async leadNotes(id: string, offset = 0) {
    const client = createClient();

    const { data, error } = await client
      .from('lead_notes')
      .select('*, author_profile:profiles!author_id(full_name)')
      .eq('lead_id', id)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + 20);
    if (error) throw Error('Cannot load notes.');
    return { notes: data.slice(0, 20) as unknown as LeadNote[], moreNotes: data.length > 20 };
  },

  async getLeadById(
    id: string,
  ): Promise<(Lead & { notes: LeadNote[]; moreNotes?: boolean; notesFailed?: boolean }) | null> {
    const client = createClient();

    const [record, notes] = await Promise.all([
      client.from('leads').select('*').eq('id', id).maybeSingle(),
      this.leadNotes(id).catch(() => ({ notes: [], moreNotes: false, notesFailed: true })),
    ]);
    return record.data ? { ...(record.data as Lead), ...notes } : null;
  },

  async editLead(lead: Lead, changes: Partial<Lead>): Promise<Lead> {
    const client = createClient();
    const patch = { ...changes };
    if (patch.assigned_to === lead.assigned_to) delete patch.assigned_to;

    const { data, error } = await client
      .from('leads')
      .update(patch)
      .eq('id', lead.id)
      .eq('updated_at', lead.updated_at)
      .select()
      .maybeSingle();
    if (error)
      throw Error(
        error.code === '23505' || error.code === 'P0001'
          ? error.message
          : 'Could not update this lead. Check your access.',
      );
    if (!data) throw Error('This lead changed or access was removed. Refresh before editing.');
    return data as Lead;
  },

  async createLead(input: Omit<Lead, 'id' | 'created_at' | 'updated_at'>): Promise<Lead> {
    const database = createClient();
    const user = this.getCurrentUser();
    if (user.role === 'sales_rep') input = { ...input, assigned_to: user.id };

    const { data, error } = await database
      .from('leads')
      .insert({
        first_name: input.first_name,
        last_name: input.last_name,
        email: input.email || null,
        phone: input.phone,
        budget_min: input.budget_min,
        budget_max: input.budget_max,
        preferred_type: input.preferred_type || null,
        source: input.source,
        stage: input.stage,
        assigned_to: input.assigned_to,
        created_by: user.id,
        ...(input.budget_currency
          ? {
              budget_currency: input.budget_currency,
              desired_city: input.desired_city,
              locality: input.locality,
              purpose: input.purpose,
              min_beds: input.min_beds,
              min_baths: input.min_baths,
              min_area: input.min_area,
            }
          : {}),
        priority: input.priority,
        lost_reason: input.lost_reason,
      })
      .select()
      .single();
    if (error && ['23505', 'P0001'].includes(error.code ?? '')) throw Error(error.message);
    if (error || !data)
      throw new Error(
        error?.code === '42501'
          ? 'Lead access denied. Check team permissions and the selected owner.'
          : 'Could not save this lead. Check your connection and try again.',
      );
    return data as Lead;
  },

  async updateLeadStage(id: string, stage: LeadStage): Promise<void> {
    const database = createClient();

    const { error } = await database
      .from('leads')
      .update({ stage, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id')
      .single();
    if (error) throw new Error('Could not update the lead stage.');
    return;
  },

  async assignLead(id: string, assignedTo: string | null): Promise<void> {
    const database = createClient();

    const { error } = await database
      .from('leads')
      .update({ assigned_to: assignedTo, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id')
      .single();
    if (error) throw new Error('Could not assign the lead.');
    return;
  },

  async addLeadNote(
    leadId: string,
    note: string,
    followUpDate?: string,
    taskType = 'Follow-up',
  ): Promise<LeadNote> {
    const currentUser = this.getCurrentUser();
    const database = createClient();

    const { data, error } = await database
      .from('lead_notes')
      .insert({
        lead_id: leadId,
        author_id: currentUser.id,
        note,
        follow_up_date: followUpDate || null,
        ...(followUpDate ? { task_type: taskType } : {}),
      })
      .select()
      .single();
    if (error || !data) throw new Error('Could not save the note.');
    return data as LeadNote;
  },

  // --------------------------------------------------------------------------
  // INVENTORY & PROPERTIES
  // --------------------------------------------------------------------------
  async getProjects(): Promise<(Project & { building_count: number; unit_count: number })[]> {
    const database = createClient();

    try {
      const { data: projects, error } = await database
        .from('projects')
        .select('*,building_count,unit_count')
        .order('created_at', { ascending: true });

      if (!error && projects) {
        return (projects as (Project & { building_count: number; unit_count: number })[]).map(
          (p) => {
            return {
              id: p.id,
              name: p.name,
              location: p.location,
              city: p.city,
              description: p.description,
              status: p.status,
              media_cover: p.media_cover,
              featured_image:
                p.featured_image ||
                'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=800&q=80',
              created_at: p.created_at,
              updated_at: p.updated_at,
              building_count: p.building_count,
              unit_count: p.unit_count,
            };
          },
        );
      }
      return [];
    } catch (err) {
      console.error('Failed to load projects from CRM:', err);
      return [];
    }
  },

  async createProject(input: {
    media?: string[];
    name: string;
    location: string;
    city: string;
    status: Project['status'];
    buildingName: string;
    totalFloors: number;
  }): Promise<Project> {
    const database = createClient();

    const { data, error } = await database
      .rpc('create_inventory_project', {
        title: input.name,
        address: input.location,
        city_name: input.city,
        phase: input.status,
        tower: input.buildingName,
        floors: input.totalFloors,
        files: input.media ?? [],
      })
      .single();
    if (error || !data) throw Error(error?.message || 'Property could not be created.');
    return data as Project;
  },

  async getBuildings(projectId?: string): Promise<Building[]> {
    const database = createClient();

    try {
      let query = database
        .from('buildings')
        .select('*, project:projects(*)')
        .order('name', { ascending: true });

      if (projectId && projectId !== 'All') {
        query = query.eq('project_id', projectId);
      }

      const { data, error } = await query;
      if (!error && data) return data as Building[];
      return [];
    } catch (err) {
      console.error('Failed to load buildings from CRM:', err);
      return [];
    }
  },

  async getUnits(filters?: {
    projectId?: string;
    buildingId?: string;
    status?: 'Available' | 'Booked' | 'All';
    offset?: number;
    limit?: number;
    type?: string;
    search?: string;
    onCount?: (total: number) => void;
  }): Promise<PropertyUnit[]> {
    const database = createClient();

    try {
      const inventoryQuery = (includeCover: boolean) => {
        let query = database
          .from('units')
          .select(
            `
              id,building_id,unit_number,type,floor,area_sqft,price,status,created_at,updated_at,listing_name,assigned_to,
              ${includeCover ? 'media_cover,' : ''}
              unit_locations(currency,purpose),
              building:buildings (
                *,
                project:projects (*)
              )
            `,
            filters?.onCount ? { count: 'exact' } : undefined,
          )
          .order('unit_number', { ascending: true })
          .order('id');
        if (filters?.limit)
          query = query.range(filters.offset ?? 0, (filters.offset ?? 0) + filters.limit - 1);

        if (filters?.projectId && filters.projectId !== 'All')
          query = query.eq('building.project_id', filters.projectId);
        if (filters?.buildingId && filters.buildingId !== 'All') {
          query = query.eq('building_id', filters.buildingId);
        }
        if (filters?.status && filters.status !== 'All') {
          query = query.eq('status', filters.status);
        }
        if (filters?.type && filters.type !== 'All') {
          query = query.eq('type', filters.type);
        }

        const term = filters?.search
          ?.trim()
          .replace(/[^\p{L}\p{N} -]/gu, '')
          .slice(0, 80);
        if (term)
          query = query.or('listing_name.ilike.*' + term + '*,unit_number.ilike.*' + term + '*');
        return query;
      };
      let result = await inventoryQuery(true);
      // Allow the portal to keep showing existing units before migration 009.
      if (result.error?.code === '42703') result = await inventoryQuery(false);
      const { data, error } = result;
      if (!error && data) {
        let units = data as unknown as PropertyUnit[];
        if (filters?.projectId && filters.projectId !== 'All') {
          units = units.filter(
            (u) =>
              u.building?.project?.id === filters.projectId ||
              u.building?.project_id === filters.projectId,
          );
        }
        filters?.onCount?.(result.count ?? units.length);
        return units;
      }
      throw Error('Could not load units');
    } catch (err) {
      if (filters?.onCount) throw err;
      console.error('Failed to load units from CRM:', err);
      return [];
    }
  },

  async createUnit(
    input: { media?: string[] } & Pick<
      PropertyUnit,
      'building_id' | 'unit_number' | 'type' | 'floor' | 'area_sqft' | 'price'
    >,
  ): Promise<PropertyUnit> {
    const database = createClient();

    try {
      const { data, error } = await database
        .from('units')
        .insert({
          building_id: input.building_id,
          unit_number: input.unit_number,
          type: input.type,
          floor: input.floor,
          area_sqft: input.area_sqft,
          price: input.price,
          ...(input.media?.length ? { media: input.media } : {}),
        })
        .select(
          `
            *,
            building:buildings (
              *,
              project:projects (*)
            )
          `,
        )
        .single();

      if (!error && data) return data as PropertyUnit;
      if (error) throw new Error(error.message);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create unit in CRM.';
      throw new Error(message);
    }
    throw Error('No unit returned');
  },

  // --------------------------------------------------------------------------
  // ATOMIC CONCURRENCY BOOKING FLOW
  // --------------------------------------------------------------------------
  async bookPropertyUnit(params: {
    leadId: string;
    unitId: string;
    bookingAmount: number;
    notes?: string;
  }): Promise<{ success: boolean; bookingId: string; message: string }> {
    const currentUser = this.getCurrentUser();
    const database = createClient();

    // 1. Try real CRM Stored Procedure (RPC) with Pessimistic 'FOR UPDATE' row lock

    try {
      const isValidUuid = (val: string) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
      const bookedByUuid = isValidUuid(currentUser.id) ? currentUser.id : null;

      const { data, error } = await database.rpc('book_property_unit', {
        p_lead_id: params.leadId,
        p_unit_id: params.unitId,
        p_booked_by: bookedByUuid,
        p_amount: params.bookingAmount,
        p_notes: params.notes || null,
      });

      if (error) {
        throw new Error(error.message || 'Booking conflict: Unit is no longer available.');
      }

      return {
        success: true,
        bookingId: data?.booking_id || 'database-booked',
        message: data?.message || 'Unit booked successfully!',
      };
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      if (errorMessage.includes('UNIT_ALREADY_BOOKED')) {
        throw new Error(
          'UNIT_ALREADY_BOOKED: This unit was just reserved or booked by another transaction.',
        );
      }
      // If other error, rethrow
      throw new Error(errorMessage);
    }
  },

  // --------------------------------------------------------------------------
  // BOOKINGS
  // --------------------------------------------------------------------------
  async getBookingPage(page: number) {
    const client = createClient();
    const start = page * bookingPageSize;

    const [bookings, totals] = await Promise.all([
      client
        .from('bookings')
        .select(
          `
        id,booking_date,booking_amount,status,agent_name,currency,reserved_price,estimated,
        lead:leads(id,first_name,last_name,phone),
        unit:units(unit_number,type,building:buildings(name))
      `,
          { count: 'exact' },
        )
        .order('booking_date', { ascending: false })
        .order('id', { ascending: false })
        .range(start, start + bookingPageSize - 1),
      client.rpc('booking_totals'),
    ]);
    if (bookings.error || totals.error) throw Error('Booking report unavailable.');
    return {
      rows: bookings.data as unknown as Booking[],
      count: bookings.count ?? 0,
      totals: totals.data as BookingTotal[],
    };
  },

  async confirmedBy(userId: string) {
    const client = createClient();

    const { count, error } = await client
      .from('bookings')
      .select('id', { head: true, count: 'exact' })
      .eq('booked_by', userId)
      .eq('status', 'Confirmed');
    return error ? null : count;
  },

  // --------------------------------------------------------------------------
  // DASHBOARD METRICS
  // --------------------------------------------------------------------------
  async getDashboardMetrics(): Promise<DashboardMetrics> {
    const database = createClient();

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const [summary, followUps] = await Promise.all([
      database.rpc('dashboard_summary', {
        day_start: today.toISOString(),
        day_end: tomorrow.toISOString(),
      }),
      database
        .from('lead_notes')
        .select('id,note,follow_up_date,lead:leads!inner(id,first_name,last_name,stage)')
        .is('lead.archived_at', null)
        .not('follow_up_date', 'is', null)
        .not('is_completed', 'is', true)
        .order('follow_up_date')
        .order('id')
        .limit(6),
    ]);
    if (summary.error?.code === 'PGRST202' || summary.error?.code === '42883') {
      // Before migration 010, use only scoped leads, units and notes. Never
      // read the old unrestricted bookings table to reconstruct totals.
      const stages: Record<LeadStage, number> = {
        New: 0,
        Contacted: 0,
        'Site Visit': 0,
        Interested: 0,
        Negotiation: 0,
        Booked: 0,
        Lost: 0,
      };
      const [available, booked, due, ...counts] = await Promise.all([
        database
          .from('units')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'Available'),
        database.from('units').select('id', { count: 'exact', head: true }).eq('status', 'Booked'),
        database
          .from('lead_notes')
          .select('id', { count: 'exact', head: true })
          .not('is_completed', 'is', true)
          .gte('follow_up_date', today.toISOString())
          .lt('follow_up_date', tomorrow.toISOString()),
        ...Object.keys(stages).map((stage) =>
          database.from('leads').select('id', { count: 'exact', head: true }).eq('stage', stage),
        ),
      ]);
      if ([available, booked, ...counts].some((r) => r.error || r.count == null)) {
        throw Error('Dashboard unavailable.');
      }
      (Object.keys(stages) as LeadStage[]).forEach((stage, i) => {
        stages[stage] = counts[i].count!;
      });
      const totalLeads = Object.values(stages).reduce((sum, n) => sum + n, 0);
      return {
        reportingSetupRequired: true,
        recentUnavailable: true,
        bookingTotals: [],
        recentBookings: [],
        totalLeads,
        activeLeads: totalLeads - stages.Booked - stages.Lost,
        bookedLeads: stages.Booked,
        leadsByStage: stages,
        availableUnits: available.count!,
        bookedUnits: booked.count!,
        followUpsToday: due.count ?? 0,
        followUpsUnavailable: !!followUps.error || due.count == null,
        upcomingFollowUps: (followUps.data ??
          []) as unknown as DashboardMetrics['upcomingFollowUps'],
      };
    }
    if (summary.error || !summary.data) throw Error('Dashboard unavailable.');
    const recent = await database
      .from('bookings')
      .select(
        'id,currency,estimated,reserved_price,booking_amount,lead:leads(first_name,last_name),unit:units(unit_number,type)',
      )
      .eq('status', 'Confirmed')
      .order('booking_date', { ascending: false })
      .order('id', { ascending: false })
      .limit(3);
    return {
      ...summary.data,
      recentBookings: recent.data ?? [],
      upcomingFollowUps: followUps.data ?? [],
      recentUnavailable: !!recent.error,
      followUpsUnavailable: !!followUps.error,
    } as DashboardMetrics;
  },
};
