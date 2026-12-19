import type { Profile, UserRole } from '../../shared/types.js';

export interface StoredUserRecord {
  profile: Profile;
  passwordHash: string;
}

export interface CreateUserInput {
  email: string;
  full_name: string;
  phone?: string | null;
  role?: UserRole;
  passwordHash: string;
}

export interface UpdateProfileInput {
  full_name?: string;
  phone?: string | null;
  avatar_url?: string | null;
}

export interface AuthRepository {
  findByEmail(email: string): Promise<StoredUserRecord | null>;
  findById(id: string): Promise<StoredUserRecord | null>;
  create(input: CreateUserInput): Promise<StoredUserRecord>;
  updateProfile(id: string, patch: UpdateProfileInput): Promise<Profile | null>;
  updatePassword(id: string, passwordHash: string): Promise<boolean>;
}
