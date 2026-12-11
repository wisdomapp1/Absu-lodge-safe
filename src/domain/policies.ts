import {
  type BookingRecord,
  type UserRole,
  isSugAdminRole,
  isSuperAdminRole,
} from './types.ts';

export type PolicyCategoryId =
  | 'legal_general'
  | 'booking_payments'
  | 'property_agents'
  | 'safety_support';

export const POLICY_CATEGORIES: {
  id: PolicyCategoryId;
  label: string;
  description: string;
}[] = [
  {
    id: 'legal_general',
    label: 'Legal & General',
    description: 'Platform terms, NDPA privacy rights, liability disclaimers, and governance rules.',
  },
  {
    id: 'booking_payments',
    label: 'Booking & Payments',
    description: '30-minute room locks, Paystack verification, 48-hour hold, and refund workflows.',
  },
  {
    id: 'property_agents',
    label: 'Property & Agents',
    description: 'Lodge approval standards, inspection notices, landlord verification, and agent conduct.',
  },
  {
    id: 'safety_support',
    label: 'Safety & Support',
    description: 'Prohibited conduct, account enforcement, support escalation, and electronic notices.',
  },
];

export type PolicyAudienceRole =
  | 'public'
  | 'student'
  | 'agent'
  | 'sug_admin'
  | 'sug_president'
  | 'tech_admin'
  | 'tech_manager'
  | 'super_admin';

export type PolicyVersionStatus = 'draft' | 'published' | 'retired';

export type PolicyGovernanceOwner = 'tech_admin' | 'sug_admin' | 'joint';

export type AcceptanceContext =
  | 'student_signup'
  | 'agent_onboarding'
  | 'admin_onboarding'
  | 'booking_checkout'
  | 'lodge_submission'
  | 'policy_reacceptance';

export interface PolicySection {
  id: string;
  number: string;
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  pendingConfirmation?: boolean;
}

