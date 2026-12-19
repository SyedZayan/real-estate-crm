import { bookingPageSize, demoTotals } from './booking-report';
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
import {
  INITIAL_PROFILES,
  INITIAL_PROJECTS,
  INITIAL_BUILDINGS,
  INITIAL_UNITS,
  INITIAL_LEADS,
  INITIAL_NOTES,
} from './mock-data';
import { createClient } from './supabase/client';
import { isNodeApiMode, setApiToken } from './api/client';
import { nodeAuthApi } from './api/auth';
import { nodeApi } from './api';

const STORAGE_KEY_PREFIX = 'realestate_crm_';

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

function loadState<T>(key: string, fallback: T): T {
  if (!isBrowser()) return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    console.error(`Failed to load ${key} from storage:`, err);
    return fallback;
  }
}

function saveState<T>(key: string, value: T): void {
  if (!isBrowser()) return;
  try {
    localStorage.setItem(STORAGE_KEY_PREFIX + key, JSON.stringify(value));
  } catch (err) {
    console.error(`Failed to save ${key} to storage:`, err);
  }
}

// In-memory / localStorage store for robust fallback and interactive testing
class CRMStore {
  profiles: Profile[] = INITIAL_PROFILES;
  projects: Project[] = INITIAL_PROJECTS;
  buildings: Building[] = INITIAL_BUILDINGS;
  units: PropertyUnit[] = INITIAL_UNITS;
  leads: Lead[] = INITIAL_LEADS;
  notes: LeadNote[] = INITIAL_NOTES;
  bookings: Booking[] = [];
  currentUserId: string = INITIAL_PROFILES[0].id; // Default to Admin for testing

  isAuthenticated: boolean = false;

  constructor() {
    this.init();
  }

  init() {
    if (!isBrowser()) return;
    if (createClient() || isNodeApiMode()) {
      // Live Supabase database mode: wipe local mock storage so only live DB is used
      const keys = ['projects', 'buildings', 'units', 'leads', 'notes', 'bookings'];
      keys.forEach((k) => localStorage.removeItem(STORAGE_KEY_PREFIX + k));
      this.projects = [];
      this.buildings = [];
      this.units = [];
      this.leads = [];
      this.notes = [];
      this.bookings = [];
      // Inventory and analytics fallbacks call init again during a live session.
      if (!this.isAuthenticated) {
        this.profiles = [];
        this.currentUserId = '';
      }
      return;
    }
    this.profiles = loadState('profiles', INITIAL_PROFILES);
    this.projects = loadState('projects', INITIAL_PROJECTS);
    this.buildings = loadState('buildings', INITIAL_BUILDINGS);
    this.units = loadState('units', INITIAL_UNITS);
    this.leads = loadState('leads', INITIAL_LEADS);
    this.notes = loadState('notes', INITIAL_NOTES);
    this.bookings = loadState('bookings', []);
    this.currentUserId = loadState('current_user_id', INITIAL_PROFILES[0].id);
    this.isAuthenticated = loadState('is_authenticated', false);
  }

  persist() {
    saveState('profiles', this.profiles);
    saveState('projects', this.projects);
    saveState('buildings', this.buildings);
    saveState('units', this.units);
    saveState('leads', this.leads);
    saveState('notes', this.notes);
    saveState('bookings', this.bookings);
    saveState('current_user_id', this.currentUserId);
    saveState('is_authenticated', this.isAuthenticated);
  }

  resetAll() {
    this.profiles = INITIAL_PROFILES;
    this.projects = INITIAL_PROJECTS;
    this.buildings = INITIAL_BUILDINGS;
    this.units = INITIAL_UNITS;
    this.leads = INITIAL_LEADS;
    this.notes = INITIAL_NOTES;
    this.bookings = [];
    this.currentUserId = INITIAL_PROFILES[0].id;
    this.isAuthenticated = false;
    this.persist();
  }
}

export const crmStore = new CRMStore();

// ============================================================================
// UNIFIED CRM SERVICE API
// ============================================================================

