import type {
  MapProjectAccessRecord,
  UnitLocationRecord,
  UnitRecord,
  UnitType,
} from '../../shared/memory-db.js';
import type { UserRole } from '../../shared/types.js';

export interface MappedUnitView {
  unit: UnitRecord;
  location: UnitLocationRecord;
  project_id: string;
  project_name: string;
  building_name: string;
}

export interface MapSearchFilters {
  sw_lat?: number;
  sw_lng?: number;
  ne_lat?: number;
  ne_lng?: number;
  city?: string;
  locality?: string;
  type?: UnitType;
  purpose?: 'Sale' | 'Rent';
  currency?: string;
  beds?: number;
  baths?: number;
  area?: number;
  min?: number;
  max?: number;
}

export interface MapRepository {
  searchMappedUnits(userId: string, role: UserRole, filters: MapSearchFilters): Promise<MappedUnitView[]>;
  getLocation(unitId: string): Promise<UnitLocationRecord | null>;
  upsertLocation(
    unitId: string,
    input: Omit<UnitLocationRecord, 'unit_id' | 'updated_at'>,
  ): Promise<UnitLocationRecord | null>;
  getPermissions(userId: string): Promise<MapProjectAccessRecord[]>;
  canEditUnitLocation(userId: string, role: UserRole, unitId: string): Promise<'OK' | 'NOT_FOUND' | 'FORBIDDEN'>;
}
