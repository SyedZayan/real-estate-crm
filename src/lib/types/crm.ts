export type UserRole = 'admin' | 'sales_rep' | 'pending' | 'inactive';

export interface Profile {
  disabled_actions?: string[];
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  avatar_url?: string | null;
  phone?: string | null;
  created_at: string;
  updated_at: string;
}

export type LeadStage =
  | 'New'
  | 'Contacted'
  | 'Site Visit'
  | 'Interested'
  | 'Negotiation'
  | 'Booked'
  | 'Lost';

export const LEAD_STAGES: LeadStage[] = [
  'New',
  'Contacted',
  'Site Visit',
  'Interested',
  'Negotiation',
  'Booked',
  'Lost',
];

export type LeadSource =
  | 'Website'
  | 'Walk-in'
  | 'Referral'
  | 'Social Media'
  | 'Real Estate Portal'
  | 'Cold Call';

export type LeadPriority = 'Hot' | 'Warm' | 'Cold';
export interface Lead {
  budget_currency?: string;
  desired_city?: string | null;
  locality?: string | null;
  purpose?: string | null;
  min_beds?: number | null;
  min_baths?: number | null;
  min_area?: number | null;
  priority?: LeadPriority;
  lost_reason?: string | null;
  archived_at?: string | null;
  id: string;
  first_name: string;
  last_name: string;
  email?: string | null;
  phone: string;
  budget_min: number;
  budget_max: number;
  preferred_type?: string | null;
  source: LeadSource;
  stage: LeadStage;
  assigned_to?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
  assigned_profile?: Profile | null;
  latest_follow_up?: string | null;
}

export interface LeadNote {
  task_type?: string;
  id: string;
  lead_id: string;
  author_id?: string | null;
  note: string;
  follow_up_date?: string | null;
  is_completed?: boolean;
  created_at: string;
  author_profile?: Profile | null;
}

export type ProjectStatus = 'Planning' | 'Under Construction' | 'Ready to Move' | 'Sold Out';

export interface Project {
  media_cover?: string | null;
  id: string;
  name: string;
  location: string;
  city?: string;
  description?: string | null;
  status: ProjectStatus;
  featured_image?: string | null;
  created_at: string;
  updated_at: string;
  buildings?: Building[];
}

export interface Building {
  id: string;
  project_id: string;
  name: string;
  total_floors: number;
  created_at: string;
  project?: Project;
  units?: PropertyUnit[];
}

export type UnitType = '1BHK' | '2BHK' | '3BHK' | '4BHK' | 'Penthouse' | 'Studio' | 'Villa';
export type UnitStatus = 'Available' | 'Booked';

export interface PropertyUnit {
  media?: string[];
  media_cover?: string | null;
  listing_name?: string | null;
  assigned_to?: string | null;
  unit_locations?: { currency: string; purpose?: "Rent" | "Sale" } | null;
  id: string;
  building_id: string;
  unit_number: string;
  type: UnitType;
  floor: number;
  area_sqft: number;
  price: number;
  status: UnitStatus;
  created_at: string;
  updated_at: string;
  building?: Building & { project?: Project };
}

export type BookingStatus = 'Confirmed' | 'Cancelled';

export interface BookingTotal {
  currency: string;
  count: number;
  reserved: number;
  tokens: number;
  estimated: boolean;
}

export interface Booking {
  reserved_price?: number;
  currency?: string;
  estimated?: boolean;
  agent_name?: string | null;
  id: string;
  lead_id: string;
  unit_id: string;
  booked_by?: string | null;
  booking_amount: number;
  booking_date: string;
  status: BookingStatus;
  notes?: string | null;
  created_at: string;
  updated_at: string;
  lead?: Lead;
  unit?: PropertyUnit;
  booked_by_profile?: Profile | null;
}

export interface DashboardMetrics {
  reportingSetupRequired?: boolean;
  recentUnavailable?: boolean;
  followUpsUnavailable?: boolean;
  totalLeads: number;
  activeLeads: number;
  bookedLeads: number;
  bookingTotals: BookingTotal[];
  availableUnits: number;
  bookedUnits: number;
  followUpsToday: number;
  leadsByStage: Record<LeadStage, number>;
  recentBookings: Booking[];
  upcomingFollowUps: (LeadNote & { lead?: Lead })[];
}
