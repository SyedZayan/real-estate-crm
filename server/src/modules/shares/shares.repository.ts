import type { ClientShareRecord } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';

export interface PublicShareItem {
  id: string;
  unit_number: string;
  listing_name: string | null;
  type: string;
  floor: number;
  area_sqft: number;
  price: number;
  currency: string;
  purpose: string;
  city: string;
  neighborhood: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  images: string[];
  lat: number | null;
  lng: number | null;
}

export interface PublicShareResponse {
  token: string;
  title: string;
  contact: string;
  agent_name: string;
  expires_at: string;
  items: PublicShareItem[];
}

export interface SharesRepository {
  listMine(ownerId: string): Promise<ClientShareRecord[]>;
  createShare(
    owner: AuthSessionUser,
    input: { units: string[]; title: string; contact: string; days: 1 | 3 | 7 },
  ): Promise<ClientShareRecord | 'NO_ELIGIBLE_UNITS'>;
  revokeShare(ownerId: string, token: string): Promise<boolean | 'NOT_FOUND' | 'FORBIDDEN'>;
  openPublicShare(token: string): Promise<PublicShareResponse | null>;
}
