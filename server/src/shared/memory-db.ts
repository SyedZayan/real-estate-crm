import type { Profile } from './types.js';

export type ProjectStatus = 'Planning' | 'Under Construction' | 'Ready to Move' | 'Sold Out';
export type UnitType = '1BHK' | '2BHK' | '3BHK' | '4BHK' | 'Penthouse' | 'Studio' | 'Villa';
export type UnitStatus = 'Available' | 'Booked';
export type LeadStage =
  | 'New'
  | 'Contacted'
  | 'Site Visit'
  | 'Interested'
  | 'Negotiation'
  | 'Booked'
  | 'Lost';
export type LeadPriority = 'Hot' | 'Warm' | 'Cold';
export type LeadSource =
  | 'Website'
  | 'Walk-in'
  | 'Referral'
  | 'Social Media'
  | 'Real Estate Portal'
  | 'Cold Call';
export type BookingStatus = 'Confirmed' | 'Cancelled';

export interface ProjectRecord {
  id: string;
  name: string;
  city: string;
  location: string;
  status: ProjectStatus;
  description: string | null;
  featured_image: string | null;
  media: string[];
  created_at: string;
  updated_at: string;
}

export interface BuildingRecord {
  id: string;
  project_id: string;
  name: string;
  total_floors: number;
  created_at: string;
}

export interface UnitRecord {
  id: string;
  building_id: string;
  unit_number: string;
  listing_name: string | null;
  type: UnitType;
  floor: number;
  area_sqft: number;
  price: number;
  status: UnitStatus;
  assigned_to: string | null;
  media: string[];
  created_at: string;
  updated_at: string;
}

export interface UnitLocationRecord {
  unit_id: string;
  country: string;
  city: string;
  neighborhood: string | null;
  address: string | null;
  lat: number;
  lng: number;
  currency: string;
  purpose: 'Sale' | 'Rent';
  bedrooms: number | null;
  bathrooms: number | null;
  images: string[];
  updated_at: string;
}

export interface MapProjectAccessRecord {
  user_id: string;
  project_id: string;
  can_edit: boolean;
}

export interface LeadRecord {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string;
  budget_currency: string;
  budget_min: number;
  budget_max: number;
  preferred_type: UnitType | null;
  desired_city: string | null;
  locality: string | null;
  purpose: 'Sale' | 'Rent' | null;
  min_beds: number | null;
  min_baths: number | null;
  min_area: number | null;
  priority: LeadPriority;
  source: LeadSource;
  stage: LeadStage;
  lost_reason: string | null;
  assigned_to: string | null;
  created_by: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeadNoteRecord {
  id: string;
  lead_id: string;
  author_id: string | null;
  note: string;
  task_type: string | null;
  follow_up_date: string | null;
  is_completed: boolean;
  completed_at: string | null;
  completed_by: string | null;
  created_at: string;
}

export interface LeadActivityRecord {
  id: number;
  lead_id: string;
  actor_id: string | null;
  actor_name: string;
  happened_at: string;
  event: string;
  changes: Record<string, unknown>;
}

export interface BookingRecord {
  id: string;
  lead_id: string;
  unit_id: string;
  booked_by: string | null;
  booking_date: string;
  booking_amount: number;
  reserved_price: number;
  currency: string;
  status: BookingStatus;
  agent_name: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientShareRecord {
  token: string;
  owner_id: string;
  units: string[];
  title: string;
  contact: string;
  expires_at: string;
  revoked_at: string | null;
  opens: number;
  created_at: string;
}

export type VisitStatus = 'Scheduled' | 'Completed' | 'Cancelled' | 'No show';

export interface SiteVisitRecord {
  id: string;
  lead_id: string;
  unit_id: string;
  agent: string;
  agent_name: string;
  starts: string;
  minutes: 30 | 60 | 90 | 120;
  location: string;
  status: VisitStatus;
  outcome: string | null;
  revision: number;
}

export interface InstallmentRecord {
  booking_id: string;
  seq: number;
  due: string;
  amount: number;
  token_credit: number;
  created_by: string;
  created_at: string;
}

export interface ReceiptRecord {
  id: string;
  booking_id: string;
  seq: number;
  amount: number;
  reference: string;
  recorded_by: string;
  recorded_at: string;
}

export const DIRECTOR_ID = '11111111-1111-4111-8111-111111111111';
export const REP_ID = '22222222-2222-4222-8222-222222222222';
export const PROJECT_ID = '33333333-3333-4333-8333-333333333333';
export const BUILDING_ID = '44444444-4444-4444-8444-444444444444';
export const UNIT_1_ID = '55555555-5555-4555-8555-555555555551';
export const UNIT_2_ID = '55555555-5555-4555-8555-555555555552';
export const LEAD_1_ID = '66666666-6666-4666-8666-666666666661';

export class MemoryDatabase {
  profiles = new Map<string, { profile: Profile; passwordHash: string }>();
  projectAccess: MapProjectAccessRecord[] = [];
  projects = new Map<string, ProjectRecord>();
  buildings = new Map<string, BuildingRecord>();
  units = new Map<string, UnitRecord>();
  unitLocations = new Map<string, UnitLocationRecord>();
  leads = new Map<string, LeadRecord>();
  leadNotes = new Map<string, LeadNoteRecord>();
  leadActivities: LeadActivityRecord[] = [];
  bookings = new Map<string, BookingRecord>();
  shares = new Map<string, ClientShareRecord>();
  siteVisits = new Map<string, SiteVisitRecord>();
  installments: InstallmentRecord[] = [];
  receipts: ReceiptRecord[] = [];
  noticeReads = new Set<string>(); // `${userId}:${notice}`
  nextActivityId = 1;