export const crmService = {
  async restoreProfile(id: string): Promise<Profile> {
    if (isNodeApiMode()) {
      const profile = await nodeAuthApi.me();
      crmStore.profiles = [profile];
      crmStore.currentUserId = profile.id;
      crmStore.isAuthenticated = true;
      window.dispatchEvent(new Event('crm-auth-changed'));
      window.dispatchEvent(new Event('crm-user-changed'));
      return profile;
    }
    const client = createClient();
    if (!client) throw Error('Supabase is unavailable.');
    const { data, error } = await client.from('profiles').select('*').eq('id', id).single();
    if (error || !data) throw Error('Unable to load your CRM profile.');
    const profile = data as Profile;
    crmStore.profiles = [profile];
    crmStore.currentUserId = profile.id;
    crmStore.isAuthenticated = true;
    window.dispatchEvent(new Event('crm-auth-changed'));
    window.dispatchEvent(new Event('crm-user-changed'));
    return profile;
  },
  // Authentication & session management
  isAuthenticated(): boolean {
    return crmStore.isAuthenticated;
  },

  async loginWithRole(userId: string): Promise<Profile> {
    const user = crmStore.profiles.find((p) => p.id === userId) || crmStore.profiles[0];
    crmStore.currentUserId = user.id;
    crmStore.isAuthenticated = true;
    crmStore.persist();
    if (isBrowser()) {
      window.dispatchEvent(new Event('crm-auth-changed'));
      window.dispatchEvent(new Event('crm-user-changed'));
    }
    return user;
  },

  async loginWithCredentials(email: string, password?: string): Promise<Profile> {
    const cleanEmail = email.toLowerCase().trim();
    if (isNodeApiMode()) {
      if (!password) throw new Error('Password is required.');
      const profile = await nodeAuthApi.login(cleanEmail, password);
      crmStore.profiles = [profile];
      crmStore.currentUserId = profile.id;
      crmStore.isAuthenticated = true;
      window.dispatchEvent(new Event('crm-auth-changed'));
      window.dispatchEvent(new Event('crm-user-changed'));
      return profile;
    }
    const supabase = createClient();

    if (supabase && password) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        throw new Error(error.message);
      }
      if (data?.user) {
        return this.restoreProfile(data.user.id);
      }
    }

    // Direct / mock credential authentication
    // First attempt cross-browser server verification
    if (isBrowser()) {
      try {
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'login', email: cleanEmail, password }),
        });
        const data = await res.json();
        if (res.ok && data?.user) {
          const user: Profile = data.user;
          const idx = crmStore.profiles.findIndex((p) => p.email.toLowerCase() === cleanEmail);
          if (idx >= 0) {
            crmStore.profiles[idx] = user;
          } else {
            crmStore.profiles.push(user);
          }
          crmStore.currentUserId = user.id;
          crmStore.isAuthenticated = true;
          crmStore.persist();
          window.dispatchEvent(new Event('crm-auth-changed'));
          window.dispatchEvent(new Event('crm-user-changed'));
          return user;
        } else if (res.status === 401) {
          throw new Error('Incorrect email or password. Please verify your credentials and try again.');
        }
      } catch (e: unknown) {
        if (e instanceof Error && e.message.includes('Incorrect email or password')) {
          throw e;
        }
        // Fall back to local store if offline
      }
    }

    const user = crmStore.profiles.find((p) => p.email.toLowerCase() === cleanEmail);
    if (!user) {
      throw new Error('Incorrect email or password. Please verify your credentials and try again.');
    }

    // Default password check for initial team accounts and registered accounts
    const validDefaultPasswords = ['nestcrm2026', 'estateflow2026', 'admin123', 'password', 'password123'];
    const storedPassword = (user as unknown as { password?: string }).password;
    const isStoredPasswordMatch = storedPassword && storedPassword === password;
    const isDefaultPasswordMatch = password && validDefaultPasswords.includes(password.trim());

    if (!isStoredPasswordMatch && !isDefaultPasswordMatch) {
      throw new Error('Incorrect email or password. Please verify your credentials and try again.');
    }

    crmStore.currentUserId = user.id;
    crmStore.isAuthenticated = true;
    crmStore.persist();
    if (isBrowser()) {
      window.dispatchEvent(new Event('crm-auth-changed'));
      window.dispatchEvent(new Event('crm-user-changed'));
    }
    return user;
  },

  async signUpWithCredentials(params: {
    email: string;
    password: string;
    fullName: string;
    role?: 'admin' | 'sales_rep' | 'pending';
    phone?: string;
  }): Promise<{ user: Profile; requiresEmailConfirmation?: boolean }> {
    const cleanEmail = params.email.toLowerCase().trim();
    const cleanName = params.fullName.trim();
    // Newly registered users default to 'pending' until an administrator assigns a role
    const role: UserRole = params.role || 'pending';
    if (isNodeApiMode()) {
      const result = await nodeAuthApi.signup({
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
    const supabase = createClient();

    if (supabase) {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password: params.password,
        options: {
          data: {
            full_name: cleanName,
            role,
            phone: params.phone || '',
          },
        },
      });

      if (error) {
        throw new Error(error.message);
      }

      const requiresConfirmation = data.user && !data.session;

      // Confirmation emails do not create an authenticated browser session.
      const newUser: Profile = {
        id: data.user?.id || crypto.randomUUID(),
        email: cleanEmail,
        full_name: cleanName,
        role,
        phone: params.phone || '',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      return {
        user: data.session ? await this.restoreProfile(data.session.user.id) : newUser,
        requiresEmailConfirmation: !!requiresConfirmation,
      };
    }

    // Direct registration (creates active profile with 'pending' role until admin approves)
    if (isBrowser()) {
      try {
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'register',
            email: cleanEmail,
            password: params.password,
            fullName: cleanName,
            phone: params.phone || '',
          }),
        });
        const data = await res.json();
        if (res.ok && data?.user) {
          const newUser: Profile = data.user;
          const idx = crmStore.profiles.findIndex((p) => p.email.toLowerCase() === cleanEmail);
          if (idx >= 0) {
            crmStore.profiles[idx] = newUser;
          } else {
            crmStore.profiles.push(newUser);
          }
          crmStore.currentUserId = newUser.id;
          crmStore.isAuthenticated = true;
          crmStore.persist();
          window.dispatchEvent(new Event('crm-auth-changed'));
          window.dispatchEvent(new Event('crm-user-changed'));
          return {
            user: newUser,
            requiresEmailConfirmation: false,
          };
        } else if (data?.error) {
          throw new Error(data.error);
        }
      } catch (e: unknown) {
        if (e instanceof Error && e.message.includes('already exists')) {
          throw e;
        }
        // Fall back to local store
      }
    }

    const existing = crmStore.profiles.find((p) => p.email.toLowerCase() === cleanEmail);
    if (existing) {
      throw new Error('An account with this email already exists. Please sign in instead.');
    }

    const newUser: Profile = {
      id: crypto.randomUUID(),
      email: cleanEmail,
      full_name: cleanName,
      role,
      phone: params.phone || '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    crmStore.profiles.push(newUser);
    crmStore.currentUserId = newUser.id;
    crmStore.isAuthenticated = true;
    crmStore.persist();

    if (isBrowser()) {
      window.dispatchEvent(new Event('crm-auth-changed'));
      window.dispatchEvent(new Event('crm-user-changed'));
    }

    return {
      user: newUser,
      requiresEmailConfirmation: false,
    };
  },

  async logout(): Promise<void> {
    if (isNodeApiMode()) {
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
    const supabase = createClient();
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch (e) {
        console.error('Supabase signout notice:', e);
      }
    }
    crmStore.isAuthenticated = false;
    crmStore.persist();
    if (isBrowser()) {
      window.dispatchEvent(new Event('crm-auth-changed'));
      window.dispatchEvent(new Event('crm-user-changed'));
    }
  },

  // Current user & role simulation
  getCurrentUser(): Profile {
    const user = crmStore.profiles.find((p) => p.id === crmStore.currentUserId);
    return user || crmStore.profiles[0];
  },

  setCurrentUser(userId: string): Profile {
    const user = crmStore.profiles.find((p) => p.id === userId);
    if (user) {
      crmStore.currentUserId = user.id;
      crmStore.persist();
      return user;
    }
    return crmStore.profiles[0];
  },

  async updateUserRole(userId: string, newRole: UserRole): Promise<Profile> {
    if (isBrowser()) {
      try {
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'update_role', userId, role: newRole }),
        });
        const data = await res.json();
        if (res.ok && data?.user) {
          const updatedUser: Profile = data.user;
          const idx = crmStore.profiles.findIndex((p) => p.id === userId);
          if (idx >= 0) {
            crmStore.profiles[idx] = updatedUser;
          }
          crmStore.persist();
          window.dispatchEvent(new Event('crm-user-changed'));
          return updatedUser;
        }
      } catch (e) {
        console.warn('Could not sync role change to server:', e);
      }
    }

    const supabase = createClient();
    if (supabase) {
      const { data, error } = await supabase
        .from('profiles')
        .update({ role: newRole, updated_at: new Date().toISOString() })
        .eq('id', userId)
        .select()
        .single();
      if (!error && data) {
        const idx = crmStore.profiles.findIndex((p) => p.id === userId);
        if (idx >= 0) {
          crmStore.profiles[idx] = data as Profile;
          crmStore.persist();
        }
        if (isBrowser()) {
          window.dispatchEvent(new Event('crm-user-changed'));
        }
        return data as Profile;
      }
    }

    const idx = crmStore.profiles.findIndex((p) => p.id === userId);
    if (idx >= 0) {
      crmStore.profiles[idx].role = newRole;
      crmStore.profiles[idx].updated_at = new Date().toISOString();
      crmStore.persist();
      if (isBrowser()) {
        window.dispatchEvent(new Event('crm-user-changed'));
      }
      return crmStore.profiles[idx];
    }
    throw new Error('User profile not found');
  },

  async getAllProfiles(): Promise<Profile[]> {
    const client = createClient();
    if (client) {
      const current = this.getCurrentUser();
      if (!current) return [];
      if (current.role !== 'admin') return [current];
      const { data, error } = await client.rpc('team_members');
      return error ? [current] : (data as Profile[]).filter(p => p.role === 'admin' || p.role === 'sales_rep');
    }
    if (isBrowser()) {
      try {
        const res = await fetch('/api/users');
        if (res.ok) {
          const data = await res.json();
          if (data?.users && Array.isArray(data.users)) {
            // Merge with local profiles
            for (const serverProfile of data.users) {
              const idx = crmStore.profiles.findIndex((p) => p.id === serverProfile.id);
              if (idx >= 0) {
                crmStore.profiles[idx] = { ...crmStore.profiles[idx], ...serverProfile };
              } else {
                crmStore.profiles.push(serverProfile);
              }
            }
            crmStore.persist();
          }
        }
      } catch (e) {
        console.warn('Could not fetch shared users from server:', e);
      }
    }
    return crmStore.profiles;
  },

  async updateProfile(userId: string, updates: Partial<Profile>): Promise<Profile> {
    const supabase = createClient();
    if (supabase) {
      // Live mode: write straight to Supabase and surface any error.
      // (Never silently fall back to local mock here — otherwise the UI says
      // "saved" while the database never changes.)
      const { data, error } = await supabase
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
      crmStore.init();
      const liveIndex = crmStore.profiles.findIndex((p) => p.id === userId);
      if (liveIndex !== -1) {
        crmStore.profiles[liveIndex] = {
          ...crmStore.profiles[liveIndex],
          ...(data as Profile),
        };
        crmStore.persist();
      }
      return data as Profile;
    }

    // Mock mode (Supabase not configured): persist locally only.
    crmStore.init();
    const index = crmStore.profiles.findIndex((p) => p.id === userId);
    if (index !== -1) {
      crmStore.profiles[index] = {
        ...crmStore.profiles[index],
        ...updates,
        updated_at: new Date().toISOString(),
      };
      crmStore.persist();
      return crmStore.profiles[index];
    }
    return crmStore.profiles[0];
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
    if (isNodeApiMode()) {
      const items = await nodeApi.leads.list({
        stage: filters?.stage && filters.stage !== 'All' ? filters.stage : undefined,
        priority: filters?.priority as Lead['priority'],
        include_archived: filters?.archived,
      });
      if (filters?.search) {
        const q = filters.search.toLowerCase();
        return items.filter(
          (l) =>
            `${l.first_name} ${l.last_name}`.toLowerCase().includes(q) ||
            l.phone.toLowerCase().includes(q) ||
            (l.email ?? '').toLowerCase().includes(q),
        );
      }
      return items;
    }
    const supabase = createClient();
    if (supabase) {
      try {
        let query = supabase
          .from('leads')
          .select('*')
          .order('created_at', { ascending: false }).order('id',{ascending:false});
        query = filters?.archived ? query.not('archived_at','is',null) : query.is('archived_at',null);
        if(filters?.priority) query=query.eq('priority', filters.priority);
        if(filters?.limit) query=query.range(filters.offset??0,(filters.offset??0)+filters.limit-1);
        if(filters?.signal) query=query.abortSignal(filters.signal);

        if (filters?.stage && filters.stage !== 'All') {
          query = query.eq('stage', filters.stage);
        }
        if (filters?.assignedTo && filters.assignedTo !== 'All') {
          query = query.eq('assigned_to', filters.assignedTo);
        }
        const term = filters?.search?.trim().replace(/[^\p{L}\p{N}@.+ -]/gu,'').slice(0,100);
        if(term) query=query.or(['first_name','last_name','phone','email'].map(k=>k+'.ilike.%'+term+'%').join(','));
        const {data,error}=await query;
        if(error) throw Error(error.code==='42703'?'Apply the lead management update (011) in Supabase.':'Could not load leads.');
        return data as Lead[];
      } catch(error) {
        if(filters?.limit) throw error;
        return [];
      }
    }

    // Local filter fallback
    crmStore.init();
    let result = crmStore.leads.filter(l=>Boolean(l.archived_at)===Boolean(filters?.archived)
      && (!filters?.priority || (l.priority??'Warm')===filters.priority));
    if(filters?.limit) result=result.slice(filters.offset??0,(filters.offset??0)+filters.limit);

    if (filters?.stage && filters.stage !== 'All') {
      result = result.filter((l) => l.stage === filters.stage);
    }
    if (filters?.assignedTo && filters.assignedTo !== 'All') {
      result = result.filter((l) => l.assigned_to === filters.assignedTo);
    }
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      result = result.filter(
        (l) =>
          l.first_name.toLowerCase().includes(q) ||
          l.last_name.toLowerCase().includes(q) ||
          (l.email && l.email.toLowerCase().includes(q)) ||
          l.phone.includes(q)
      );
    }

    return result.map((l) => ({
      ...l,
      assigned_profile: crmStore.profiles.find((p) => p.id === l.assigned_to) || null,
    }));
  },

  async leadNotes(id: string, offset = 0) {
    const client = createClient();
    if (!client) return {notes: [] as LeadNote[], moreNotes:false};
    const { data,error } = await client.from('lead_notes')
      .select('*, author_profile:profiles!author_id(full_name)')
      .eq('lead_id',id).order('created_at',{ascending:false}).order('id',{ascending:false})
      .range(offset,offset+20);
    if(error) throw Error('Cannot load notes.');
    return {notes:data.slice(0,20) as unknown as LeadNote[],moreNotes:data.length>20};
  },

  async getLeadById(id: string): Promise<(Lead & {notes: LeadNote[]; moreNotes?: boolean; notesFailed?: boolean}) | null> {
    if (isNodeApiMode()) {
      const [lead, notes] = await Promise.all([
        nodeApi.leads.getById(id).catch(() => null),
        nodeApi.leads.listNotes(id).catch(() => []),
      ]);
      return lead ? { ...lead, notes } : null;
    }
    const client = createClient();
    if(client) {
      const [record, notes] = await Promise.all([
        client.from('leads').select('*').eq('id',id).maybeSingle(),
        this.leadNotes(id).catch(()=>({notes:[],moreNotes:false,notesFailed:true})),
      ]);
      return record.data ? {...record.data as Lead,...notes} : null;
    }

    crmStore.init();
    const lead = crmStore.leads.find((l) => l.id === id);
    if (!lead) return null;

    const notes = crmStore.notes
      .filter((n) => n.lead_id === id)
      .map((n) => ({
        ...n,
        author_profile: crmStore.profiles.find((p) => p.id === n.author_id) || null,
      }))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    return {
      ...lead,
      assigned_profile: crmStore.profiles.find((p) => p.id === lead.assigned_to) || null,
      notes,
    };
  },

  async editLead(lead: Lead, changes: Partial<Lead>): Promise<Lead> {
    const client = createClient();
    const patch={...changes};
    if(patch.assigned_to===lead.assigned_to) delete patch.assigned_to;
    if(client){
      const {data,error}=await client.from('leads').update(patch).eq('id',lead.id)
        .eq('updated_at',lead.updated_at).select().maybeSingle();
      if(error) throw Error(error.code==='23505'||error.code==='P0001'?error.message:'Could not update this lead. Check your access.');
      if(!data)throw Error('This lead changed or access was removed. Refresh before editing.');
      return data as Lead;
    }
    crmStore.init();
    const row=crmStore.leads.find(l=>l.id===lead.id);
    if(!row)throw Error('Lead unavailable.');
    Object.assign(row,patch,{updated_at:new Date().toISOString()});
    crmStore.persist();
    return {...row};
  },

  async createLead(input: Omit<Lead, 'id' | 'created_at' | 'updated_at'>): Promise<Lead> {
    if (isNodeApiMode()) {
      return nodeApi.leads.create(input as Record<string, unknown>);
    }
    const supabase = createClient();
    const user = this.getCurrentUser();
    if (user.role === 'sales_rep') input = { ...input, assigned_to: user.id };
    if (supabase) {
      const {data,error} = await supabase.from('leads').insert({
        first_name: input.first_name, last_name: input.last_name,
        email: input.email || null, phone: input.phone,
        budget_min: input.budget_min, budget_max: input.budget_max,
        preferred_type: input.preferred_type || null, source: input.source, stage: input.stage,
        assigned_to: input.assigned_to, created_by: user.id,
        ...(input.budget_currency ? {
          budget_currency:input.budget_currency,desired_city:input.desired_city,locality:input.locality,
          purpose:input.purpose,min_beds:input.min_beds,min_baths:input.min_baths,min_area:input.min_area,
        }:{}),
        priority: input.priority, lost_reason: input.lost_reason,
      }).select().single();
      if(error && ['23505','P0001'].includes(error.code))throw Error(error.message);
      if (error || !data) throw new Error(error?.code === '42501'
        ? 'Lead access denied. Check team permissions and the selected owner.'
        : 'Could not save this lead. Check your connection and try again.');
      return data as Lead;
    }

    crmStore.init();
    const newLead: Lead = {
      ...input,
      id: 'lead-' + Date.now(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      created_by: crmStore.currentUserId,
    };

    crmStore.leads.unshift(newLead);
    crmStore.persist();
    return newLead;
  },

  async updateLeadStage(id: string, stage: LeadStage): Promise<void> {
    if (isNodeApiMode()) {
      await nodeApi.leads.updateStage(id, stage);
      return;
    }
    const supabase = createClient();
    if (supabase) {
      const {error} = await supabase.from('leads').update({ stage, updated_at: new Date().toISOString() }).eq('id', id).select('id').single();
      if (error) throw new Error('Could not update the lead stage.');
      return;
    }

    crmStore.init();
    const lead = crmStore.leads.find((l) => l.id === id);
    if (lead) {
      lead.stage = stage;
      lead.updated_at = new Date().toISOString();
      crmStore.persist();
    }
  },

  async assignLead(id: string, assignedTo: string | null): Promise<void> {
    const supabase = createClient();
    if (supabase) {
      const {error} = await supabase.from('leads').update({ assigned_to: assignedTo, updated_at: new Date().toISOString() }).eq('id', id).select('id').single();
      if (error) throw new Error('Could not assign the lead.');
      return;
    }

    crmStore.init();
    const lead = crmStore.leads.find((l) => l.id === id);
    if (lead) {
      lead.assigned_to = assignedTo;
      lead.updated_at = new Date().toISOString();
      crmStore.persist();
    }
  },

  async addLeadNote(leadId: string, note: string, followUpDate?: string, taskType='Follow-up'): Promise<LeadNote> {
    const currentUser = this.getCurrentUser();
    const supabase = createClient();
    if (supabase) {
      const {data,error} = await supabase.from('lead_notes').insert({
        lead_id: leadId, author_id: currentUser.id, note, follow_up_date: followUpDate || null, ...(followUpDate ? {task_type:taskType}:{}),
      }).select().single();
      if (error || !data) throw new Error('Could not save the note.');
      return data as LeadNote;
    }

    crmStore.init();
    const newNote: LeadNote = {
      id: 'note-' + Date.now(),
      lead_id: leadId,
      author_id: currentUser.id,
      note,
      follow_up_date: followUpDate || null,
      created_at: new Date().toISOString(),
      author_profile: currentUser,
    };

    crmStore.notes.unshift(newNote);
    crmStore.persist();
    return newNote;
  },

  // --------------------------------------------------------------------------
  // INVENTORY & PROPERTIES
  // --------------------------------------------------------------------------
  async getProjects(): Promise<(Project & { building_count: number; unit_count: number })[]> {
    if (isNodeApiMode()) {
      const [projects, buildings, units] = await Promise.all([
        nodeApi.projects.listProjects(),
        nodeApi.projects.listBuildings(),
        nodeApi.projects.listUnits(),
      ]);
      return projects.map((p) => {
        const pBuildings = buildings.filter((b) => b.project_id === p.id);
        const bIds = new Set(pBuildings.map((b) => b.id));
        const pUnits = units.filter((u) => bIds.has(u.building_id));
        return { ...p, building_count: pBuildings.length, unit_count: pUnits.length };
      });
    }
    const supabase = createClient();
    if (supabase) {
      try {
        const { data: projects, error } = await supabase
          .from('projects')
          .select(`
            *,
            buildings (
              id,
              units (id)
            )
          `)
          .order('created_at', { ascending: true });

        if (!error && projects) {
          type ProjectWithBuildings = Project & { buildings?: { id: string; units?: { id: string }[] }[] };

          return (projects as ProjectWithBuildings[]).map((p) => {
            const buildings = p.buildings || [];
            const totalUnits = buildings.reduce((acc, b) => acc + (b.units?.length || 0), 0);
            return {
              id: p.id,
              name: p.name,
              location: p.location,
              city: p.city,
              description: p.description,
              status: p.status,
              media_cover: p.media_cover,
              featured_image: p.featured_image || 'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=800&q=80',
              created_at: p.created_at,
              updated_at: p.updated_at,
              building_count: buildings.length,
              unit_count: totalUnits,
            };
          });
        }
        return [];
      } catch (err) {
        console.error('Failed to load projects from Supabase:', err);
        return [];
      }
    }

    crmStore.init();
    return crmStore.projects.map((proj) => {
      const buildings = crmStore.buildings.filter((b) => b.project_id === proj.id);
      const buildingIds = buildings.map((b) => b.id);
      const units = crmStore.units.filter((u) => buildingIds.includes(u.building_id));
      return {
        ...proj,
        building_count: buildings.length,
        unit_count: units.length,
      };
    });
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
    const supabase = createClient();
    if (supabase) {
      const { data, error } = await supabase.rpc('create_inventory_project', {
        title: input.name, address: input.location, city_name: input.city,
        phase: input.status, tower: input.buildingName, floors: input.totalFloors,
        files: input.media ?? [],
      }).single();
      if (error || !data) throw Error(error?.message || 'Property could not be created.');
      return data as Project;
    }

    crmStore.init();
    const now = new Date().toISOString();
    const project: Project = {
      id: `proj-${Date.now()}`,
      name: input.name,
      location: input.location,
      city: input.city,
      description: null,
      status: input.status,
      created_at: now,
      updated_at: now,
    };
    const building: Building = {
      id: `bldg-${Date.now()}`,
      project_id: project.id,
      name: input.buildingName,
      total_floors: input.totalFloors,
      created_at: now,
      project,
    };

    crmStore.projects.unshift(project);
    crmStore.buildings.unshift(building);
    crmStore.persist();
    return project;
  },

  async getBuildings(projectId?: string): Promise<Building[]> {
    if (isNodeApiMode()) {
      return nodeApi.projects.listBuildings(
        projectId && projectId !== 'All' ? projectId : undefined,
      );
    }
    const supabase = createClient();
    if (supabase) {
      try {
        let query = supabase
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
        console.error('Failed to load buildings from Supabase:', err);
        return [];
      }
    }

    crmStore.init();
    return crmStore.buildings
      .filter((building) => !projectId || projectId === 'All' || building.project_id === projectId)
      .map((building) => ({
        ...building,
        project: crmStore.projects.find((project) => project.id === building.project_id),
      }));
  },

  async getUnits(filters?: {
    projectId?: string;
    buildingId?: string;
    status?: 'Available' | 'Booked' | 'All';
    type?: string;
  }): Promise<PropertyUnit[]> {
    if (isNodeApiMode()) {
      const units = await nodeApi.projects.listUnits(
        filters?.buildingId && filters.buildingId !== 'All' ? filters.buildingId : undefined,
      );
      return units.filter((u) => {
        if (filters?.status && filters.status !== 'All' && u.status !== filters.status) return false;
        if (filters?.type && filters.type !== 'All' && u.type !== filters.type) return false;
        return true;
      });
    }
    const supabase = createClient();
    if (supabase) {
      try {
        const inventoryQuery = (includeCover: boolean) => {
          let query = supabase
            .from('units')
            .select(`
              id,building_id,unit_number,type,floor,area_sqft,price,status,created_at,updated_at,listing_name,assigned_to,
              ${includeCover ? 'media_cover,' : ''}
              unit_locations(currency),
              building:buildings (
                *,
                project:projects (*)
              )
            `)
            .order('unit_number', { ascending: true });

          if (filters?.buildingId && filters.buildingId !== 'All') {
            query = query.eq('building_id', filters.buildingId);
          }
          if (filters?.status && filters.status !== 'All') {
            query = query.eq('status', filters.status);
          }
          if (filters?.type && filters.type !== 'All') {
            query = query.eq('type', filters.type);
          }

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
                u.building?.project_id === filters.projectId
            );
          }
          return units;
        }
        return [];
      } catch (err) {
        console.error('Failed to load units from Supabase:', err);
        return [];
      }
    }

    crmStore.init();
    let units = [...crmStore.units];

    if (filters?.buildingId && filters.buildingId !== 'All') {
      units = units.filter((u) => u.building_id === filters.buildingId);
    } else if (filters?.projectId && filters.projectId !== 'All') {
      const buildings = crmStore.buildings.filter((b) => b.project_id === filters.projectId);
      const bIds = buildings.map((b) => b.id);
      units = units.filter((u) => bIds.includes(u.building_id));
    }

    if (filters?.status && filters.status !== 'All') {
      units = units.filter((u) => u.status === filters.status);
    }

    if (filters?.type && filters.type !== 'All') {
      units = units.filter((u) => u.type === filters.type);
    }

    return units.map((u) => {
      const building = crmStore.buildings.find((b) => b.id === u.building_id);
      const project = building ? crmStore.projects.find((p) => p.id === building.project_id) : undefined;
      return {
        ...u,
        building: building ? { ...building, project } : undefined,
      };
    });
  },

  async createUnit(input: { media?: string[] } & Pick<PropertyUnit, 'building_id' | 'unit_number' | 'type' | 'floor' | 'area_sqft' | 'price'>): Promise<PropertyUnit> {
    const supabase = createClient();
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('units')
          .insert({
            building_id: input.building_id,
            unit_number: input.unit_number,
            type: input.type,
            floor: input.floor,
            area_sqft: input.area_sqft,
            price: input.price,
            ...(input.media?.length ? {media: input.media} : {}),
          })
          .select(`
            *,
            building:buildings (
              *,
              project:projects (*)
            )
          `)
          .single();

        if (!error && data) return data as PropertyUnit;
        if (error) throw new Error(error.message);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to create unit in Supabase.';
        throw new Error(message);
      }
    }

    crmStore.init();
    const building = crmStore.buildings.find((item) => item.id === input.building_id);
    const project = building ? crmStore.projects.find((item) => item.id === building.project_id) : undefined;
    const now = new Date().toISOString();
    const unit: PropertyUnit = {
      ...input,
      id: `unit-${Date.now()}`,
      status: 'Available',
      created_at: now,
      updated_at: now,
      building: building ? { ...building, project } : undefined,
    };

    crmStore.units.unshift(unit);
    crmStore.persist();
    return unit;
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
    const supabase = createClient();

    // 1. Try real Supabase Stored Procedure (RPC) with Pessimistic 'FOR UPDATE' row lock
    if (supabase) {
      try {
        const isValidUuid = (val: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
        const bookedByUuid = isValidUuid(currentUser.id) ? currentUser.id : null;

        const { data, error } = await supabase.rpc('book_property_unit', {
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
          bookingId: data?.booking_id || 'supabase-booked',
          message: data?.message || 'Unit booked successfully!',
        };
      } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        if (errorMessage.includes('UNIT_ALREADY_BOOKED')) {
          throw new Error('UNIT_ALREADY_BOOKED: This unit was just reserved or booked by another transaction.');
        }
        // If other error, rethrow
        throw new Error(errorMessage);
      }
    }

    // 2. Offline / Local Store Atomic Concurrency Control Implementation
    crmStore.init();

    // Artificial tiny delay to simulate network & allow testing concurrency races
    await new Promise((resolve) => setTimeout(resolve, 50));

    const unit = crmStore.units.find((u) => u.id === params.unitId);
    if (!unit) {
      throw new Error('Unit not found in inventory.');
    }

    // HARD CONCURRENCY CHECK: Must be Available
    if (unit.status !== 'Available') {
      throw new Error(`UNIT_ALREADY_BOOKED: Unit ${unit.unit_number} is already booked or reserved.`);
    }

    // Lead check
    const lead = crmStore.leads.find((l) => l.id === params.leadId);
    if (!lead) {
      throw new Error('Lead not found.');
    }

    // ATOMIC MUTATIONS:
    // a. Lock unit
    unit.status = 'Booked';
    unit.updated_at = new Date().toISOString();

    // b. Update lead stage to Booked
    lead.stage = 'Booked';
    lead.updated_at = new Date().toISOString();

    // c. Record confirmed booking
    const bookingId = 'booking-' + Date.now();
    const newBooking: Booking = {
      id: bookingId,
      lead_id: params.leadId,
      unit_id: params.unitId,
      booked_by: currentUser.id,
      booking_amount: params.bookingAmount,
      reserved_price: unit.price,
      currency: unit.unit_locations?.currency ?? 'USD',
      booking_date: new Date().toISOString(),
      status: 'Confirmed',
      notes: params.notes || null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      lead,
      unit,
      booked_by_profile: currentUser,
    };

    crmStore.bookings.unshift(newBooking);

    // d. Append note audit trail
    crmStore.notes.unshift({
      id: 'note-book-' + Date.now(),
      lead_id: params.leadId,
      author_id: currentUser.id,
      note: `Unit ${unit.unit_number} secured with initial token of $${params.bookingAmount.toLocaleString()}. Booking ID: ${bookingId}`,
      is_completed: true,
      created_at: new Date().toISOString(),
      author_profile: currentUser,
    });

    crmStore.persist();

    return {
      success: true,
      bookingId,
      message: `Unit ${unit.unit_number} successfully secured for ${lead.first_name} ${lead.last_name}!`,
    };
  },

  // --------------------------------------------------------------------------
  // BOOKINGS
  // --------------------------------------------------------------------------
  async getBookingPage(page: number) {
    const client = createClient();
    const start = page * bookingPageSize;
    if (!client) {
      const rows = this.demoBookings();
      return {rows: rows.slice(start,start + bookingPageSize), count:rows.length, totals:demoTotals(rows)};
    }
    const [bookings, totals] = await Promise.all([
      client.from('bookings').select(`
        id,booking_date,booking_amount,status,agent_name,currency,reserved_price,estimated,
        lead:leads(id,first_name,last_name,phone),
        unit:units(unit_number,type,building:buildings(name))
      `, {count:'exact'}).order('booking_date',{ascending:false}).order('id',{ascending:false})
        .range(start,start+bookingPageSize-1),
      client.rpc('booking_totals'),
    ]);
    if (bookings.error || totals.error) throw Error('Booking report unavailable.');
    return {rows:bookings.data as unknown as Booking[], count:bookings.count ?? 0, totals:totals.data as BookingTotal[]};
  },

  async confirmedBy(userId: string) {
    const client = createClient();
    if (!client) return this.demoBookings().filter(b=>b.status==='Confirmed' && b.booked_by===userId).length;
    const {count,error}=await client.from('bookings').select('id',{head:true,count:'exact'})
      .eq('booked_by',userId).eq('status','Confirmed');
    return error ? null : count;
  },

  demoBookings(): Booking[] {
    crmStore.init();
    return crmStore.bookings.map((b) => {
      const lead = crmStore.leads.find((l) => l.id === b.lead_id);
      const unit = crmStore.units.find((u) => u.id === b.unit_id);
      const building = unit ? crmStore.buildings.find((bg) => bg.id === unit.building_id) : undefined;
      const project = building ? crmStore.projects.find((p) => p.id === building.project_id) : undefined;
      const bookedBy = crmStore.profiles.find((p) => p.id === b.booked_by);

      return {
        ...b,
        lead,
        unit: unit ? { ...unit, building: building ? { ...building, project } : undefined } : undefined,
        booked_by_profile: bookedBy,
      };
    });
  },

  // --------------------------------------------------------------------------
  // DASHBOARD METRICS
  // --------------------------------------------------------------------------
  async getDashboardMetrics(): Promise<DashboardMetrics> {
    if (isNodeApiMode()) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(today.getDate() + 1);
      return nodeApi.bookings.dashboardSummary(today.toISOString(), tomorrow.toISOString());
    }
    const supabase = createClient();
    if (supabase) {
      const today = new Date();
      today.setHours(0,0,0,0);
      const tomorrow = new Date(today);
      tomorrow.setDate(today.getDate()+1);
      const [summary, followUps] = await Promise.all([
        supabase.rpc('dashboard_summary',{day_start:today.toISOString(),day_end:tomorrow.toISOString()}),
        supabase.from('lead_notes').select('id,note,follow_up_date,lead:leads!inner(id,first_name,last_name,stage)').is('lead.archived_at',null)
          .not('follow_up_date','is',null).not('is_completed','is',true)
          .order('follow_up_date').order('id').limit(6),
      ]);
      if (summary.error?.code === 'PGRST202' || summary.error?.code === '42883') {
        // Before migration 010, use only scoped leads, units and notes. Never
        // read the old unrestricted bookings table to reconstruct totals.
        const stages: Record<LeadStage, number> = {
          New: 0, Contacted: 0, 'Site Visit': 0, Interested: 0, Negotiation: 0, Booked: 0, Lost: 0,
        };
        const [available, booked, due, ...counts] = await Promise.all([
          supabase.from('units').select('id',{count:'exact',head:true}).eq('status','Available'),
          supabase.from('units').select('id',{count:'exact',head:true}).eq('status','Booked'),
          supabase.from('lead_notes').select('id',{count:'exact',head:true})
            .not('is_completed','is',true).gte('follow_up_date',today.toISOString()).lt('follow_up_date',tomorrow.toISOString()),
          ...Object.keys(stages).map(stage => supabase.from('leads')
            .select('id',{count:'exact',head:true}).eq('stage',stage)),
        ]);
        if ([available,booked,...counts].some(r=>r.error || r.count == null)) {
          throw Error('Dashboard unavailable.');
        }
        (Object.keys(stages) as LeadStage[]).forEach((stage,i)=>{ stages[stage]=counts[i].count!; });
        const totalLeads = Object.values(stages).reduce((sum,n)=>sum+n,0);
        return {
          reportingSetupRequired:true, recentUnavailable:true, bookingTotals:[], recentBookings:[],
          totalLeads, activeLeads:totalLeads-stages.Booked-stages.Lost, bookedLeads:stages.Booked,
          leadsByStage:stages, availableUnits:available.count!, bookedUnits:booked.count!,
          followUpsToday:due.count ?? 0, followUpsUnavailable:!!followUps.error || due.count == null,
          upcomingFollowUps:(followUps.data ?? []) as unknown as DashboardMetrics['upcomingFollowUps'],
        };
      }
      if (summary.error || !summary.data) throw Error('Dashboard unavailable.');
      const recent = await supabase.from('bookings')
        .select('id,currency,estimated,reserved_price,booking_amount,lead:leads(first_name,last_name),unit:units(unit_number,type)')
        .eq('status','Confirmed').order('booking_date',{ascending:false}).order('id',{ascending:false}).limit(3);
      return {
        ...summary.data, recentBookings:recent.data ?? [], upcomingFollowUps:followUps.data ?? [],
        recentUnavailable:!!recent.error, followUpsUnavailable:!!followUps.error,
      } as DashboardMetrics;
    }

    crmStore.init();
    const leads = crmStore.leads;
    const units = crmStore.units;
    const bookings = this.demoBookings().filter(b=>b.status==='Confirmed');

    const stageCounts: Record<LeadStage, number> = {
      New: 0,
      Contacted: 0,
      'Site Visit': 0,
      Interested: 0,
      Negotiation: 0,
      Booked: 0,
      Lost: 0,
    };

    leads.forEach((l) => {
      if (stageCounts[l.stage] !== undefined) {
        stageCounts[l.stage]++;
      }
    });

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const endOfToday = startOfToday + 24 * 3600 * 1000;

    const upcomingFollowUps = crmStore.notes
      .filter((n) => n.follow_up_date && !n.is_completed)
      .map((n) => ({
        ...n,
        lead: crmStore.leads.find((l) => l.id === n.lead_id),
      }))
      .sort((a, b) => new Date(a.follow_up_date!).getTime() - new Date(b.follow_up_date!).getTime());

    const followUpsToday = upcomingFollowUps.filter((n) => {
      const t = new Date(n.follow_up_date!).getTime();
      return t >= startOfToday && t <= endOfToday;
    }).length;

    const bookedUnits = units.filter((u) => u.status === 'Booked').length;
    const availableUnits = units.filter((u) => u.status === 'Available').length;

    return {
      totalLeads: leads.length,
      activeLeads: leads.filter((l) => l.stage !== 'Booked' && l.stage !== 'Lost').length,
      bookedLeads: stageCounts['Booked'],
      bookingTotals: demoTotals(bookings),
      availableUnits,
      bookedUnits,
      followUpsToday,
      leadsByStage: stageCounts,
      recentBookings: bookings.slice(0, 5),
      upcomingFollowUps: upcomingFollowUps.slice(0, 6),
    };
  },

  resetDemo() {
    crmStore.resetAll();
  },
};
