import { randomUUID } from 'node:crypto';
import type { ClientShareRecord, MemoryDatabase } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { PublicShareItem, PublicShareResponse, SharesRepository } from './shares.repository.js';

export class InMemorySharesRepository implements SharesRepository {
  constructor(private readonly db: MemoryDatabase) {}

  private isUnitEligibleForOwner(ownerId: string, role: string, unitId: string): boolean {
    const unit = this.db.units.get(unitId);
    if (!unit || unit.status !== 'Available') return false;
    const building = this.db.buildings.get(unit.building_id);
    if (!building) return false;
    const hasProject = this.db.projectAccess.some(
      (a) => a.user_id === ownerId && a.project_id === building.project_id,
    );
    if (!hasProject) return false;
    if (role === 'sales_rep' && unit.assigned_to !== ownerId) return false;
    return true;
  }

  async listMine(ownerId: string): Promise<ClientShareRecord[]> {
    return Array.from(this.db.shares.values())
      .filter((s) => s.owner_id === ownerId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async createShare(
    owner: AuthSessionUser,
    input: { units: string[]; title: string; contact: string; days: 1 | 3 | 7 },
  ): Promise<ClientShareRecord | 'NO_ELIGIBLE_UNITS'> {
    const eligible = input.units.filter((id) =>
      this.isUnitEligibleForOwner(owner.id, owner.role, id),
    );
    if (eligible.length === 0) return 'NO_ELIGIBLE_UNITS';

    const now = Date.now();
    const record: ClientShareRecord = {
      token: randomUUID(),
      owner_id: owner.id,
      units: eligible,
      title: input.title,
      contact: input.contact,
      expires_at: new Date(now + input.days * 86400000).toISOString(),
      revoked_at: null,
      opens: 0,
      created_at: new Date(now).toISOString(),
    };
    this.db.shares.set(record.token, record);
    return record;
  }

  async revokeShare(ownerId: string, token: string): Promise<boolean | 'NOT_FOUND' | 'FORBIDDEN'> {
    const share = this.db.shares.get(token);
    if (!share) return 'NOT_FOUND';
    if (share.owner_id !== ownerId) return 'FORBIDDEN';
    share.revoked_at = new Date().toISOString();
    return true;
  }

  async openPublicShare(token: string): Promise<PublicShareResponse | null> {
    const share = this.db.shares.get(token);
    if (!share) return null;
    if (share.revoked_at !== null) return null;
    if (new Date(share.expires_at).getTime() <= Date.now()) return null;

    const ownerRecord = this.db.profiles.get(share.owner_id);
    if (!ownerRecord || !['admin', 'sales_rep'].includes(ownerRecord.profile.role)) {
      return null;
    }

    const items: PublicShareItem[] = [];
    for (const unitId of share.units) {
      if (!this.isUnitEligibleForOwner(share.owner_id, ownerRecord.profile.role, unitId)) continue;
      const unit = this.db.units.get(unitId)!;
      const loc = this.db.unitLocations.get(unitId);
      items.push({
        id: unit.id,
        unit_number: unit.unit_number,
        listing_name: unit.listing_name,
        type: unit.type,
        floor: unit.floor,
        area_sqft: unit.area_sqft,
        price: unit.price,
        currency: loc?.currency ?? 'PKR',
        purpose: loc?.purpose ?? 'Sale',
        city: loc?.city ?? 'Karachi',
        neighborhood: loc?.neighborhood ?? null,
        bedrooms: loc?.bedrooms ?? null,
        bathrooms: loc?.bathrooms ?? null,
        images: loc?.images ?? [],
        lat: loc ? Number(loc.lat.toFixed(2)) : null,
        lng: loc ? Number(loc.lng.toFixed(2)) : null,
      });
    }

    if (items.length === 0) return null;
    share.opens += 1;

    return {
      token: share.token,
      title: share.title,
      contact: share.contact,
      agent_name: ownerRecord.profile.full_name,
      expires_at: share.expires_at,
      items,
    };
  }
}