export interface PolicyDocumentRecord {
  policyId: string;
  slug: string;
  documentNumber: number;
  title: string;
  category: PolicyCategoryId;
  summary: string;
  audienceRoles: PolicyAudienceRole[];
  governanceOwner: PolicyGovernanceOwner;
  isInternalGovernance: boolean;
  containsInternalSplit: boolean;
  isMandatorySignup: boolean;
  isMandatoryOnboarding: boolean;
  isMandatoryBooking: boolean;
  isMandatoryListing: boolean;
  hasPendingDecisions: boolean;
  pendingDecisionNotes?: string;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PolicyVersionRecord {
  versionId: string;
  policyId: string;
  versionNumber: string;
  status: PolicyVersionStatus;
  effectiveDate: string;
  lastUpdated: string;
  changeSummary: string;
  requiresReacceptance: boolean;
  sections: PolicySection[];
  createdByUid?: string | null;
  createdByName?: string;
  publishedByUid?: string | null;
  publishedByName?: string;
  publishedAt?: string | null;
  retiredAt?: string | null;
  createdAt: string;
}

export interface PolicyWithVersions {
  document: PolicyDocumentRecord;
  versions: PolicyVersionRecord[];
  publishedVersion: PolicyVersionRecord | null;
  draftVersion: PolicyVersionRecord | null;
}

export interface PolicyAcceptanceRecord {
  acceptanceId: string;
  userId?: string | null;
  userEmailSnapshot: string;
  userNameSnapshot?: string;
  userRole: UserRole;
  policyId: string;
  policySlug: string;
  policyTitle: string;
  policyVersionId: string;
  versionNumber: string;
  acceptanceContext: AcceptanceContext;
  relatedEntityId?: string | null;
  acceptedAt: string;
}

export interface PolicyAuditEntry {
  auditId: string;
  policyId: string;
  policySlug: string;
  versionId?: string | null;
  versionNumber?: string | null;
  actorId?: string | null;
  actorName: string;
  actorRole: UserRole | 'system';
  action:
    | 'policy_created'
    | 'draft_saved'
    | 'version_created'
    | 'version_published'
    | 'version_retired'
    | 'policy_accepted';
  details: string;
  createdAt: string;
}

export interface PolicyAcceptanceStat {
  policyId: string;
  policySlug: string;
  policyTitle: string;
  publishedVersionId: string | null;
  publishedVersionNumber: string | null;
  totalAcceptances: number;
  currentVersionAcceptances: number;
  pendingReacceptanceUsersEstimate: number;
}

export type PolicyViewerRole = UserRole | 'public' | 'guest';

export function canViewCommissionSplit(role?: string | null): boolean {
  if (!role || role === 'public' || role === 'guest' || role === 'student') {
    return false;
  }
  return (
    role === 'agent' ||
    isSugAdminRole(role) ||
    isSuperAdminRole(role)
  );
}

export function canViewAdminGovernancePolicies(role?: string | null): boolean {
  if (!role) return false;
  return isSugAdminRole(role) || isSuperAdminRole(role);
}

export function canAccessPolicyDocument(
  doc: PolicyDocumentRecord,
  viewerRole: PolicyViewerRole
): boolean {
  if (!doc.isActive) return false;

  const isTech = isSuperAdminRole(viewerRole);
  const isSug = isSugAdminRole(viewerRole);

  if (isTech) {
    return true;
  }

  if (isSug) {
    return true;
  }

  if (viewerRole === 'agent') {
    if (doc.isInternalGovernance) return false;
    return doc.audienceRoles.includes('agent') || doc.audienceRoles.includes('public');
  }

  // Public visitors, guests, and students: strictly exclude internal split & admin governance docs
  if (doc.containsInternalSplit || doc.isInternalGovernance) {
    return false;
  }

  return doc.audienceRoles.includes('public') || doc.audienceRoles.includes('student');
}

export function filterPoliciesForRole(
  policies: PolicyWithVersions[],
  viewerRole: PolicyViewerRole,
  options: { includeUnpublishedForAdmins?: boolean } = {}
): PolicyWithVersions[] {
  const isAdmin = isSugAdminRole(viewerRole) || isSuperAdminRole(viewerRole);
  return policies
    .filter((entry) => {
      if (!canAccessPolicyDocument(entry.document, viewerRole)) return false;
      if (isAdmin && options.includeUnpublishedForAdmins) return true;
      return Boolean(entry.publishedVersion);
    })
    .sort((a, b) => a.document.displayOrder - b.document.displayOrder);
}

export function canManagePolicyDocument(
  role: UserRole | undefined | null,
  doc: Pick<PolicyDocumentRecord, 'governanceOwner'>
): { canEdit: boolean; canPublish: boolean; reason?: string } {
  if (!role) {
    return { canEdit: false, canPublish: false, reason: 'Authentication required.' };
  }
  if (isSuperAdminRole(role)) {
    return { canEdit: true, canPublish: true };
  }
  if (role === 'sug_president') {
    if (doc.governanceOwner === 'sug_admin' || doc.governanceOwner === 'joint') {
      return { canEdit: true, canPublish: true };
    }
    return {
      canEdit: false,
      canPublish: false,
      reason: 'Technical & platform-wide legal policies require Technical Administrator authorization.',
    };
  }
  if (role === 'sug_admin') {
    if (doc.governanceOwner === 'sug_admin' || doc.governanceOwner === 'joint') {
      return { canEdit: true, canPublish: false, reason: 'SUG Admins may edit SUG-governed drafts; SUG President or Technical Admin publishes live versions.' };
    }
    return {
      canEdit: false,
      canPublish: false,
      reason: 'Only SUG-governed or joint policies can be drafted by SUG Administrators.',
    };
  }
  return {
    canEdit: false,
    canPublish: false,
    reason: 'Your role has read-only access to policies.',
  };
}

export function getMandatoryPoliciesForContext(
  policies: PolicyWithVersions[],
  context: AcceptanceContext,
  role: PolicyViewerRole
): PolicyWithVersions[] {
  return filterPoliciesForRole(policies, role).filter(({ document }) => {
    switch (context) {
      case 'student_signup':
        return document.isMandatorySignup;
      case 'agent_onboarding':
      case 'admin_onboarding':
        return document.isMandatoryOnboarding;
      case 'booking_checkout':
        return document.isMandatoryBooking;
      case 'lodge_submission':
        return document.isMandatoryListing;
      case 'policy_reacceptance':
        return (
          document.isMandatorySignup ||
          document.isMandatoryOnboarding ||
          document.isMandatoryBooking ||
          document.isMandatoryListing
        );
      default:
        return false;
    }
  });
}

export function hasUserAcceptedVersion(
  acceptances: PolicyAcceptanceRecord[],
  userId: string | undefined,
  versionId: string
): boolean {
  if (!userId || !versionId) return false;
  return acceptances.some(
    (a) => a.policyVersionId === versionId && (!a.userId || a.userId === userId)
  );
}

export function getPendingReacceptancePolicies(
  policies: PolicyWithVersions[],
  acceptances: PolicyAcceptanceRecord[],
  userId: string | undefined,
  role: UserRole | undefined
): PolicyWithVersions[] {
  if (!userId || !role) return [];

  const accessible = filterPoliciesForRole(policies, role);
  const relevantContextDocs = accessible.filter(({ document, publishedVersion }) => {
    if (!publishedVersion || !publishedVersion.requiresReacceptance) return false;

    if (role === 'student') {
      return document.isMandatorySignup || document.isMandatoryBooking;
    }
    if (role === 'agent') {
      return document.isMandatoryOnboarding || document.isMandatoryListing;
    }
    if (isSugAdminRole(role) || isSuperAdminRole(role)) {
      return document.isMandatoryOnboarding;
    }
    return false;
  });

  return relevantContextDocs.filter(({ document, publishedVersion }) => {
    if (!publishedVersion) return false;
    const acceptedCurrent = hasUserAcceptedVersion(acceptances, userId, publishedVersion.versionId);
    if (acceptedCurrent) return false;

    // Only prompt re-acceptance modal if user has accepted an earlier version of this policy OR is active on the platform
    // Wait: if user registered before policy tracking existed (legacy account) or accepted v1.0.0 before v1.1.0, prompt whenever requiresReacceptance is true!
    const hasEarlierVersion = acceptances.some(
      (a) => a.policyId === document.policyId && (!a.userId || a.userId === userId)
    );
    return hasEarlierVersion || publishedVersion.versionNumber !== '1.0.0';
  });
}

export function validateNextVersionNumber(
  nextVersion: string,
  existingVersions: PolicyVersionRecord[]
): { valid: boolean; error?: string } {
  const trimmed = nextVersion.trim();
  if (!/^\d+\.\d+\.\d+$/.test(trimmed)) {
    return {
      valid: false,
      error: 'Version number must follow semantic MAJOR.MINOR.PATCH format (e.g., 1.1.0).',
    };
  }
  if (existingVersions.some((v) => v.versionNumber === trimmed)) {
    return {
      valid: false,
      error: `Version ${trimmed} already exists for this policy.`,
    };
  }
  return { valid: true };
}

export function suggestNextVersionNumber(existingVersions: PolicyVersionRecord[]): string {
  if (existingVersions.length === 0) return '1.0.0';
  const parsed = existingVersions
    .map((v) => {
      const parts = v.versionNumber.split('.').map((n) => Number.parseInt(n, 10) || 0);
      return { major: parts[0] || 1, minor: parts[1] || 0, patch: parts[2] || 0 };
    })
    .sort((a, b) => b.major - a.major || b.minor - a.minor || b.patch - a.patch);

  const latest = parsed[0];
  return `${latest.major}.${latest.minor + 1}.0`;
}

const BANNED_PUBLIC_PHRASES = [
  /infrastructure\s+fee/i,
  /platform\s+commission/i,
  /40%\s*(agent|to\s+agent|share)/i,
  /35%\s*(sug|absu\s+sug|treasury)/i,
  /25%\s*(tech|technical|platform)/i,
];

export function validatePolicyVersionContent(params: {
  document: Pick<PolicyDocumentRecord, 'audienceRoles' | 'containsInternalSplit' | 'isInternalGovernance'>;
  sections: PolicySection[];
}): { valid: boolean; error?: string } {
  if (!Array.isArray(params.sections) || params.sections.length === 0) {
    return { valid: false, error: 'At least one numbered policy section is required.' };
  }

  const isPublicOrStudent =
    !params.document.containsInternalSplit &&
    !params.document.isInternalGovernance &&
    (params.document.audienceRoles.includes('public') ||
      params.document.audienceRoles.includes('student'));

  for (const sec of params.sections) {
    if (!sec.heading.trim()) {
      return { valid: false, error: `Section ${sec.number || ''} must have a non-empty heading.` };
    }
    if (!Array.isArray(sec.paragraphs) || sec.paragraphs.every((p) => !p.trim())) {
      return {
        valid: false,
        error: `Section "${sec.heading}" must contain at least one non-empty paragraph.`,
      };
    }

    const joined = [sec.heading, ...sec.paragraphs, ...(sec.bullets || [])].join('\n');

    if (/infrastructure\s+fee|platform\s+commission/i.test(joined)) {
      return {
        valid: false,
        error:
          'Policy text uses unapproved terminology ("infrastructure fee" or "platform commission"). Use "Agent Fee" and "Inspection Fee" instead.',
      };
    }

    if (isPublicOrStudent) {
      for (const pattern of BANNED_PUBLIC_PHRASES) {
        if (pattern.test(joined)) {
          return {
            valid: false,
            error:
              'Student/public policy text must never include the internal 40% / 35% / 25% revenue split.',
          };
        }
      }
    }
  }

  return { valid: true };
}

/**
 * Removes internal commission split ratios/amounts from booking objects before returning them
 * to students or public clients. Agents and authorized Admins keep full allocations.
 */
export function sanitizeBookingForViewer(
  booking: BookingRecord,
  viewerRole?: string | null
): BookingRecord {
  if (canViewCommissionSplit(viewerRole)) {
    return booking;
  }

  return {
    ...booking,
    breakdown: {
      yearlyRentKobo: booking.breakdown.yearlyRentKobo,
      agentCommissionKobo: booking.breakdown.agentCommissionKobo,
      inspectionFeeKobo: booking.breakdown.inspectionFeeKobo,
      infrastructureFeeKobo: booking.breakdown.infrastructureFeeKobo,
      totalBookingFeeKobo: booking.breakdown.totalBookingFeeKobo,
      totalPayableKobo: booking.breakdown.totalPayableKobo,
      agentSharePct: 0,
      sugSharePct: 0,
      platformSharePct: 0,
      agentEarningsKobo: 0,
      sugAllocationKobo: 0,
      platformAgentShareKobo: 0,
      platformInspectionFeeKobo: 0,
      platformTotalKobo: 0,
      processingFeeEstimateKobo: booking.breakdown.processingFeeEstimateKobo,
    },
  };
}
