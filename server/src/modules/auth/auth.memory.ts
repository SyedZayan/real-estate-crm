import { promisify } from 'node:util';
import { scrypt } from 'node:crypto';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type {
  AuthRepository,
  CreateUserInput,
  StoredUserRecord,
  UpdateProfileInput,
} from './auth.repository.js';
import { DIRECTOR_ID, MemoryDatabase, REP_ID } from '../../shared/memory-db.js';
import type { Profile } from '../../shared/types.js';

const derive = promisify(scrypt);
export async function verifyAsync(password: string, stored?: string) {
  const [salt, expected] = (stored ?? '00000000000000000000000000000000:' + '00'.repeat(64)).split(
    ':',
  );
  const derived = (await derive(password, salt, 64)) as Buffer;
  const bytes = Buffer.from(expected, 'hex');
  return !!stored && bytes.length === derived.length && timingSafeEqual(bytes, derived);
}
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

const now = () => new Date().toISOString();

const SEED_USERS: StoredUserRecord[] = [
  {
    profile: {
      id: DIRECTOR_ID,
      email: 'director@nestcrm.local',
      full_name: 'Tariq Mahmood',
      role: 'admin',
      avatar_url: null,
      phone: '+923001234567',
      created_at: now(),
      updated_at: now(),
    },
    passwordHash: hashPassword('Director123!'),
  },
  {
    profile: {
      id: REP_ID,
      email: 'rep@nestcrm.local',
      full_name: 'Ayesha Khan',
      role: 'sales_rep',
      avatar_url: null,
      phone: '+923007654321',
      created_at: now(),
      updated_at: now(),
    },
    passwordHash: hashPassword('SalesRep123!'),
  },
];

export class InMemoryAuthRepository implements AuthRepository {
  private readonly usersById: Map<string, StoredUserRecord>;

  constructor(db?: MemoryDatabase, seed: StoredUserRecord[] = SEED_USERS) {
    this.usersById = db ? db.profiles : new Map<string, StoredUserRecord>();
    if (this.usersById.size === 0) {
      for (const record of seed) {
        this.usersById.set(record.profile.id, {
          ...record,
          profile: { ...record.profile },
        });
      }
    }
  }

  async findByEmail(email: string): Promise<StoredUserRecord | null> {
    const normalized = email.trim().toLowerCase();
    for (const record of this.usersById.values()) {
      if (record.profile.email.toLowerCase() === normalized) {
        return record;
      }
    }
    return null;
  }

  async findById(id: string): Promise<StoredUserRecord | null> {
    return this.usersById.get(id) ?? null;
  }

  async create(input: CreateUserInput): Promise<StoredUserRecord> {
    const timestamp = now();
    const record: StoredUserRecord = {
      profile: {
        id: randomUUID(),
        email: input.email.trim().toLowerCase(),
        full_name: input.full_name.trim(),
        role: input.role ?? 'pending',
        avatar_url: null,
        phone: input.phone ?? null,
        created_at: timestamp,
        updated_at: timestamp,
      },
      passwordHash: input.passwordHash,
    };
    this.usersById.set(record.profile.id, record);
    return record;
  }

  async updateProfile(id: string, patch: UpdateProfileInput): Promise<Profile | null> {
    const record = this.usersById.get(id);
    if (!record) return null;
    record.profile = {
      ...record.profile,
      ...patch,
      updated_at: now(),
    };
    return record.profile;
  }

  async updatePassword(id: string, passwordHash: string): Promise<boolean> {
    const record = this.usersById.get(id);
    if (!record) return false;
    record.passwordHash = passwordHash;
    record.profile.updated_at = now();
    return true;
  }
}
