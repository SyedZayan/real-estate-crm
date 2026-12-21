import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../shared/errors.js';
import { signToken } from '../../shared/token.js';
import type { Profile } from '../../shared/types.js';
import type { AuthRepository, UpdateProfileInput } from './auth.repository.js';
import { hashPassword, verifyPassword, verifyAsync } from './auth.memory.js';

export class AuthService {
  constructor(private readonly repo: AuthRepository) {}

  async login(email: string, password: string): Promise<{ token: string; user: Profile }> {
    const record = await this.repo.findByEmail(email);
    if (!(await verifyAsync(password, record?.passwordHash)) || !record) {
      throw new UnauthorizedError('Invalid email or password.');
    }
    if (record.profile.role === 'pending') {
      throw new ForbiddenError('Your account is pending director approval.');
    }
    if (record.profile.role === 'inactive') {
      throw new ForbiddenError('Your account has been deactivated.');
    }

    const token = signToken({
      sub: record.profile.id,
      email: record.profile.email,
      role: record.profile.role,
      full_name: record.profile.full_name,
    });

    return { token, user: record.profile };
  }

  async signup(input: {
    email: string;
    password: string;
    full_name: string;
    phone?: string | null;
  }): Promise<{ user: Profile; message: string }> {
    const existing = await this.repo.findByEmail(input.email);
    if (existing) {
      throw new ConflictError('An account with this email already exists.');
    }

    const created = await this.repo.create({
      email: input.email,
      full_name: input.full_name,
      phone: input.phone ?? null,
      role: 'pending',
      passwordHash: hashPassword(input.password),
    });

    return {
      user: created.profile,
      message: 'Account created and awaiting director approval.',
    };
  }

  async getMe(userId: string): Promise<Profile> {
    const record = await this.repo.findById(userId);
    if (!record) {
      throw new NotFoundError('User profile not found.');
    }
    return record.profile;
  }

  async updateProfile(userId: string, patch: UpdateProfileInput): Promise<Profile> {
    const updated = await this.repo.updateProfile(userId, patch);
    if (!updated) {
      throw new NotFoundError('User profile not found.');
    }
    return updated;
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const record = await this.repo.findById(userId);
    if (!record) {
      throw new NotFoundError('User profile not found.');
    }
    if (!verifyPassword(currentPassword, record.passwordHash)) {
      throw new UnauthorizedError('Current password is incorrect.');
    }
    await this.repo.updatePassword(userId, hashPassword(newPassword));
  }
}
