import { ForbiddenError, NotFoundError } from '../../shared/errors.js';
import type { UnitLocationRecord } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { MapRepository, MapSearchFilters } from './map.repository.js';

export class MapService {
  constructor(private readonly repo: MapRepository) {}

  async searchMappedUnits(user: AuthSessionUser, filters: MapSearchFilters) {
    return this.repo.searchMappedUnits(user.id, user.role, filters);
  }

  async getLocation(unitId: string) {
    const loc = await this.repo.getLocation(unitId);
    if (!loc) throw new NotFoundError('Unit location not found.');
    return loc;
  }

  async upsertLocation(
    user: AuthSessionUser,
    unitId: string,
    input: {
      country: string;
      city: string;
      neighborhood?: string | null;
      address?: string | null;
      lat: number;
      lng: number;
      currency: string;
      purpose: 'Sale' | 'Rent';
      bedrooms?: number | null;
      bathrooms?: number | null;
      images: string[];
    },
  ): Promise<UnitLocationRecord> {
    const access = await this.repo.canEditUnitLocation(user.id, user.role, unitId);
    if (access === 'NOT_FOUND') throw new NotFoundError('Unit not found.');
    if (access === 'FORBIDDEN') throw new ForbiddenError('Permission denied for unit location.');

    const saved = await this.repo.upsertLocation(unitId, {
      country: input.country,
      city: input.city,
      neighborhood: input.neighborhood ?? null,
      address: input.address ?? null,
      lat: input.lat,
      lng: input.lng,
      currency: input.currency,
      purpose: input.purpose,
      bedrooms: input.bedrooms ?? null,
      bathrooms: input.bathrooms ?? null,
      images: input.images,
    });
    if (!saved) throw new NotFoundError('Unit not found.');
    return saved;
  }

  async getPermissions(user: AuthSessionUser) {
    return this.repo.getPermissions(user.id);
  }
}
