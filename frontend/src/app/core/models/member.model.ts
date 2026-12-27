export type MemberRole = 'Admin' | 'Trainer' | 'Member' | 'Guest';

export const MEMBER_ROLES: readonly MemberRole[] = ['Admin', 'Trainer', 'Member', 'Guest'];

export interface MemberListItemDto {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: MemberRole;
  isActive: boolean;
  createdAt: string;
  /** Last login or session refresh (ISO); null if never signed in. Admin list only. */
  lastActiveAt: string | null;
}

export interface MemberDetailDto {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: MemberRole;
  isActive: boolean;
  createdAt: string;
}

/** Queued: not out yet, the API keeps trying. Rejected: it gave up. */
export type EmailOutcome = 'Sent' | 'Queued' | 'Rejected';

export interface CreatedMemberDto extends MemberDetailDto {
  welcomeMail: EmailOutcome;
}

export interface CreateMemberRequest {
  firstName: string;
  lastName: string;
  email: string;
  role: MemberRole;
}

export interface UpdateMemberRequest {
  firstName: string;
  lastName: string;
  email: string;
  role: MemberRole;
}

export interface ListMembersOptions {
  search?: string;
  status?: 'active' | 'inactive';
  role?: MemberRole;
}
