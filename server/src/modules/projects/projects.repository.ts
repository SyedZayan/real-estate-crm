import type {
  BuildingRecord,
  ProjectRecord,
  ProjectStatus,
  UnitRecord,
  UnitType,
} from '../../shared/memory-db.js';
import type { UserRole } from '../../shared/types.js';

export interface ProjectsRepository {
  hasProjectAccess(userId: string, projectId: string, requireEdit?: boolean): Promise<boolean>;
  listProjects(userId: string, role: UserRole): Promise<ProjectRecord[]>;
  createInventoryProject(
    actorId: string,
    input: {
      name: string;
      city: string;
      location: string;
      status: ProjectStatus;
      description: string | null;
      building_name?: string;
      total_floors?: number;
    },
  ): Promise<{ project: ProjectRecord; building: BuildingRecord | null }>;
  listBuildings(userId: string, role: UserRole, projectId?: string): Promise<BuildingRecord[]>;
  createBuilding(input: {
    project_id: string;
    name: string;
    total_floors: number;
  }): Promise<BuildingRecord | null>;
  listUnits(userId: string, role: UserRole, buildingId?: string): Promise<UnitRecord[]>;
  findUnitById(unitId: string): Promise<(UnitRecord & { project_id: string }) | null>;
  createUnit(input: {
    building_id: string;
    unit_number: string;
    listing_name: string | null;
    type: UnitType;
    floor: number;
    area_sqft: number;
    price: number;
    assigned_to: string | null;
  }): Promise<UnitRecord | 'DUPLICATE_UNIT' | null>;
  editListing(
    unitId: string,
    expectedUpdatedAt: string,
    patch: Partial<Pick<UnitRecord, 'listing_name' | 'type' | 'floor' | 'area_sqft' | 'price' | 'assigned_to'>>,
  ): Promise<UnitRecord | 'CONFLICT' | null>;
  editMedia(
    unitId: string,
    expectedUpdatedAt: string,
    media: string[],
  ): Promise<UnitRecord | 'CONFLICT' | null>;
}
