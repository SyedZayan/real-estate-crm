import { randomUUID } from 'node:crypto';
import type {
  BuildingRecord,
  MemoryDatabase,
  ProjectRecord,
  ProjectStatus,
  UnitRecord,
  UnitType,
} from '../../shared/memory-db.js';
import type { UserRole } from '../../shared/types.js';
import type { ProjectsRepository } from './projects.repository.js';

export class InMemoryProjectsRepository implements ProjectsRepository {
  constructor(private readonly db: MemoryDatabase) {}

  private getAuthorizedProjectIds(userId: string): Set<string> {
    return new Set(
      this.db.projectAccess.filter((a) => a.user_id === userId).map((a) => a.project_id),
    );
  }

  async hasProjectAccess(userId: string, projectId: string, requireEdit = false): Promise<boolean> {
    return this.db.projectAccess.some(
      (a) => a.user_id === userId && a.project_id === projectId && (!requireEdit || a.can_edit),
    );
  }

  async listProjects(userId: string, _role: UserRole): Promise<ProjectRecord[]> {
    const allowed = this.getAuthorizedProjectIds(userId);
    return Array.from(this.db.projects.values()).filter((p) => allowed.has(p.id));
  }

  async createInventoryProject(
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
  ): Promise<{ project: ProjectRecord; building: BuildingRecord | null }> {
    const now = new Date().toISOString();
    const project: ProjectRecord = {
      id: randomUUID(),
      name: input.name,
      city: input.city,
      location: input.location,
      status: input.status,
      description: input.description,
      featured_image: null,
      media: [],
      created_at: now,
      updated_at: now,
    };
    this.db.projects.set(project.id, project);
    this.db.projectAccess.push({ user_id: actorId, project_id: project.id, can_edit: true });

    let building: BuildingRecord | null = null;
    if (input.building_name) {
      building = {
        id: randomUUID(),
        project_id: project.id,
        name: input.building_name,
        total_floors: input.total_floors ?? 10,
        created_at: now,
      };
      this.db.buildings.set(building.id, building);
    }
    return { project, building };
  }

  async listBuildings(userId: string, _role: UserRole, projectId?: string): Promise<BuildingRecord[]> {
    const allowed = this.getAuthorizedProjectIds(userId);
    return Array.from(this.db.buildings.values()).filter(
      (b) => allowed.has(b.project_id) && (!projectId || b.project_id === projectId),
    );
  }

  async createBuilding(input: {
    project_id: string;
    name: string;
    total_floors: number;
  }): Promise<BuildingRecord | null> {
    if (!this.db.projects.has(input.project_id)) return null;
    const building: BuildingRecord = {
      id: randomUUID(),
      project_id: input.project_id,
      name: input.name,
      total_floors: input.total_floors,
      created_at: new Date().toISOString(),
    };
    this.db.buildings.set(building.id, building);
    return building;
  }

  async listUnits(userId: string, role: UserRole, buildingId?: string): Promise<UnitRecord[]> {
    const allowedProjects = this.getAuthorizedProjectIds(userId);
    const allowedBuildings = new Set(
      Array.from(this.db.buildings.values())
        .filter((b) => allowedProjects.has(b.project_id))
        .map((b) => b.id),
    );

    return Array.from(this.db.units.values()).filter((unit) => {
      if (!allowedBuildings.has(unit.building_id)) return false;
      if (buildingId && unit.building_id !== buildingId) return false;
      if (role === 'sales_rep' && unit.assigned_to !== userId) return false;
      return true;
    });
  }

  async findUnitById(unitId: string): Promise<(UnitRecord & { project_id: string }) | null> {
    const unit = this.db.units.get(unitId);
    if (!unit) return null;
    const building = this.db.buildings.get(unit.building_id);
    if (!building) return null;
    return { ...unit, project_id: building.project_id };
  }

  async createUnit(input: {
    building_id: string;
    unit_number: string;
    listing_name: string | null;
    type: UnitType;
    floor: number;
    area_sqft: number;
    price: number;
    assigned_to: string | null;
  }): Promise<UnitRecord | 'DUPLICATE_UNIT' | null> {
    if (!this.db.buildings.has(input.building_id)) return null;
    const duplicate = Array.from(this.db.units.values()).some(
      (u) =>
        u.building_id === input.building_id &&
        u.unit_number.toLowerCase() === input.unit_number.toLowerCase(),
    );
    if (duplicate) return 'DUPLICATE_UNIT';

    const now = new Date().toISOString();
    const unit: UnitRecord = {
      id: randomUUID(),
      building_id: input.building_id,
      unit_number: input.unit_number,
      listing_name: input.listing_name,
      type: input.type,
      floor: input.floor,
      area_sqft: input.area_sqft,
      price: input.price,
      status: 'Available',
      assigned_to: input.assigned_to,
      media: [],
      created_at: now,
      updated_at: now,
    };
    this.db.units.set(unit.id, unit);
    return unit;
  }

  async editListing(
    unitId: string,
    expectedUpdatedAt: string,
    patch: Partial<
      Pick<UnitRecord, 'listing_name' | 'type' | 'floor' | 'area_sqft' | 'price' | 'assigned_to'>
    >,
  ): Promise<UnitRecord | 'CONFLICT' | null> {
    const unit = this.db.units.get(unitId);
    if (!unit) return null;
    if (unit.updated_at !== expectedUpdatedAt) return 'CONFLICT';

    const updated: UnitRecord = {
      ...unit,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    this.db.units.set(unitId, updated);
    return updated;
  }

  async editMedia(
    unitId: string,
    expectedUpdatedAt: string,
    media: string[],
  ): Promise<UnitRecord | 'CONFLICT' | null> {
    const unit = this.db.units.get(unitId);
    if (!unit) return null;
    if (unit.updated_at !== expectedUpdatedAt) return 'CONFLICT';

    const updated: UnitRecord = {
      ...unit,
      media,
      updated_at: new Date().toISOString(),
    };
    this.db.units.set(unitId, updated);
    return updated;
  }
}
