import { randomUUID } from 'node:crypto';
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js';
import { signMediaToken } from '../../shared/local-storage.js';
import type { ProjectStatus, UnitType } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { ProjectsRepository } from './projects.repository.js';

export class ProjectsService {
  constructor(private readonly repo: ProjectsRepository) {}

  async listProjects(user: AuthSessionUser) {
    return this.repo.listProjects(user.id, user.role);
  }

  async createInventoryProject(
    user: AuthSessionUser,
    input: {
      name: string;
      city: string;
      location: string;
      status: ProjectStatus;
      description?: string | null;
      building_name?: string;
      total_floors?: number;
    },
  ) {
    if (user.role !== 'admin') {
      throw new ForbiddenError('Only directors/admins can create projects.');
    }
    return this.repo.createInventoryProject(user.id, {
      ...input,
      description: input.description ?? null,
    });
  }

  async listBuildings(user: AuthSessionUser, projectId?: string) {
    return this.repo.listBuildings(user.id, user.role, projectId);
  }

  async createBuilding(
    user: AuthSessionUser,
    input: { project_id: string; name: string; total_floors: number },
  ) {
    if (user.role !== 'admin' || !(await this.repo.hasProjectAccess(user.id, input.project_id, true))) {
      throw new ForbiddenError('Project edit access required.');
    }
    const building = await this.repo.createBuilding(input);
    if (!building) throw new NotFoundError('Project not found.');
    return building;
  }

  async listUnits(user: AuthSessionUser, buildingId?: string) {
    return this.repo.listUnits(user.id, user.role, buildingId);
  }

  async createUnit(
    user: AuthSessionUser,
    input: {
      building_id: string;
      unit_number: string;
      listing_name?: string | null;
      type: UnitType;
      floor: number;
      area_sqft: number;
      price: number;
      assigned_to?: string | null;
    },
  ) {
    if (user.role !== 'admin') {
      throw new ForbiddenError('Only admins can create units.');
    }
    const created = await this.repo.createUnit({
      ...input,
      listing_name: input.listing_name ?? null,
      assigned_to: input.assigned_to ?? null,
    });
    if (created === null) throw new NotFoundError('Building not found.');
    if (created === 'DUPLICATE_UNIT') {
      throw new ConflictError('A unit with this number already exists in the building.');
    }
    return created;
  }

  private async assertCanEditUnit(user: AuthSessionUser, unitId: string) {
    const unit = await this.repo.findUnitById(unitId);
    if (!unit) throw new NotFoundError('Unit not found.');
    const hasEdit = await this.repo.hasProjectAccess(user.id, unit.project_id, true);
    const canRepEdit = user.role === 'sales_rep' && unit.assigned_to === user.id;
    if (!hasEdit && !canRepEdit) {
      throw new ForbiddenError('You do not have permission to edit this unit.');
    }
    return unit;
  }

  async editListing(
    user: AuthSessionUser,
    unitId: string,
    input: {
      expected_updated_at: string;
      listing_name?: string | null;
      type?: UnitType;
      floor?: number;
      area_sqft?: number;
      price?: number;
      assigned_to?: string | null;
    },
  ) {
    await this.assertCanEditUnit(user, unitId);
    const { expected_updated_at, ...patch } = input;
    const result = await this.repo.editListing(unitId, expected_updated_at, patch);
    if (result === null) throw new NotFoundError('Unit not found.');
    if (result === 'CONFLICT') {
      throw new ConflictError('This unit was modified by another user. Reload before saving.');
    }
    return result;
  }

  async editMedia(
    user: AuthSessionUser,
    unitId: string,
    input: { expected_updated_at: string; media: string[] },
  ) {
    await this.assertCanEditUnit(user, unitId);
    const result = await this.repo.editMedia(unitId, input.expected_updated_at, input.media);
    if (result === null) throw new NotFoundError('Unit not found.');
    if (result === 'CONFLICT') {
      throw new ConflictError('This unit was modified by another user. Reload before saving.');
    }
    return result;
  }

  async signUploadUrl(input: { filename: string; content_type: string; unit_id?: string }) {
    const safeName = input.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = `units/${input.unit_id ?? 'general'}/${randomUUID()}-${safeName}`;
    const token = signMediaToken(key, 'upload', 600);
    return {
      path: key,
      uploadUrl: `/api/v1/media/upload?token=${encodeURIComponent(token)}`,
      expiresIn: 600,
    };
  }

  async signReadUrls(paths: string[]) {
    return paths.map((p) => {
      const token = signMediaToken(p, 'read', 600);
      return {
        path: p,
        signedUrl: `/api/v1/media/file?token=${encodeURIComponent(token)}`,
      };
    });
  }
}
