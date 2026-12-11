import type { DashboardPage } from './navigation.ts';
import { isSugAdminRole, isSuperAdminRole, type UserRole } from './types.ts';

export const RENT_PROTECTION_RULE_COPY = {
  eyebrow: 'ABSU Student Rent Protection Rule',
  headline:
    'Rent is paid DIRECT to the unlocked Verified Landlord Bank Account — never to an agent.',
  unlockDetail:
    'Verified Landlord Bank Details unlock only after the Agent Fee and Inspection Fee have been successfully paid online.',
  disputeDetail:
    'If an agent requests rent or unauthorised extra fees, or if anything differs upon move-in, request a refund during the 48-hour hold so the applicable Agent Fee splits can be frozen immediately.',
} as const;

export type RentProtectionRuleCtaState =
  | {
      status: 'loading';
      label: 'Checking session...';
      action: 'none';
    }
  | {
      status: 'guest';
      label: 'Register / Sign In';
      action: 'open-auth';
    }
  | {
      status: 'authenticated';
      role: UserRole;
      label: 'Browse Lodges';
      action: 'browse-lodges';
      targetSectionId: 'lodges-catalog';
    }
  | {
      status: 'authenticated';
      role: UserRole;
      label: 'Agent Dashboard' | 'SUG Dashboard' | 'Technician Dashboard';
      action: 'open-dashboard';
      targetPage: Exclude<DashboardPage, 'student-dashboard'>;
    };

export function resolveRentProtectionRuleCta(params: {
  authReady: boolean;
  currentUser: { role: UserRole } | null | undefined;
}): RentProtectionRuleCtaState {
  const { authReady, currentUser } = params;

  if (!authReady) {
    return {
      status: 'loading',
      label: 'Checking session...',
      action: 'none',
    };
  }

  if (!currentUser) {
    return {
      status: 'guest',
      label: 'Register / Sign In',
      action: 'open-auth',
    };
  }

  if (isSuperAdminRole(currentUser.role)) {
    return {
      status: 'authenticated',
      role: currentUser.role,
      label: 'Technician Dashboard',
      action: 'open-dashboard',
      targetPage: 'tech-dashboard',
    };
  }

  if (isSugAdminRole(currentUser.role)) {
    return {
      status: 'authenticated',
      role: currentUser.role,
      label: 'SUG Dashboard',
      action: 'open-dashboard',
      targetPage: 'sug-dashboard',
    };
  }

  if (currentUser.role === 'agent') {
    return {
      status: 'authenticated',
      role: currentUser.role,
      label: 'Agent Dashboard',
      action: 'open-dashboard',
      targetPage: 'agent-dashboard',
    };
  }

  return {
    status: 'authenticated',
    role: currentUser.role,
    label: 'Browse Lodges',
    action: 'browse-lodges',
    targetSectionId: 'lodges-catalog',
  };
}
