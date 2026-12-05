import { isSuperAdminRole, type UserRole } from './types.ts';

export const VALID_DB_ROLES: ReadonlySet<UserRole> = new Set<UserRole>([
  'student',
  'agent',
  'sug_admin',
  'sug_president',
  'super_admin',
  'tech_manager',
  'tech_admin',
]);

/**
 * Authoritative precedence when a Supabase user has multiple rows in `public.user_roles`.
 * Highest number wins, guaranteeing `tech_admin` always takes priority over `student`
 * or lower-privilege records (e.g., an account holding both `student` and `tech_admin`).
 */
export const ROLE_PRIORITY: Record<UserRole, number> = {
  tech_admin: 700,
  tech_manager: 600,
  super_admin: 500,
  sug_president: 400,
  sug_admin: 300,
  agent: 200,
  student: 100,
};

export interface RawUserRoleRow {
  role?: string | null;
  is_active?: boolean | null;
  office_title?: string | null;
}

export interface RawProfileStatusRow {
  is_active?: boolean | null;
  office_title?: string | null;
}

export interface ResolveAuthIdentityInput {
  roleRows?: RawUserRoleRow[] | null;
  roleError?: { message?: string | null; code?: string | null } | null;
  profileRow?: RawProfileStatusRow | null;
  profileError?: { message?: string | null; code?: string | null } | null;
}

export interface ServerAuthIdentity {
  ok: boolean;
  role?: UserRole;
  isActive: boolean;
  officeTitle?: string;
  matchedActiveRoles: UserRole[];
  error?: string;
}

function getRolePriority(role: UserRole): number {
  return ROLE_PRIORITY[role] ?? 0;
}

/**
 * Pure, deterministic resolver for `public.user_roles` + `public.profiles` activation state.
 * - Never defaults to `'student'` when a database query fails (`roleError` or `profileError`).
 * - Prioritizes active roles by `ROLE_PRIORITY` (`tech_admin` > `tech_manager` > `super_admin` >
 *   `sug_president` > `sug_admin` > `agent` > `student`).
 * - Preserves exact assigned role string (`tech_admin` remains `'tech_admin'`).
 * - Enforces both `user_roles.is_active` and `profiles.is_active`.
 */
export function resolveServerAuthIdentity(
  input: ResolveAuthIdentityInput
): ServerAuthIdentity {
  if (input.roleError) {
    const detail = input.roleError.message?.trim() || 'Database role lookup failed';
    return {
      ok: false,
      isActive: false,
      matchedActiveRoles: [],
      error: `Unable to verify your account permissions (${detail}). Please sign in again or contact Platform Support.`,
    };
  }

  if (input.profileError) {
    const detail = input.profileError.message?.trim() || 'Database profile lookup failed';
    return {
      ok: false,
      isActive: false,
      matchedActiveRoles: [],
      error: `Unable to verify your account status (${detail}). Please sign in again or contact Platform Support.`,
    };
  }

  const validRows = (input.roleRows || []).filter(
    (row): row is RawUserRoleRow & { role: UserRole } =>
      typeof row.role === 'string' && VALID_DB_ROLES.has(row.role as UserRole)
  );

  const activeRows = validRows
    .filter((row) => row.is_active !== false)
    .sort((a, b) => getRolePriority(b.role) - getRolePriority(a.role));

  const inactiveRows = validRows
    .filter((row) => row.is_active === false)
    .sort((a, b) => getRolePriority(b.role) - getRolePriority(a.role));

  // If profile itself is marked inactive, block access regardless of role rows.
  if (input.profileRow?.is_active === false) {
    const topRow = activeRows[0] || inactiveRows[0];
    return {
      ok: true,
      role: topRow?.role,
      isActive: false,
      officeTitle: topRow?.office_title || input.profileRow?.office_title || undefined,
      matchedActiveRoles: [],
      error:
        'Your ABSU LodgeSafe account is currently disabled. Contact Platform Administration.',
    };
  }

  // If any technician/super-admin row is explicitly deactivated in `user_roles`,
  // deny access rather than silently allowing fallback to a lower role.
  const hasInactiveTechRow = inactiveRows.some((row) => isSuperAdminRole(row.role));
  if (hasInactiveTechRow) {
    const topInactiveTech = inactiveRows.find((row) => isSuperAdminRole(row.role));
    return {
      ok: true,
      role: topInactiveTech?.role,
      isActive: false,
      officeTitle: topInactiveTech?.office_title || input.profileRow?.office_title || undefined,
      matchedActiveRoles: [],
      error:
        'Your Technician access is currently inactive. Contact Platform Administration.',
    };
  }

  // User has role record(s), all of which are inactive.
  if (validRows.length > 0 && activeRows.length === 0) {
    const topInactive = inactiveRows[0];
    return {
      ok: true,
      role: topInactive.role,
      isActive: false,
      officeTitle: topInactive.office_title || input.profileRow?.office_title || undefined,
      matchedActiveRoles: [],
      error:
        'Your assigned account role is currently inactive. Contact Platform Administration.',
    };
  }

  // Brand-new student user whose `user_roles` row has not yet been inserted by profile sync.
  if (validRows.length === 0) {
    return {
      ok: true,
      role: 'student',
      isActive: true,
      officeTitle: input.profileRow?.office_title || undefined,
      matchedActiveRoles: [],
    };
  }

  const winningRow = activeRows[0];
  return {
    ok: true,
    role: winningRow.role,
    isActive: true,
    officeTitle: winningRow.office_title || input.profileRow?.office_title || undefined,
    matchedActiveRoles: activeRows.map((r) => r.role),
  };
}
