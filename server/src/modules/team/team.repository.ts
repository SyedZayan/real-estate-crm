import type { Profile, UserRole } from '../../shared/types.js';

export interface TeamMemberView extends Profile {
  project_access: Array<{ project_id: string; can_edit: boolean }>;
  assigned_units_count: number;
}

export interface TeamRepository {
  isDirector(userId: string): Promise<boolean>;
  listMembers(): Promise<TeamMemberView[]>;
  listListingReps(): Promise<Array<Pick<Profile, 'id' | 'full_name' | 'email' | 'role'>>>;
  updateRole(userId: string, role: UserRole): Promise<Profile | null>;
  setProjectAccess(input: {
    user_id: string;
    project_id: string;
    grant: boolean;
    can_edit: boolean;
  }): Promise<boolean>;
  assignUnit(unitId: string, assignedTo: string | null): Promise<boolean>;
  findByEmail(email: string): Promise<Profile | null>;
  createPendingInvite(email: string, fullName: string): Promise<Profile>;
}