  constructor() {
    const now = new Date().toISOString();
    const tomorrow = new Date(Date.now() + 86400000).toISOString();

    this.projectAccess.push(
      { user_id: DIRECTOR_ID, project_id: PROJECT_ID, can_edit: true },
      { user_id: REP_ID, project_id: PROJECT_ID, can_edit: false },
    );

    this.projects.set(PROJECT_ID, {
      id: PROJECT_ID,
      name: 'Clifton Seafront Residences',
      city: 'Karachi',
      location: 'Clifton Block 4, Karachi',
      status: 'Ready to Move',
      description: 'Luxury sea-facing apartments with private parking and 24/7 security.',
      featured_image: null,
      media: [],
      created_at: now,
      updated_at: now,
    });

    this.buildings.set(BUILDING_ID, {
      id: BUILDING_ID,
      project_id: PROJECT_ID,
      name: 'Tower A',
      total_floors: 18,
      created_at: now,
    });

    this.units.set(UNIT_1_ID, {
      id: UNIT_1_ID,
      building_id: BUILDING_ID,
      unit_number: 'A-1201',
      listing_name: '3BHK Sea View Suite',
      type: '3BHK',
      floor: 12,
      area_sqft: 2150,
      price: 45000000,
      status: 'Available',
      assigned_to: REP_ID,
      media: [],
      created_at: now,
      updated_at: now,
    });

    this.units.set(UNIT_2_ID, {
      id: UNIT_2_ID,
      building_id: BUILDING_ID,
      unit_number: 'A-1502',
      listing_name: 'Penthouse Sky Deck',
      type: 'Penthouse',
      floor: 15,
      area_sqft: 3400,
      price: 85000000,
      status: 'Available',
      assigned_to: null,
      media: [],
      created_at: now,
      updated_at: now,
    });

    this.unitLocations.set(UNIT_1_ID, {
      unit_id: UNIT_1_ID,
      country: 'Pakistan',
      city: 'Karachi',
      neighborhood: 'Clifton Block 4',
      address: 'Marine Promenade, Clifton Block 4, Karachi',
      lat: 24.8138,
      lng: 67.0299,
      currency: 'PKR',
      purpose: 'Sale',
      bedrooms: 3,
      bathrooms: 3,
      images: ['/karachi-demo.webp'],
      updated_at: now,
    });

    this.leads.set(LEAD_1_ID, {
      id: LEAD_1_ID,
      first_name: 'Zain',
      last_name: 'Qureshi',
      email: 'zain.qureshi@example.com',
      phone: '+923212345678',
      budget_currency: 'PKR',
      budget_min: 35000000,
      budget_max: 55000000,
      preferred_type: '3BHK',
      desired_city: 'Karachi',
      locality: 'Clifton',
      purpose: 'Sale',
      min_beds: 3,
      min_baths: 2,
      min_area: 1800,
      priority: 'Hot',
      source: 'Website',
      stage: 'Interested',
      lost_reason: null,
      assigned_to: REP_ID,
      created_by: DIRECTOR_ID,
      archived_at: null,
      created_at: now,
      updated_at: now,
    });

    this.leadNotes.set('77777777-7777-4777-8777-777777777771', {
      id: '77777777-7777-4777-8777-777777777771',
      lead_id: LEAD_1_ID,
      author_id: REP_ID,
      note: 'Schedule site visit for Tower A sea-view unit.',
      task_type: 'Site Visit',
      follow_up_date: tomorrow,
      is_completed: false,
      completed_at: null,
      completed_by: null,
      created_at: now,
    });
  }
}
