import type {
  MapProjectAccessRecord,
  MemoryDatabase,
  UnitLocationRecord,
} from '../../shared/memory-db.js';
import type { UserRole } from '../../shared/types.js';
import type { MapRepository, MapSearchFilters, MappedUnitView } from './map.repository.js';

export class InMemoryMapRepository implements MapRepository {
  constructor(private readonly db: MemoryDatabase) {}

  async searchMappedUnits(
    userId: string,
    role: UserRole,
    filters: MapSearchFilters,
  ): Promise<MappedUnitView[]> {
    const allowedProjects = new Set(
      this.db.projectAccess.filter((a) => a.user_id === userId).map((a) => a.project_id),
    );
    const results: MappedUnitView[] = [];

    for (const [unitId, loc] of this.db.unitLocations.entries()) {
      const unit = this.db.units.get(unitId);
      if (!unit) continue;
      const building = this.db.buildings.get(unit.building_id);
      if (!building || !allowedProjects.has(building.project_id)) continue;
      if (role === 'sales_rep' && unit.assigned_to !== userId) continue;

      const project = this.db.projects.get(building.project_id);
      if (!project) continue;

      if (filters.sw_lat !== undefined && loc.lat < filters.sw_lat) continue;
      if (filters.ne_lat !== undefined && loc.lat > filters.ne_lat) continue;
      if (filters.sw_lng !== undefined && loc.lng < filters.sw_lng) continue;
      if (filters.ne_lng !== undefined && loc.lng > filters.ne_lng) continue;
      if (filters.city && loc.city.toLowerCase() !== filters.city.toLowerCase()) continue;
      if (
        filters.locality &&
        !(loc.neighborhood ?? '').toLowerCase().includes(filters.locality.toLowerCase())
      ) {
        continue;
      }
      if (filters.type && unit.type !== filters.type) continue;
      if (filters.purpose && loc.purpose !== filters.purpose) continue;
      if (filters.currency && loc.currency !== filters.currency) continue;
      if (filters.beds !== undefined && (loc.bedrooms ?? 0) < filters.beds) continue;
      if (filters.baths !== undefined && (loc.bathrooms ?? 0) < filters.baths) continue;
      if (filters.area !== undefined && unit.area_sqft < filters.area) continue;
      if (filters.min !== undefined && unit.price < filters.min) continue;
      if (filters.max !== undefined && unit.price > filters.max) continue;

      results.push({
        unit,
        location: loc,
        project_id: project.id,
        project_name: project.name,
        building_name: building.name,
      });
    }
    return results;
  }

  async getLocation(unitId: string): Promise<UnitLocationRecord | null> {
    return this.db.unitLocations.get(unitId) ?? null;
  }

  async upsertLocation(
    unitId: string,
    input: Omit<UnitLocationRecord, 'unit_id' | 'updated_at'>,
  ): Promise<UnitLocationRecord | null> {
    if (!this.db.units.has(unitId)) return null;
    const record: UnitLocationRecord = {
      unit_id: unitId,
      ...input,
      updated_at: new Date().toISOString(),
    };
    this.db.unitLocations.set(unitId, record);
    return record;
  }

  async getPermissions(userId: string): Promise<MapProjectAccessRecord[]> {
    return this.db.projectAccess.filter((a) => a.user_id === userId);
  }

  async canEditUnitLocation(
    userId: string,
    role: UserRole,
    unitId: string,
  ): Promise<'OK' | 'NOT_FOUND' | 'FORBIDDEN'> {
    const unit = this.db.units.get(unitId);
    if (!unit) return 'NOT_FOUND';
    const building = this.db.buildings.get(unit.building_id);
    if (!building) return 'NOT_FOUND';
    const canEditProject = this.db.projectAccess.some(
      (a) => a.user_id === userId && a.project_id === building.project_id && a.can_edit,
    );
    if (canEditProject) return 'OK';
    if (role === 'sales_rep' && unit.assigned_to === userId) return 'OK';
    return 'FORBIDDEN';
  }
}
