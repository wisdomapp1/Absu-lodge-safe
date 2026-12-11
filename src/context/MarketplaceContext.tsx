import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivePage,
  AgentSection,
  buildDashboardSearch,
  getDashboardPageForRole,
  parseDashboardUrlState,
  StudentSection,
  SugSection,
  TechSection,
} from '../domain/navigation';
import {
  areCoordinatesNearlyIdentical,
  isValidCoordinate,
  isWithinUturuArea,
  LEGACY_UNVERIFIED_GATE_COORDS,
  validateAgentLodgeLocation,
  VERIFIED_ABSU_MAIN_GATE,
} from '../domain/maps';
import {
  calculateDirectBookingBreakdown,
  computeReservationExpiryIso,
  computeSplitAtIso,
  DEFAULT_INFRASTRUCTURE_FEE_KOBO,
  DEFAULT_INSPECTION_FEE_KOBO,
  DEFAULT_PLATFORM_SETTINGS,
  nairaToKobo,
} from '../domain/finance';
import { canTransitionBooking } from '../domain/bookingMachine';
import {
  canRoleInviteAgents,
  canRoleInviteSugAdmins,
  canRoleInviteTechAdmins,
  canRoleManageAdminAccount,
  detectSuspiciousListingDescription,
  findDuplicateActiveAdminInvitation,
  findDuplicateActiveInvitation,
  generateBookingReference,
  isInspectionConfirmationEligible,
  processIdempotentWebhook,
  validateAdminInvitationInput,
  validateEmailAddress,
  validateInspectionContact,
  validateLodgeMediaRequirements,
  validateLodgeTypeText,
  validateNigerianWhatsApp,
  validateNubanAccountNumber,
  validatePasswordStrength,
  validatePasswordsMatch,
  validatePermanentDeletionRequest,
  validateSingleUseLandlordToken,
  validateStudentRegistrationInput,
} from '../domain/validation';
import {
  AccountDeletionAuditRecord,
  AdminInvitationRecord,
  AdminInvitationRole,
  AgentInvitationRecord,
  AgentProfile,
  AgentStatus,
  AuditLogEntry,
  AuthFlowType,
  BackupSnapshot,
  BeneficiaryAccount,
  BookingRecord,
  BootstrappedAdminAccount,
  CommissionAllocation,
  DisputeCase,
  DisputeReason,
  DisputeStatus,
  InspectionContactDetails,
  isAnyAdminRole,
  isSugAdminRole,
  isSuperAdminRole,
  LandlordBankChangeRequest,
  LandlordConfirmationTokenRecord,
  LandlordRecord,
  LocationArea,
  LodgeStatus,
  ManagedAccountSummary,
  MediaCategory,
  NotificationDeliveryLog,
  NotificationItem,
  PaymentEventLog,
  PlatformSettings,
  PropertyCategory,
  PropertyDocumentItem,
  PropertyDocumentType,
  PropertyListing,
  PropertyMediaItem,
  PropertyReview,
  RefundRecord,
  RoomReservation,
  RoomStatus,
  RoomUnit,
  SettlementTransferRecord,
  StorageBucketName,
  SugAnnouncement,
  SupportCategory,
  SupportMessage,
  SupportMessageSenderType,
  SupportPriority,
  SupportQueue,
  SupportStatus,
  SupportTicket,
  TransactionRecord,
  UserProfile,
  UserRole,
} from '../domain/types';
import {
  canViewerManageTicket,
  filterVisibleTicketMessages,
  formatTicketEscalationMessage,
  sanitizeUserContextForAi,
} from '../domain/support';
import {
  generatePropertyDraftUuid,
  isValidUuid,
  parseBucketAndPathFromStorageUrl,
  resolveUploadKindFromMedia,
  STORAGE_BUCKETS,
} from '../domain/storage';
import {
  buildLivePropertyInsertPayload,
  buildLivePropertyUpdatePayload,
  buildPropertyMediaRowPayload,
  extractMissingColumnFromPgError,
  normalizeDbAgentStatus,
  normalizeDbPropertyStatuses,
  resolveDbAvailabilityStatusForWrite,
  resolveDbVerificationStatusForWrite,
  resolveValidAreaLabel,
} from '../domain/propertySchema';
import {
  createPrivateDocumentSignedUrl,
  createSignedMediaUrlsBatch,
  deleteStorageObject,
} from '../lib/supabaseStorage';
import {
  DEMO_USERS,
  SugAdminAccount,
} from '../data/seedData';
import { SEED_POLICIES_WITH_VERSIONS } from '../data/policies';
import {
  AcceptanceContext,
  canManagePolicyDocument,
  canViewCommissionSplit,
  getPendingReacceptancePolicies,
  PolicyAcceptanceRecord,
  PolicyAcceptanceStat,
  PolicyAuditEntry,
  PolicyDocumentRecord,
  PolicyVersionRecord,
  PolicyWithVersions,
  sanitizeBookingForViewer,
  validatePolicyVersionContent,
} from '../domain/policies';
import {
  type AuthCallbackDiagnostics,
  type AuthCallbackProcessResult,
  type AuthCallbackState,
  ensureUserProfileAndRole,
  fetchPendingInvitationStatus,
  fetchServerControlledAuthIdentity,
  fetchUserProfileRow,
  getAuthRedirectUrl,
  getSupabaseClient,
  getSupabaseDiagnostics,
  invokeSupabaseEdgeFunction,
  isSupabaseConfigured,
  parseAuthCallbackFromUrl,
  processSupabaseAuthCallback,
  resetAuthCallbackCache,
  subscribeMarketplaceRealtime,
  testSupabaseConnection,
} from '../lib/supabase';
import {
  createInitialAuthDiagnostics,
  resolveAuthoritativeInviteFlow,
} from '../domain/authCallback';
import { UnconfiguredSmsProvider } from '../lib/sms';

export type { ActivePage, AgentSection, StudentSection, SugSection, TechSection } from '../domain/navigation';

interface ToastMessage {
  id: string;
  tone: 'success' | 'error' | 'info';
  text: string;
}

interface MarketplaceContextValue {
  activePage: ActivePage;
  setActivePage: (page: ActivePage) => void;
  studentSection: StudentSection;
  setStudentSection: (section: StudentSection) => void;
  agentSection: AgentSection;
  setAgentSection: (section: AgentSection) => void;
  agentSectionResetTick: number;
  sugSection: SugSection;
  setSugSection: (section: SugSection) => void;
  techSection: TechSection;
  setTechSection: (section: TechSection) => void;
  navigateToDashboardSection: (
    page: 'student-dashboard' | 'agent-dashboard' | 'sug-dashboard' | 'tech-dashboard',
    section: string
  ) => void;
  homeScrollRequest: { sectionId: string; tick: number } | null;
  clearHomeScrollRequest: () => void;
  navigateToHomeSection: (sectionId?: string) => void;
  selectedPropertyId: string | null;
  openPropertyDetails: (propertyId: string) => void;
  currentUser: UserProfile | null;
  authReady: boolean;
  authError: string | null;
  clearAuthError: () => void;
  isLoadingData: boolean;
  dataError: string | null;
  retryDataSync: () => Promise<void>;
  supabaseConfigured: boolean;
  supabaseConnected: boolean;
  realtimeConnected: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  checkoutProperty: PropertyListing | null;
  setCheckoutProperty: (prop: PropertyListing | null) => void;
  checkoutRoom: RoomUnit | null;
  setCheckoutRoom: (room: RoomUnit | null) => void;
  activeReservation: RoomReservation | null;
  activeAuthFlow: AuthFlowType | null;
  authCallbackState: AuthCallbackState;
  authLinkError: string | null;
  authDiagnostics: AuthCallbackDiagnostics;
  clearAuthFlow: () => void;
  retryAuthCallbackVerification: () => Promise<void>;
  completeOnboardingSuccessRedirect: () => void;
  requestExpiredInviteResend: (
    email: string,
    note?: string
  ) => Promise<{ ok: boolean; error?: string; ticketNumber?: string }>;
  pendingVerificationEmail: string | null;
  setPendingVerificationEmail: (email: string | null) => void;
  profileSyncWarning: string | null;
  retryStudentProfileSync: () => Promise<boolean>;
  signInWithGoogle: () => Promise<void>;
  signInWithSupabaseEmail: (
    email: string,
    password: string,
    expectedPortal?: 'student' | 'agent' | 'any'
  ) => Promise<{ ok: boolean; error?: string; needsInviteSetup?: boolean }>;
  requestPasswordReset: (email: string) => Promise<{ ok: boolean; error?: string }>;
  completeAgentInviteOnboarding: (
    newPassword: string,
    confirmPassword: string,
    acceptedPolicyVersionIds?: string[]
  ) => Promise<{ ok: boolean; error?: string }>;
  completeAdminInviteOnboarding: (
    newPassword: string,
    confirmPassword: string,
    acceptedPolicyVersionIds?: string[]
  ) => Promise<{ ok: boolean; error?: string }>;
  completePasswordRecovery: (
    newPassword: string,
    confirmPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  switchDemoRole: (
    role: 'student' | 'agent' | 'sug_admin' | 'super_admin' | 'sug_president' | 'tech_manager'
  ) => void;
  registerStudentAccount: (input: {
    fullName: string;
    email: string;
    whatsappNumber: string;
    password: string;
    confirmPassword: string;
    acceptedPolicyVersionIds?: string[];
  }) => Promise<{
    ok: boolean;
    requiresEmailVerification?: boolean;
    duplicateEmail?: boolean;
    email?: string;
    error?: string;
  }>;
  resendStudentVerificationEmail: (email: string) => Promise<{ ok: boolean; error?: string }>;
  agentInvitations: AgentInvitationRecord[];
  isLoadingAgentInvitations: boolean;
  fetchAgentInvitationsAsAdmin: () => Promise<{ ok: boolean; error?: string }>;
  inviteAgentAsAdmin: (input: {
    fullName: string;
    email: string;
    whatsappNumber: string;
    referenceNumber?: string;
  }) => Promise<{ ok: boolean; invitation?: AgentInvitationRecord; error?: string }>;
  manageAgentInvitationAsAdmin: (
    invitationId: string,
    action: 'resend' | 'suspend' | 'reactivate' | 'revoke'
  ) => Promise<{ ok: boolean; error?: string }>;
  adminInvitations: AdminInvitationRecord[];
  bootstrappedAdmins: BootstrappedAdminAccount[];
  isLoadingAdminDirectory: boolean;
  fetchAdminDirectoryAsTech: () => Promise<{ ok: boolean; error?: string }>;
  inviteSugAdminAsTech: (input: {
    fullName: string;
    email: string;
    whatsappNumber: string;
    officeTitle: string;
    targetRole: 'sug_admin' | 'sug_president';
  }) => Promise<{ ok: boolean; invitation?: AdminInvitationRecord; error?: string }>;
  inviteTechAdminAsTech: (input: {
    fullName: string;
    email: string;
    whatsappNumber: string;
    officeTitle: string;
  }) => Promise<{ ok: boolean; invitation?: AdminInvitationRecord; error?: string }>;
  manageAdminAccessAsTech: (params: {
    action: 'resend' | 'disable' | 'enable' | 'revoke' | 'disable_user' | 'enable_user';
    invitationId?: string;
    userId?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  managedAccounts: ManagedAccountSummary[];
  accountDeletionHistory: AccountDeletionAuditRecord[];
  isLoadingManagedAccounts: boolean;
  managedAccountsError: string | null;
  fetchManagedAccountsAsTech: () => Promise<{ ok: boolean; error?: string }>;
  permanentlyDeleteAccountAsTech: (params: {
    targetUserId: string;
    targetEmail: string;
    targetRoles: string[];
    reason: string;
    confirmEmail: string;
    confirmPermanentDelete: boolean;
  }) => Promise<{
    ok: boolean;
    error?: string;
    auditRecord?: AccountDeletionAuditRecord;
    recordsPreservedSummary?: Record<string, number>;
    storageObjectsPreserved?: number;
  }>;
  logoutUser: () => Promise<void>;
  settings: PlatformSettings;
  updatePlatformSettings: (next: Partial<PlatformSettings>) => Promise<{ ok: boolean; error?: string }>;
  agents: AgentProfile[];
  sugAdmins: SugAdminAccount[];
  landlords: LandlordRecord[];
  bankChangeRequests: LandlordBankChangeRequest[];
  beneficiaryAccounts: BeneficiaryAccount[];
  commissionAllocations: CommissionAllocation[];
  confirmationTokens: LandlordConfirmationTokenRecord[];
  reservations: RoomReservation[];
  properties: PropertyListing[];
  bookings: BookingRecord[];
  transactions: TransactionRecord[];
  disputes: DisputeCase[];
  settlements: SettlementTransferRecord[];
  refunds: RefundRecord[];
  paymentEvents: PaymentEventLog[];
  notifications: NotificationItem[];
  notificationLogs: NotificationDeliveryLog[];
  reviews: PropertyReview[];
  auditLogs: AuditLogEntry[];
  backups: BackupSnapshot[];
  announcements: SugAnnouncement[];
  appErrorLogs: { id: string; level: string; message: string; timestamp: string }[];
  toast: ToastMessage | null;
  showToast: (tone: ToastMessage['tone'], text: string) => void;
  reserveRoomForStudent: (
    property: PropertyListing,
    room: RoomUnit
  ) => Promise<{ ok: boolean; reservation?: RoomReservation; error?: string }>;
  releaseRoomReservation: (reservationId: string) => Promise<void>;
  initializeAndVerifyBooking: (input: {
    property: PropertyListing;
    room?: RoomUnit;
    reservationId?: string;
    inspectionRequested?: boolean;
    inspectionDate: string;
    agreedPolicy: boolean;
    acceptedPolicyVersionIds?: string[];
    outcome: 'success' | 'fail';
    paystackReference?: string;
  }) => Promise<{ ok: boolean; booking?: BookingRecord; error?: string }>;
  submitDirectRentPaymentReport: (input: {
    bookingReference: string;
    amountTransferredNaira: number;
    transferReference: string;
    transferDate: string;
    depositorName: string;
    proofUrl?: string;
  }) => Promise<{
    ok: boolean;
    confirmationToken?: string;
    tokenRecord?: LandlordConfirmationTokenRecord;
    error?: string;
  }>;
  confirmLandlordPaymentByToken: (
    token: string,
    decision: 'confirmed' | 'disputed',
    note?: string
  ) => Promise<{ ok: boolean; tokenRecord?: LandlordConfirmationTokenRecord; error?: string }>;
  adminVerifyDirectRentPayment: (
    bookingReference: string,
    decision: 'confirmed' | 'disputed',
    note?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  submitInspectionContactInfo: (input: {
    bookingId: string;
    fullName: string;
    phoneNumber: string;
    whatsappOrAltPhone: string;
    preferredDate: string;
    preferredTimeSlot: string;
    campusMeetupPoint?: string;
    notesForAgent?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  confirmLodgeAndReleaseFunds: (bookingId: string) => Promise<{ ok: boolean; error?: string }>;
  submitRefundDispute: (input: {
    bookingId: string;
    reason: DisputeReason;
    description: string;
    inspectionDate: string;
    evidenceFileName?: string;
  }) => { ok: boolean; error?: string };
  resolveDisputeAsSug: (input: {
    disputeId: string;
    action: 'approve_refund' | 'reject_refund' | 'request_evidence' | 'escalate' | 'close';
    note: string;
  }) => { ok: boolean; error?: string };
  processApprovedRefund: (
    bookingId: string,
    simulatedOutcome?: 'processed' | 'pending' | 'failed'
  ) => { ok: boolean; error?: string };
  triggerProcessSplitsAsSuperAdmin: () => { processedCount: number; failedCount: number };
  retrySettlementTransferAsSuperAdmin: (settlementId: string) => { ok: boolean; error?: string };
  createLandlordRecord: (input: {
    fullName: string;
    phone: string;
    whatsappNumber?: string;
    bankName: string;
    accountNumber: string;
    accountName: string;
    consentDocUrl?: string;
  }) => { ok: boolean; landlord?: LandlordRecord; error?: string };
  submitLandlordBankChangeRequest: (input: {
    landlordId: string;
    bankName: string;
    accountNumber: string;
    accountName: string;
    reason: string;
  }) => { ok: boolean; error?: string };
  reviewBankChangeRequestAsAdmin: (
    requestId: string,
    decision: 'approved' | 'rejected'
  ) => Promise<{ ok: boolean; error?: string }>;
  retryNotificationLogAsAdmin: (logId: string) => Promise<{ ok: boolean; error?: string }>;
  ensureAgentDraftProperty: (input: {
    propertyId: string;
    title?: string;
    accommodationType?: string;
    locationArea?: PropertyListing['locationArea'];
    preciseAddress?: string;
    yearlyRentNaira?: number;
    availableRooms?: number;
    description?: string;
    amenities?: string[];
    landlordName?: string;
    landlordPhone?: string;
    caretakerName?: string;
    caretakerPhone?: string;
  }) => Promise<{ ok: boolean; propertyId?: string; error?: string }>;
  saveDraftPropertyMediaItem: (input: {
    propertyId: string;
    mediaId: string;
    type: 'image' | 'video';
    category: MediaCategory;
    storageBucket: StorageBucketName;
    storagePath: string;
    signedUrl?: string;
    fileName: string;
    mimeType?: string;
    sizeBytes: number;
    displayOrder: number;
  }) => Promise<{ ok: boolean; error?: string }>;
  deleteDraftPropertyMediaItem: (input: {
    propertyId: string;
    storageBucket: StorageBucketName;
    storagePath?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  submitNewLodge: (input: {
    propertyId?: string;
    title: string;
    category: PropertyListing['category'];
    accommodationType?: string;
    locationArea: PropertyListing['locationArea'];
    preciseAddress: string;
    coordinates?: { lat: number; lng: number };
    entranceConfirmed?: boolean;
    landlordId?: string;
    yearlyRentNaira: number;
    agentCommissionNaira?: number;
    availableRooms: number;
    description: string;
    amenities: string[];
    electricityInfo?: string;
    waterInfo?: string;
    securityInfo?: string;
    landlordName: string;
    landlordPhone: string;
    caretakerName: string;
    caretakerPhone: string;
    landlordAuthorizationDoc?: string;
    saveAsDraft?: boolean;
    agreedListingPolicies?: boolean;
    acceptedPolicyVersionIds?: string[];
    mediaNames: {
      id?: string;
      type: 'image' | 'video';
      category?: MediaCategory;
      name: string;
      previewUrl?: string;
      storageBucket?: StorageBucketName;
      storagePath?: string;
      mimeType?: string;
      roomId?: string;
      roomNumber?: string;
      sizeBytes: number;
    }[];
    propertyDocuments?: {
      id?: string;
      documentType: PropertyDocumentType;
      storagePath: string;
      fileName: string;
      mimeType?: string;
      fileSizeBytes: number;
    }[];
  }) => Promise<{ ok: boolean; propertyId?: string; error?: string }>;
  updateLodge: (
    propertyId: string,
    input: {
      title: string;
      category: PropertyListing['category'];
      accommodationType?: string;
      locationArea: PropertyListing['locationArea'];
      preciseAddress: string;
      coordinates?: { lat: number; lng: number };
      entranceConfirmed?: boolean;
      landlordId?: string;
      yearlyRentNaira: number;
      availableRooms: number;
      description: string;
      amenities: string[];
      electricityInfo?: string;
      waterInfo?: string;
      securityInfo?: string;
      landlordName: string;
      landlordPhone: string;
      caretakerName: string;
      caretakerPhone: string;
      landlordAuthorizationDoc?: string;
      saveAsDraft?: boolean;
      mediaNames: {
        id?: string;
        type: 'image' | 'video';
        category?: MediaCategory;
        name: string;
        previewUrl?: string;
        storageBucket?: StorageBucketName;
        storagePath?: string;
        mimeType?: string;
        roomId?: string;
        roomNumber?: string;
        sizeBytes: number;
      }[];
      propertyDocuments?: {
        id?: string;
        documentType: PropertyDocumentType;
        storagePath: string;
        fileName: string;
        mimeType?: string;
        fileSizeBytes: number;
      }[];
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  getPrivateDocumentSignedUrl: (
    storagePath: string
  ) => Promise<{ signedUrl?: string; error?: string }>;
  addOrUpdateRoomUnit: (
    propertyId: string,
    roomInput: {
      roomId?: string;
      roomNumber: string;
      roomType: PropertyCategory;
      floorLabel: string;
      yearlyRentNaira: number;
      status: RoomStatus;
    }
  ) => { ok: boolean; error?: string };
  updateLodgeLocationPin: (propertyId: string, lat: number, lng: number) => void;
  toggleLodgeAvailability: (propertyId: string, nextStatus?: LodgeStatus) => void;
  reviewLodgeAsSug: (
    propertyId: string,
    decision: 'Approved' | 'Rejected' | 'Suspended' | 'Removed',
    options?: { rejectionReason?: string; title?: string; availableRooms?: number }
  ) => { ok: boolean; error?: string };
  deleteLodgeAsSuperAdmin: (propertyId: string) => { ok: boolean; error?: string };
  reviewAgentAsSuperAdmin: (
    agentId: string,
    status: AgentStatus,
    reason?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  createSugAdminAsSuperAdmin: (input: {
    fullName: string;
    email: string;
    phone: string;
    officeTitle: string;
  }) => { ok: boolean; error?: string };
  toggleSugAdminStatusAsSuperAdmin: (uid: string) => void;
  markNotificationRead: (notificationId: string) => void;
  markAllNotificationsRead: () => void;
  submitPropertyReview: (input: {
    propertyId: string;
    bookingReference: string;
    rating: number;
    comment: string;
  }) => { ok: boolean; error?: string };
  reportPropertyOrAgent: (input: {
    targetType: 'property' | 'agent';
    targetId: string;
    targetName: string;
    reason: string;
  }) => void;
  simulateWebhookCheck: (duplicate: boolean) => void;
  createBackupSnapshot: () => void;
  publishAnnouncement: (title: string, body: string) => void;
  updateUserRoleAsTech: (uid: string, role: UserRole) => void;
  supportTickets: SupportTicket[];
  supportMessagesByTicket: Record<string, SupportMessage[]>;
  isLoadingSupportTickets: boolean;
  supportAiConfigured: boolean | null;
  supportWidgetOpen: boolean;
  setSupportWidgetOpen: (open: boolean) => void;
  refreshSupportTickets: () => Promise<void>;
  sendSupportChatMessage: (input: {
    message: string;
    history: { role: 'user' | 'assistant'; content: string }[];
    sessionKey: string;
    guestName?: string;
    guestEmail?: string;
  }) => Promise<{
    ok: boolean;
    reply?: string;
    escalated?: boolean;
    ticket?: SupportTicket;
    ticketNumber?: string;
    error?: string;
    aiConfigured?: boolean;
  }>;
  createHumanSupportTicket: (input: {
    subject: string;
    question: string;
    category: SupportCategory;
    aiConversationSummary?: string;
    relatedBookingRef?: string;
    relatedPropertyId?: string;
    guestName?: string;
    guestEmail?: string;
  }) => Promise<{
    ok: boolean;
    ticket?: SupportTicket;
    confirmationMessage?: string;
    error?: string;
  }>;
  replyToSupportTicket: (input: {
    ticketId: string;
    message: string;
    isInternal?: boolean;
    nextStatus?: SupportStatus;
  }) => Promise<{ ok: boolean; error?: string }>;
  manageSupportTicketAsStaff: (input: {
    ticketId: string;
    status?: SupportStatus;
    priority?: SupportPriority;
    assignedQueue?: SupportQueue;
    assignToSelf?: boolean;
    unassign?: boolean;
    markStaffRead?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  markSupportTicketRead: (ticketId: string) => Promise<void>;
  policies: PolicyWithVersions[];
  policyFocusSlug: string | null;
  setPolicyFocusSlug: (slug: string | null) => void;
  openPoliciesPage: (slug?: string) => void;
  myPolicyAcceptances: PolicyAcceptanceRecord[];
  policyAuditLogs: PolicyAuditEntry[];
  policyAcceptanceStats: PolicyAcceptanceStat[];
  pendingReacceptancePolicies: PolicyWithVersions[];
  isLoadingPolicies: boolean;
  refreshPolicies: () => Promise<void>;
  recordPolicyAcceptances: (input: {
    policyVersionIds: string[];
    acceptanceContext: AcceptanceContext;
    relatedEntityId?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  managePolicyAsAdmin: (payload: {
    action:
      | 'list'
      | 'create_policy'
      | 'create_version'
      | 'update_draft'
      | 'publish'
      | 'retire';
    policyId?: string;
    versionId?: string;
    title?: string;
    slug?: string;
    category?: PolicyDocumentRecord['category'];
    summary?: string;
    audienceRoles?: PolicyDocumentRecord['audienceRoles'];
    governanceOwner?: PolicyDocumentRecord['governanceOwner'];
    isInternalGovernance?: boolean;
    containsInternalSplit?: boolean;
    isMandatorySignup?: boolean;
    isMandatoryOnboarding?: boolean;
    isMandatoryBooking?: boolean;
    isMandatoryListing?: boolean;
    hasPendingDecisions?: boolean;
    pendingDecisionNotes?: string;
    versionNumber?: string;
    effectiveDate?: string;
    changeSummary?: string;
    requiresReacceptance?: boolean;
    sections?: PolicyVersionRecord['sections'];
    confirmed?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
}

const MarketplaceContext = createContext<MarketplaceContextValue | null>(null);
const smsProvider = new UnconfiguredSmsProvider();

function syncPropertyRoomSummary(prop: PropertyListing, nextRooms: RoomUnit[]): PropertyListing {
  const availableCount = nextRooms.filter((r) => r.status === 'Available').length;
  return {
    ...prop,
    rooms: nextRooms,
    availableRooms: availableCount,
    availabilityStatus: availableCount > 0 ? 'Available' : 'Unavailable',
    lodgeStatus:
      prop.lodgeStatus === 'Approved' && availableCount === 0
        ? 'Taken'
        : prop.lodgeStatus === 'Taken' && availableCount > 0
        ? 'Approved'
        : prop.lodgeStatus,
  };
}

const SANDBOX_DEMO_ROLE_KEY = 'absu_sandbox_demo_role';

function mapSupportTicketRow(raw: Record<string, any>): SupportTicket {
  const ticketId = String(raw.ticketId || raw.id || '');
  return {
    ticketId,
    ticketNumber: String(raw.ticketNumber || raw.ticket_number || ticketId),
    userId: (raw.userId ?? raw.user_id ?? null) ? String(raw.userId ?? raw.user_id) : null,
    userName: String(raw.userName || raw.user_name || 'ABSU User'),
    userEmail: String(raw.userEmail || raw.user_email || ''),
    userRole: (raw.userRole || raw.user_role || 'guest') as UserRole | 'guest',
    subject: String(raw.subject || 'Support Request'),
    originalQuestion: String(raw.originalQuestion || raw.original_question || ''),
    aiConversationSummary: String(
      raw.aiConversationSummary || raw.ai_conversation_summary || ''
    ),
    category: (raw.category || 'General Inquiry') as SupportCategory,
    priority: (raw.priority || 'Normal') as SupportPriority,
    status: (raw.status || 'New') as SupportStatus,
    assignedQueue: (raw.assignedQueue || raw.assigned_queue || 'tech_support') as SupportQueue,
    assignedAdminId:
      (raw.assignedAdminId ?? raw.assigned_admin_id ?? null)
        ? String(raw.assignedAdminId ?? raw.assigned_admin_id)
        : null,
    assignedAdminName:
      (raw.assignedAdminName ?? raw.assigned_admin_name ?? null)
        ? String(raw.assignedAdminName ?? raw.assigned_admin_name)
        : null,
    unreadByUser: Boolean(raw.unreadByUser ?? raw.unread_by_user),
    unreadByStaff: Boolean(raw.unreadByStaff ?? raw.unread_by_staff),
    relatedBookingRef:
      raw.relatedBookingRef || raw.related_booking_ref
        ? String(raw.relatedBookingRef || raw.related_booking_ref)
        : undefined,
    relatedPropertyId:
      raw.relatedPropertyId || raw.related_property_id
        ? String(raw.relatedPropertyId || raw.related_property_id)
        : undefined,
    escalationReason:
      raw.escalationReason || raw.escalation_reason
        ? String(raw.escalationReason || raw.escalation_reason)
        : undefined,
    resolvedAt:
      (raw.resolvedAt ?? raw.resolved_at ?? null)
        ? String(raw.resolvedAt ?? raw.resolved_at)
        : null,
    createdAt: String(raw.createdAt || raw.created_at || new Date().toISOString()),
    updatedAt: String(raw.updatedAt || raw.updated_at || new Date().toISOString()),
  };
}

function mapSupportMessageRow(raw: Record<string, any>): SupportMessage {
  return {
    messageId: String(raw.messageId || raw.id || `supm_${Date.now()}`),
    ticketId: String(raw.ticketId || raw.ticket_id || ''),
    senderId: (raw.senderId ?? raw.sender_id ?? null)
      ? String(raw.senderId ?? raw.sender_id)
      : null,
    senderName: String(raw.senderName || raw.sender_name || 'Customer Care'),
    senderRole: (raw.senderRole || raw.sender_role || 'student') as SupportMessage['senderRole'],
    senderType: (raw.senderType || raw.sender_type || 'user') as SupportMessageSenderType,
    body: String(raw.body || ''),
    isInternal: Boolean(raw.isInternal ?? raw.is_internal),
    createdAt: String(raw.createdAt || raw.created_at || new Date().toISOString()),
  };
}

const IS_PRODUCTION_BUILD =
  typeof import.meta !== 'undefined' && Boolean(import.meta.env?.PROD);

function readInitialSandboxDemoUser(): UserProfile | null {
  if (IS_PRODUCTION_BUILD) return null;
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.sessionStorage.getItem(SANDBOX_DEMO_ROLE_KEY) as
      | keyof typeof DEMO_USERS
      | null;
    if (saved && saved in DEMO_USERS) {
      return DEMO_USERS[saved];
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export function MarketplaceProvider({ children }: { children: React.ReactNode }) {
  const initialNav = parseDashboardUrlState(
    typeof window !== 'undefined' ? window.location.search : ''
  );
  const [activePage, setActivePageState] = useState<ActivePage>(initialNav.page);
  const [studentSection, setStudentSectionState] = useState<StudentSection>(
    initialNav.studentSection
  );
  const [agentSection, setAgentSectionState] = useState<AgentSection>(initialNav.agentSection);
  const [agentSectionResetTick, setAgentSectionResetTick] = useState(0);
  const [sugSection, setSugSectionState] = useState<SugSection>(initialNav.sugSection);
  const [techSection, setTechSectionState] = useState<TechSection>(initialNav.techSection);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(
    initialNav.propertyId || null
  );
  const [homeScrollRequest, setHomeScrollRequest] = useState<{
    sectionId: string;
    tick: number;
  } | null>(null);
  const skipNextHistoryPushRef = useRef(false);
  const navStateRef = useRef<{
    activePage: ActivePage;
    studentSection: StudentSection;
    agentSection: AgentSection;
    sugSection: SugSection;
    techSection: TechSection;
    selectedPropertyId: string | null;
  }>({
    activePage: initialNav.page,
    studentSection: initialNav.studentSection,
    agentSection: initialNav.agentSection,
    sugSection: initialNav.sugSection,
    techSection: initialNav.techSection,
    selectedPropertyId: initialNav.propertyId || null,
  });
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() =>
    readInitialSandboxDemoUser()
  );
  const [authReady, setAuthReady] = useState(() => !isSupabaseConfigured());
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const authInitInProgressRef = useRef(true);
  const manualSignInPendingRef = useRef(false);
  const onboardingInFlightRef = useRef(false);
  const inFlightSessionSyncRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const retryAuthInitRef = useRef<(() => Promise<void>) | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [supabaseConfigured] = useState(() => isSupabaseConfigured());
  const [supabaseConnected, setSupabaseConnected] = useState(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [checkoutProperty, setCheckoutProperty] = useState<PropertyListing | null>(null);
  const [checkoutRoom, setCheckoutRoom] = useState<RoomUnit | null>(null);
  const [activeReservation, setActiveReservation] = useState<RoomReservation | null>(null);

  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [agentInvitations, setAgentInvitations] = useState<AgentInvitationRecord[]>([]);
  const [isLoadingAgentInvitations, setIsLoadingAgentInvitations] = useState(false);
  const [adminInvitations, setAdminInvitations] = useState<AdminInvitationRecord[]>([]);
  const [bootstrappedAdmins, setBootstrappedAdmins] = useState<BootstrappedAdminAccount[]>([]);
  const [isLoadingAdminDirectory, setIsLoadingAdminDirectory] = useState(false);
  const [managedAccounts, setManagedAccounts] = useState<ManagedAccountSummary[]>([]);
  const [accountDeletionHistory, setAccountDeletionHistory] = useState<AccountDeletionAuditRecord[]>([]);
  const [isLoadingManagedAccounts, setIsLoadingManagedAccounts] = useState(false);
  const [managedAccountsError, setManagedAccountsError] = useState<string | null>(null);
  const [activeAuthFlow, setActiveAuthFlow] = useState<AuthFlowType | null>(() => {
    const parsed = parseAuthCallbackFromUrl();
    return parsed.flow === 'agent-invite' ||
      parsed.flow === 'admin-invite' ||
      parsed.flow === 'recovery' ||
      parsed.flow === 'link-error'
      ? parsed.flow
      : null;
  });
  const [authCallbackState, setAuthCallbackState] = useState<AuthCallbackState>(() => {
    const parsed = parseAuthCallbackFromUrl();
    if (parsed.flow === 'link-error') return 'invalid';
    if (
      isSupabaseConfigured() &&
      (parsed.hasSessionExchangeParams ||
        parsed.flow === 'agent-invite' ||
        parsed.flow === 'admin-invite' ||
        parsed.flow === 'recovery' ||
        parsed.flow === 'student-verify')
    ) {
      return 'processing';
    }
    return 'idle';
  });
  const [authLinkError, setAuthLinkError] = useState<string | null>(() => {
    const parsed = parseAuthCallbackFromUrl();
    return parsed.flow === 'link-error' ? parsed.errorDescription || 'Link expired or invalid.' : null;
  });
  const [authDiagnostics, setAuthDiagnostics] = useState<AuthCallbackDiagnostics>(() => {
    const parsed = parseAuthCallbackFromUrl();
    const initial = createInitialAuthDiagnostics();
    return {
      ...initial,
      callbackDetected: Boolean(parsed.hasSessionExchangeParams || parsed.flow !== null),
      callbackType: parsed.callbackType,
      urlFlowParam: parsed.flow,
      processingStatus:
        isSupabaseConfigured() &&
        (parsed.hasSessionExchangeParams ||
          parsed.flow === 'agent-invite' ||
          parsed.flow === 'admin-invite' ||
          parsed.flow === 'recovery' ||
          parsed.flow === 'student-verify')
          ? 'started'
          : 'idle',
      passwordSetupState:
        parsed.flow === 'link-error'
          ? 'invalid_link'
          : parsed.hasSessionExchangeParams ||
            parsed.flow === 'agent-invite' ||
            parsed.flow === 'admin-invite' ||
            parsed.flow === 'recovery'
          ? 'verifying'
          : 'idle',
      lastError: parsed.flow === 'link-error' ? parsed.errorDescription : undefined,
    };
  });
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [profileSyncWarning, setProfileSyncWarning] = useState<string | null>(null);
  const [sugAdmins, setSugAdmins] = useState<SugAdminAccount[]>([]);
  const [landlords, setLandlords] = useState<LandlordRecord[]>([]);
  const [bankChangeRequests, setBankChangeRequests] = useState<LandlordBankChangeRequest[]>([]);
  const [beneficiaryAccounts] = useState<BeneficiaryAccount[]>([]);
  const [commissionAllocations, setCommissionAllocations] = useState<CommissionAllocation[]>([]);
  const [confirmationTokens, setConfirmationTokens] = useState<LandlordConfirmationTokenRecord[]>([]);
  const [reservations, setReservations] = useState<RoomReservation[]>([]);
  const [properties, setProperties] = useState<PropertyListing[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [disputes, setDisputes] = useState<DisputeCase[]>([]);
  const [settlements, setSettlements] = useState<SettlementTransferRecord[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [paymentEvents, setPaymentEvents] = useState<PaymentEventLog[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationLogs, setNotificationLogs] = useState<NotificationDeliveryLog[]>([]);
  const [reviews, setReviews] = useState<PropertyReview[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [backups, setBackups] = useState<BackupSnapshot[]>([]);
  const [announcements, setAnnouncements] = useState<SugAnnouncement[]>([]);
  const [appErrorLogs] = useState<
    { id: string; level: string; message: string; timestamp: string }[]
  >([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [supportMessagesByTicket, setSupportMessagesByTicket] = useState<
    Record<string, SupportMessage[]>
  >({});
  const [isLoadingSupportTickets, setIsLoadingSupportTickets] = useState(false);
  const [supportAiConfigured, setSupportAiConfigured] = useState<boolean | null>(null);
  const [supportWidgetOpen, setSupportWidgetOpen] = useState(false);
  const [policies, setPolicies] = useState<PolicyWithVersions[]>(() => SEED_POLICIES_WITH_VERSIONS);
  const [policyFocusSlug, setPolicyFocusSlug] = useState<string | null>(null);
  const [myPolicyAcceptances, setMyPolicyAcceptances] = useState<PolicyAcceptanceRecord[]>([]);
  const [policyAuditLogs, setPolicyAuditLogs] = useState<PolicyAuditEntry[]>([]);
  const [policyAcceptancesAll, setPolicyAcceptancesAll] = useState<PolicyAcceptanceRecord[]>([]);
  const [isLoadingPolicies, setIsLoadingPolicies] = useState(false);
  const currentUserRef = useRef<UserProfile | null>(currentUser);
  currentUserRef.current = currentUser;

  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = (tone: ToastMessage['tone'], text: string) => {
    const id = `toast_${Date.now()}`;
    setToast({ id, tone, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4500);
  };

  const clearAuthError = () => {
    setAuthError(null);
  };

  const patchAuthDiagnostics = (patch: Partial<AuthCallbackDiagnostics>) => {
    setAuthDiagnostics((prev) => ({
      ...prev,
      ...patch,
      updatedAt: new Date().toISOString(),
    }));
  };

  const clearAuthFlow = () => {
    setActiveAuthFlow(null);
    setAuthLinkError(null);
    setAuthCallbackState('idle');
    patchAuthDiagnostics({
      urlFlowParam: null,
      passwordSetupState: 'idle',
      lastError: undefined,
    });
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('authFlow');
      url.searchParams.delete('code');
      url.searchParams.delete('token_hash');
      url.searchParams.delete('type');
      url.searchParams.delete('error');
      url.searchParams.delete('error_code');
      url.searchParams.delete('error_description');
      url.hash = '';
      window.history.replaceState({}, '', url.toString());
    }
  };

  const hydrateFromSupabase = async (activeUser?: UserProfile | null) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    try {
      let resolvedOriginLabel: string = VERIFIED_ABSU_MAIN_GATE.label;
      try {
        const originRes = await supabase.rpc('get_public_campus_origin');
        const originRow = Array.isArray(originRes.data)
          ? originRes.data[0]
          : (originRes.data as Record<string, any> | null);
        if (originRow) {
          const lat = Number(originRow.absu_main_gate_lat);
          const lng = Number(originRow.absu_main_gate_lng);
          const isLegacy = areCoordinatesNearlyIdentical(
            { lat, lng },
            LEGACY_UNVERIFIED_GATE_COORDS,
            25
          );
          if (isValidCoordinate({ lat, lng }) && isWithinUturuArea({ lat, lng }) && !isLegacy) {
            resolvedOriginLabel =
              String(originRow.absu_main_gate_label || '').trim() || VERIFIED_ABSU_MAIN_GATE.label;
            setSettings((prev) => ({
              ...prev,
              absuMainGateLat: lat,
              absuMainGateLng: lng,
              absuMainGateLabel: resolvedOriginLabel,
              absuMainGatePlaceId: originRow.absu_main_gate_place_id
                ? String(originRow.absu_main_gate_place_id)
                : prev.absuMainGatePlaceId,
            }));
          }
        }
      } catch {
        // Public origin RPC optional before migration runs
      }

      if (activeUser && !activeUser.isDemo && isSuperAdminRole(activeUser.role)) {
        try {
          const psRes = await supabase
            .from('platform_settings')
            .select('*')
            .eq('id', 1)
            .maybeSingle();
          if (!psRes.error && psRes.data) {
            const ps = psRes.data as Record<string, any>;
            const psLat = Number(ps.absu_main_gate_lat);
            const psLng = Number(ps.absu_main_gate_lng);
            const isLegacy = areCoordinatesNearlyIdentical(
              { lat: psLat, lng: psLng },
              LEGACY_UNVERIFIED_GATE_COORDS,
              25
            );
            setSettings((prev) => ({
              ...prev,
              agentCommissionPct:
                ps.agent_commission_pct !== undefined
                  ? Number(ps.agent_commission_pct)
                  : prev.agentCommissionPct,
              infrastructureFeeKobo:
                ps.infrastructure_fee_kobo !== undefined
                  ? Number(ps.infrastructure_fee_kobo)
                  : prev.infrastructureFeeKobo,
              inspectionFeeKobo:
                ps.inspection_fee_kobo !== undefined
                  ? Number(ps.inspection_fee_kobo)
                  : prev.inspectionFeeKobo,
              reservationWindowMinutes:
                ps.reservation_window_minutes !== undefined
                  ? Number(ps.reservation_window_minutes)
                  : prev.reservationWindowMinutes,
              absuMainGateLat:
                isValidCoordinate({ lat: psLat, lng: psLng }) && !isLegacy
                  ? psLat
                  : prev.absuMainGateLat,
              absuMainGateLng:
                isValidCoordinate({ lat: psLat, lng: psLng }) && !isLegacy
                  ? psLng
                  : prev.absuMainGateLng,
              absuMainGateLabel:
                !isLegacy && ps.absu_main_gate_label
                  ? String(ps.absu_main_gate_label)
                  : prev.absuMainGateLabel,
              absuMainGatePlaceId: ps.absu_main_gate_place_id
                ? String(ps.absu_main_gate_place_id)
                : prev.absuMainGatePlaceId,
              updatedAt: ps.updated_at ? String(ps.updated_at) : prev.updatedAt,
            }));
          }
        } catch {
          // Non-fatal fallback
        }
      }

      const mappedAgentsMap = new Map<string, AgentProfile>();
      try {
        const agentsRes = await supabase
          .from('agents')
          .select('*')
          .order('created_at', { ascending: false });
        let agentRows = (!agentsRes.error && Array.isArray(agentsRes.data)
          ? agentsRes.data
          : []) as Record<string, any>[];

        if (
          activeUser &&
          !activeUser.isDemo &&
          activeUser.role === 'agent' &&
          !agentRows.some((ag) => String(ag.user_id || ag.owner_uid || '') === activeUser.uid)
        ) {
          const ownAgentRes = await supabase
            .from('agents')
            .select('*')
            .eq('user_id', activeUser.uid)
            .limit(1)
            .maybeSingle();
          if (!ownAgentRes.error && ownAgentRes.data) {
            agentRows = [ownAgentRes.data as Record<string, any>, ...agentRows];
          }
        }

        if (agentRows.length > 0) {
          const mappedAgents: AgentProfile[] = agentRows.map((ag) => ({
            agentId: String(ag.id || ag.agent_id || ''),
            ownerUid: String(ag.user_id || ag.owner_uid || ''),
            fullName: String(ag.full_name || 'Verified Agent'),
            phone: String(ag.phone || ag.whatsapp_number || ''),
            whatsappNumber: String(ag.whatsapp_number || ag.phone || ''),
            email: String(ag.email || ''),
            absuId: String(ag.absu_id || ag.reference_number || ag.id || ''),
            ninLast4: ag.nin_last4 ? String(ag.nin_last4) : undefined,
            operatingArea: (ag.operating_area || 'Uturu') as LocationArea,
            idDocumentName: String(ag.id_document_name || 'Verified ID'),
            profilePhotoUrl: String(ag.profile_photo_url || ''),
            bankName: String(ag.bank_name || ''),
            accountNumber: String(ag.account_number || ''),
            accountName: String(ag.account_name || ''),
            emergencyContact: String(ag.emergency_contact || ''),
            experienceYears: Number(ag.experience_years || 1),
            status: normalizeDbAgentStatus(ag.application_status ?? ag.status),
            rating: Number(ag.rating || 0),
            completedInspections: Number(ag.completed_inspections || 0),
            complaintsCount: Number(ag.complaints_count || 0),
            createdAt: String(ag.created_at || new Date().toISOString()),
          }));
          for (const ag of mappedAgents) {
            if (ag.agentId) mappedAgentsMap.set(ag.agentId, ag);
          }
          if (activeUser && !activeUser.isDemo && (isAnyAdminRole(activeUser.role) || activeUser.role === 'agent')) {
            setAgents(mappedAgents);
          } else {
            setAgents((prev) => {
              const remoteIds = new Set(mappedAgents.map((a) => a.agentId));
              return [...mappedAgents, ...prev.filter((a) => !remoteIds.has(a.agentId))];
            });
          }
        }
      } catch {
        // Public/student callers may have restricted agents RLS; continue safely
      }

      const propsRes = await supabase
        .from('properties')
        .select('*')
        .order('created_at', { ascending: false });

      if (propsRes.error) {
        return;
      }

      if (activeUser && !activeUser.isDemo) {
        const txnsRes = await supabase
          .from('transactions')
          .select('*')
          .order('created_at', { ascending: false });
        if (!txnsRes.error && txnsRes.data && txnsRes.data.length > 0) {
          const mappedTxns: TransactionRecord[] = (txnsRes.data as Record<string, any>[]).map((t) => ({
            transactionId: String(t.id),
            bookingId: String(t.booking_id || ''),
            bookingReference: String(t.booking_reference || ''),
            studentUid: String(t.student_uid || ''),
            propertyId: String(t.property_id || ''),
            paystackReference: String(t.paystack_reference || ''),
            paymentChannel: (t.payment_channel === 'paystack_test'
              ? 'paystack_test'
              : 'paystack') as TransactionRecord['paymentChannel'],
            amountKobo: Number(t.amount_kobo || 0),
            currency: 'NGN',
            status: (t.status || 'verified') as TransactionRecord['status'],
            verifiedByServer: Boolean(t.verified_by_server),
            paystackVerifiedAt: t.paystack_verified_at ? String(t.paystack_verified_at) : undefined,
            createdAt: String(t.created_at || new Date().toISOString()),
            updatedAt: String(t.updated_at || new Date().toISOString()),
          }));
          setTransactions(mappedTxns);
        }

        const notifRes = await supabase
          .from('notifications')
          .select('*')
          .eq('recipient_id', activeUser.uid)
          .order('created_at', { ascending: false })
          .limit(60);
        if (!notifRes.error && Array.isArray(notifRes.data)) {
          const mappedNotifs: NotificationItem[] = (notifRes.data as Record<string, any>[]).map(
            (n) => ({
              notificationId: String(n.id || n.notification_id),
              recipientUid: String(n.recipient_id || n.recipient_uid || activeUser.uid),
              recipientRole: (n.recipient_role || activeUser.role) as UserRole,
              title: String(n.title || 'ABSU LodgeSafe Notice'),
              message: String(n.message || ''),
              channel: (n.channel || 'in_app') as NotificationItem['channel'],
              read: Boolean(n.read ?? n.is_read),
              relatedBookingRef: n.related_booking_ref ? String(n.related_booking_ref) : undefined,
              relatedPropertyId: n.related_property_id ? String(n.related_property_id) : undefined,
              relatedDisputeId: n.related_dispute_id ? String(n.related_dispute_id) : undefined,
              relatedTicketId: n.related_ticket_id ? String(n.related_ticket_id) : undefined,
              category: n.category
                ? (String(n.category) as NotificationItem['category'])
                : undefined,
              createdAt: String(n.created_at || new Date().toISOString()),
            })
          );
          setNotifications((prev) => {
            const existingIds = new Set(mappedNotifs.map((m) => m.notificationId));
            return [...mappedNotifs, ...prev.filter((p) => !existingIds.has(p.notificationId))];
          });
        }
      }

      if (!propsRes.data || propsRes.data.length === 0) {
        return;
      }

      const canReadPrivateDocs = Boolean(
        activeUser &&
          !activeUser.isDemo &&
          (activeUser.role === 'agent' || isAnyAdminRole(activeUser.role))
      );

      const [mediaRes, roomsRes, docsRes] = await Promise.all([
        supabase.from('property_media').select('*'),
        supabase.from('rooms').select('*'),
        canReadPrivateDocs
          ? supabase
              .from('property_documents')
              .select('*')
              .order('created_at', { ascending: false })
          : Promise.resolve({ data: null, error: null }),
      ]);

      const mediaRows = ((!mediaRes.error && mediaRes.data) || []) as Record<string, any>[];
      mediaRows.sort(
        (a, b) =>
          Number(a.display_order ?? a.sort_order ?? 0) -
          Number(b.display_order ?? b.sort_order ?? 0)
      );
      const roomRows = ((!roomsRes.error && roomsRes.data) || []) as Record<string, any>[];
      const docRows = ((!docsRes.error && docsRes.data) || []) as Record<string, any>[];

      // Batch-sign all private bucket paths (`lodge-images`, `room-images`, `lodge-videos`, `road-media`)
      const pathsToSign: { bucket: StorageBucketName; storagePath: string }[] = [];
      for (const m of mediaRows) {
        if (m.is_private) continue;
        const parsedFromUrl = parseBucketAndPathFromStorageUrl(String(m.public_url || ''));
        const bucket = (m.storage_bucket || parsedFromUrl?.bucket) as StorageBucketName | undefined;
        const storagePath = String(m.storage_path || parsedFromUrl?.storagePath || '').trim();
        if (bucket && storagePath && bucket !== 'property-documents') {
          pathsToSign.push({ bucket, storagePath });
        }
      }
      for (const row of propsRes.data as Record<string, any>[]) {
        const parsedCover = parseBucketAndPathFromStorageUrl(String(row.cover_image_url || ''));
        if (parsedCover && parsedCover.bucket !== 'property-documents') {
          pathsToSign.push(parsedCover);
        }
        const parsedVideo = parseBucketAndPathFromStorageUrl(String(row.video_tour_url || ''));
        if (parsedVideo && parsedVideo.bucket !== 'property-documents') {
          pathsToSign.push(parsedVideo);
        }
      }
      const signedUrlMap = await createSignedMediaUrlsBatch(pathsToSign, 3600);

      const hydratedProps: PropertyListing[] = (propsRes.data as Record<string, any>[]).map(
        (row) => {
          const propId = String(row.id || row.property_id || '');
          const resolvedAgentId = String(row.agent_id || '');
          const matchedAgent = mappedAgentsMap.get(resolvedAgentId);
          const resolvedTitle = String(row.name || row.title || 'ABSU Lodge');
          const propMedia: PropertyMediaItem[] = mediaRows
            .filter((m) => String(m.property_id) === propId && !m.is_private)
            .map((m, idx) => {
              const rawPublicUrl = String(m.public_url || '').trim();
              const parsedFromUrl = parseBucketAndPathFromStorageUrl(rawPublicUrl);
              const bucket = (m.storage_bucket || parsedFromUrl?.bucket) as
                | StorageBucketName
                | undefined;
              const storagePath = String(
                m.storage_path || parsedFromUrl?.storagePath || ''
              ).trim() || undefined;
              const freshSignedUrl =
                bucket && storagePath ? signedUrlMap.get(`${bucket}::${storagePath}`) : undefined;
              const safeFallbackUrl =
                freshSignedUrl ||
                (rawPublicUrl &&
                !rawPublicUrl.startsWith('storage://') &&
                !rawPublicUrl.includes('/object/public/')
                  ? rawPublicUrl
                  : storagePath && bucket
                  ? `storage://${bucket}/${storagePath}`
                  : '');
              return {
                id: String(m.id || `med_${propId}_${idx}`),
                type: (m.media_type === 'video' ? 'video' : 'image') as 'image' | 'video',
                category: (m.media_category || 'room') as MediaCategory,
                url: safeFallbackUrl,
                storageBucket: bucket,
                storagePath,
                mimeType: m.mime_type || undefined,
                roomId: m.room_id ? String(m.room_id) : undefined,
                roomNumber: m.room_number ? String(m.room_number) : undefined,
                uploadedBy: m.uploaded_by ? String(m.uploaded_by) : undefined,
                isPrivate: false,
                isCover: Boolean(m.is_cover || m.media_category === 'exterior'),
                displayOrder: Number(m.display_order ?? m.sort_order ?? idx),
                caption: String(m.caption || m.file_name || resolvedTitle || 'Lodge Media'),
                fileName: String(m.file_name || 'media'),
                sizeBytes: Number(m.file_size_bytes || 0),
              };
            })
            .filter((m) => Boolean(m.url || m.storagePath));

            const propDocs: PropertyDocumentItem[] = docRows
              .filter((d) => String(d.property_id) === propId)
              .map((d) => ({
                id: String(d.id),
                propertyId: propId,
                agentUid: String(d.agent_uid || matchedAgent?.ownerUid || ''),
                documentType: (d.document_type || 'landlord_authorization') as PropertyDocumentType,
                storageBucket: 'property-documents',
                storagePath: String(d.storage_path || ''),
                fileName: String(d.file_name || 'document.pdf'),
                mimeType: d.mime_type || undefined,
                fileSizeBytes: Number(d.file_size_bytes || 0),
                isPrivate: true,
                verificationStatus: (d.verification_status || 'pending') as
                  | 'pending'
                  | 'verified'
                  | 'rejected',
                createdAt: String(d.created_at || new Date().toISOString()),
              }));

            const resolvedAccommodationType =
              String(row.accommodation_type || row.category || 'Self Contain').trim() ||
              'Self Contain';

            const propRooms: RoomUnit[] = roomRows
              .filter((r) => String(r.property_id) === propId)
              .map((r) => {
                const rmId = String(r.room_id || r.id);
                return {
                  roomId: rmId,
                  propertyId: propId,
                  roomNumber: String(r.room_number || 'Room 101'),
                  roomType: (r.room_type || resolvedAccommodationType) as PropertyCategory,
                  floorLabel: String(r.floor_label || 'Ground Floor'),
                  yearlyRentKobo: Number(r.yearly_rent_kobo || row.yearly_rent_kobo || 15000000),
                  status: (r.status || 'Available') as RoomStatus,
                  media: propMedia.filter((m) => m.roomId === rmId),
                  amenities: Array.isArray(r.amenities) ? r.amenities : [],
                  updatedAt: String(r.updated_at || row.created_at || new Date().toISOString()),
                };
              });

            const parsedCover = parseBucketAndPathFromStorageUrl(String(row.cover_image_url || ''));
            const signedRowCover = parsedCover
              ? signedUrlMap.get(`${parsedCover.bucket}::${parsedCover.storagePath}`)
              : undefined;
            const firstEntranceImage = propMedia.find(
              (m) => m.type === 'image' && m.category === 'exterior'
            );
            const firstAnyImage = propMedia.find((m) => m.type === 'image');
            const firstImage =
              firstEntranceImage?.url ||
              firstAnyImage?.url ||
              signedRowCover ||
              (row.cover_image_url && !String(row.cover_image_url).includes('/object/public/')
                ? String(row.cover_image_url)
                : '') ||
              '';

            const parsedVideo = parseBucketAndPathFromStorageUrl(String(row.video_tour_url || ''));
            const signedRowVideo = parsedVideo
              ? signedUrlMap.get(`${parsedVideo.bucket}::${parsedVideo.storagePath}`)
              : undefined;
            const firstPropVideo = propMedia.find(
              (m) => m.type === 'video' && m.category !== 'road'
            );
            const firstVideo =
              firstPropVideo?.url ||
              signedRowVideo ||
              (row.video_tour_url && !String(row.video_tour_url).includes('/object/public/')
                ? String(row.video_tour_url)
                : undefined);

            const rawLat = row.map_lat ?? row.latitude;
            const rawLng = row.map_lng ?? row.longitude;
            const parsedLat = rawLat !== null && rawLat !== undefined ? Number(rawLat) : NaN;
            const parsedLng = rawLng !== null && rawLng !== undefined ? Number(rawLng) : NaN;
            const coordsValid = isValidCoordinate({ lat: parsedLat, lng: parsedLng });
            const resolvedCoords = coordsValid
              ? { lat: parsedLat, lng: parsedLng }
              : { lat: 0, lng: 0 };
            const pinVerified = Boolean(row.entrance_verified) && coordsValid;
            const normalizedStatuses = normalizeDbPropertyStatuses({
              verificationStatus: row.verification_status,
              lodgeStatus: row.lodge_status,
              availabilityStatus: row.availability_status,
            });
            const resolvedArea = resolveValidAreaLabel(row.area || row.location_area);
            const resolvedAddress = String(
              row.address || row.precise_address || row.area || row.location_area || 'Uturu'
            );
            const resolvedAgentUid = String(matchedAgent?.ownerUid || row.agent_uid || '');
            const resolvedAgentName = String(
              matchedAgent?.fullName || row.agent_name || 'ABSU Agent'
            );

            return {
              propertyId: propId,
              landlordId: row.landlord_id ? String(row.landlord_id) : undefined,
              agentUid: resolvedAgentUid,
              agentId: resolvedAgentId,
              agentName: resolvedAgentName,
              title: resolvedTitle,
              category: resolvedAccommodationType,
              accommodationType: resolvedAccommodationType,
              locationArea: resolvedArea,
              preciseAddress: resolvedAddress,
              coordinates: resolvedCoords,
              entranceVerified: pinVerified,
              startingLandmark: row.starting_landmark || settings.absuMainGateLabel,
              distanceFromGateKm: row.distance_from_gate_km ? Number(row.distance_from_gate_km) : undefined,
              estimatedWalkMins: row.estimated_walk_mins ? Number(row.estimated_walk_mins) : undefined,
              estimatedDriveMins: row.estimated_drive_mins ? Number(row.estimated_drive_mins) : undefined,
              mapsVerificationStatus: pinVerified ? 'Verified Pin' : 'Pending Pin Audit',
              yearlyRentKobo: Number(row.yearly_rent_kobo || 15000000),
              agentCommissionKobo: Number(
                row.agent_commission_kobo ?? row.agent_fee_kobo ?? Math.round(Number(row.yearly_rent_kobo || 15000000) * 0.1)
              ),
              inspectionFeeKobo: Number(row.inspection_fee_kobo ?? 0),
              availableRooms: Number(
                row.available_rooms ?? propRooms.filter((r) => r.status === 'Available').length
              ),
              rooms: propRooms,
              availabilityStatus: normalizedStatuses.availabilityStatus,
              lodgeStatus: normalizedStatuses.lodgeStatus,
              verificationStatus: normalizedStatuses.verificationStatus,
              rejectionReason: row.rejection_reason || undefined,
              flaggedSuspiciousReason: row.flagged_suspicious_reason || undefined,
              landlordVerified: Boolean(row.landlord_verified),
              featured: Boolean(row.featured),
              coverImageUrl: String(firstImage),
              media: propMedia,
              roadMedia: propMedia.filter((m) => m.category === 'road'),
              propertyDocuments: canReadPrivateDocs ? propDocs : undefined,
              videoTourUrl: firstVideo || undefined,
              description: String(row.description || ''),
              amenities: Array.isArray(row.amenities) ? row.amenities : [],
              electricityInfo: row.electricity_info || undefined,
              waterInfo: row.water_info || undefined,
              securityInfo: row.security_info || undefined,
              landlordName: String(row.landlord_name || ''),
              landlordPhone: String(row.landlord_phone || ''),
              caretakerName: String(row.caretaker_name || ''),
              caretakerPhone: String(row.caretaker_phone || ''),
              landlordAuthorizationDoc: row.landlord_authorization_doc
                ? String(row.landlord_authorization_doc)
                : undefined,
              lastConfirmedAt: String(row.updated_at || row.last_confirmed_at || row.created_at || new Date().toISOString()),
              createdAt: String(row.created_at || new Date().toISOString()),
            };
          }
        );

        setProperties((prev) => {
          const remoteIds = new Set(hydratedProps.map((hp) => hp.propertyId));
          return [...hydratedProps, ...prev.filter((p) => !remoteIds.has(p.propertyId))];
        });

      await refreshPoliciesInternal(activeUser || null);
    } catch {
      // Non-fatal fallback: keep local marketplace state responsive when tables are empty/migrating
    }
  };

  const refreshPoliciesInternal = async (activeUser: UserProfile | null) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setIsLoadingPolicies(true);
    try {
      const [{ data: docsData, error: docsErr }, { data: versData, error: versErr }] =
        await Promise.all([
          supabase.from('policy_documents').select('*').order('display_order', { ascending: true }),
          supabase.from('policy_versions').select('*').order('created_at', { ascending: false }),
        ]);

      if (!docsErr && !versErr && Array.isArray(docsData) && docsData.length > 0) {
        const mappedDocs: PolicyDocumentRecord[] = (docsData as Record<string, any>[]).map((d) => ({
          policyId: String(d.id),
          slug: String(d.slug),
          documentNumber: Number(d.document_number || 1),
          title: String(d.title),
          category: d.category as PolicyDocumentRecord['category'],
          summary: String(d.summary || ''),
          audienceRoles: Array.isArray(d.audience_roles) ? d.audience_roles : ['public'],
          governanceOwner: (d.governance_owner || 'tech_admin') as PolicyDocumentRecord['governanceOwner'],
          isInternalGovernance: Boolean(d.is_internal_governance),
          containsInternalSplit: Boolean(d.contains_internal_split),
          isMandatorySignup: Boolean(d.is_mandatory_signup),
          isMandatoryOnboarding: Boolean(d.is_mandatory_onboarding),
          isMandatoryBooking: Boolean(d.is_mandatory_booking),
          isMandatoryListing: Boolean(d.is_mandatory_listing),
          hasPendingDecisions: Boolean(d.has_pending_decisions),
          pendingDecisionNotes: d.pending_decision_notes ? String(d.pending_decision_notes) : undefined,
          displayOrder: Number(d.display_order || 1),
          isActive: d.is_active !== false,
          createdAt: String(d.created_at || new Date().toISOString()),
          updatedAt: String(d.updated_at || new Date().toISOString()),
        }));

        const mappedVers: PolicyVersionRecord[] = ((versData || []) as Record<string, any>[]).map(
          (v) => ({
            versionId: String(v.id),
            policyId: String(v.policy_id),
            versionNumber: String(v.version_number || '1.0.0'),
            status: v.status as PolicyVersionRecord['status'],
            effectiveDate: String(v.effective_date || '').slice(0, 10),
            lastUpdated: String(v.last_updated || '').slice(0, 10),
            changeSummary: String(v.change_summary || ''),
            requiresReacceptance: Boolean(v.requires_reacceptance),
            sections: Array.isArray(v.sections) ? v.sections : [],
            createdByUid: v.created_by ? String(v.created_by) : null,
            createdByName: String(v.created_by_name || 'System'),
            publishedByUid: v.published_by ? String(v.published_by) : null,
            publishedByName: v.published_by_name ? String(v.published_by_name) : undefined,
            publishedAt: v.published_at ? String(v.published_at) : null,
            retiredAt: v.retired_at ? String(v.retired_at) : null,
            createdAt: String(v.created_at || new Date().toISOString()),
          })
        );

        const combined: PolicyWithVersions[] = mappedDocs.map((doc) => {
          const versions = mappedVers.filter((v) => v.policyId === doc.policyId);
          return {
            document: doc,
            versions,
            publishedVersion: versions.find((v) => v.status === 'published') || null,
            draftVersion: versions.find((v) => v.status === 'draft') || null,
          };
        });
        setPolicies(combined);
      }

      if (activeUser && !activeUser.isDemo) {
        const { data: accData } = await supabase
          .from('policy_acceptances')
          .select('*')
          .eq('user_id', activeUser.uid)
          .order('accepted_at', { ascending: false });
        if (Array.isArray(accData)) {
          setMyPolicyAcceptances(
            (accData as Record<string, any>[]).map((a) => ({
              acceptanceId: String(a.id),
              userId: a.user_id ? String(a.user_id) : null,
              userEmailSnapshot: String(a.user_email_snapshot || ''),
              userNameSnapshot: a.user_name_snapshot ? String(a.user_name_snapshot) : undefined,
              userRole: (a.user_role || activeUser.role) as UserRole,
              policyId: String(a.policy_id),
              policySlug: String(a.policy_slug),
              policyTitle: String(a.policy_title),
              policyVersionId: String(a.policy_version_id),
              versionNumber: String(a.version_number),
              acceptanceContext: a.acceptance_context as AcceptanceContext,
              relatedEntityId: a.related_entity_id ? String(a.related_entity_id) : null,
              acceptedAt: String(a.accepted_at),
            }))
          );
        }

        if (isAnyAdminRole(activeUser.role)) {
          const adminRes = await invokeSupabaseEdgeFunction<{
            ok: boolean;
            acceptances?: Record<string, any>[];
            auditLogs?: Record<string, any>[];
          }>('manage-policies', { action: 'list' });
          if (adminRes.ok && adminRes.data?.ok) {
            if (Array.isArray(adminRes.data.acceptances)) {
              setPolicyAcceptancesAll(
                adminRes.data.acceptances.map((a) => ({
                  acceptanceId: String(a.id || `${a.policy_version_id}_${a.accepted_at}`),
                  userId: a.user_id ? String(a.user_id) : null,
                  userEmailSnapshot: String(a.user_email_snapshot || ''),
                  userRole: (a.user_role || 'student') as UserRole,
                  policyId: String(a.policy_id),
                  policySlug: String(a.policy_slug || ''),
                  policyTitle: String(a.policy_title || ''),
                  policyVersionId: String(a.policy_version_id),
                  versionNumber: String(a.version_number || ''),
                  acceptanceContext: (a.acceptance_context || 'policy_reacceptance') as AcceptanceContext,
                  acceptedAt: String(a.accepted_at),
                }))
              );
            }
            if (Array.isArray(adminRes.data.auditLogs)) {
              setPolicyAuditLogs(
                adminRes.data.auditLogs.map((l) => ({
                  auditId: String(l.id),
                  policyId: String(l.policy_id),
                  policySlug: String(l.policy_slug),
                  versionId: l.version_id ? String(l.version_id) : null,
                  versionNumber: l.version_number ? String(l.version_number) : null,
                  actorId: l.actor_id ? String(l.actor_id) : null,
                  actorName: String(l.actor_name),
                  actorRole: (l.actor_role || 'system') as PolicyAuditEntry['actorRole'],
                  action: l.action as PolicyAuditEntry['action'],
                  details: String(l.details),
                  createdAt: String(l.created_at),
                }))
              );
            }
          }
        }
      }
    } catch {
      // Non-fatal fallback to seeded policies
    } finally {
      setIsLoadingPolicies(false);
    }
  };

  const refreshPolicies = async () => {
    await refreshPoliciesInternal(currentUserRef.current);
  };

  const retryDataSync = async () => {
    setIsLoadingData(true);
    setDataError(null);
    const res = await testSupabaseConnection();
    setSupabaseConnected(res.connected);
    if (!res.connected && supabaseConfigured) {
      setDataError(res.error || 'Unable to reach Supabase backend.');
    } else if (res.connected) {
      await hydrateFromSupabase(currentUser);
    }
    setIsLoadingData(false);
  };

  const setActivePage = (page: ActivePage) => {
    setActivePageState(page);
  };

  const openPoliciesPage = (slug?: string) => {
    setHomeScrollRequest(null);
    setPolicyFocusSlug(slug || null);
    setActivePageState('policies');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  };

  const setStudentSection = (section: StudentSection) => {
    setStudentSectionState(section);
  };

  const setAgentSection = (section: AgentSection) => {
    setAgentSectionState(section);
    setAgentSectionResetTick((t) => t + 1);
  };

  const setSugSection = (section: SugSection) => {
    setSugSectionState(section);
  };

  const setTechSection = (section: TechSection) => {
    setTechSectionState(section);
  };

  const clearHomeScrollRequest = () => {
    setHomeScrollRequest(null);
  };

  const navigateToHomeSection = (sectionId?: string) => {
    setActivePageState('home');
    if (sectionId) {
      setHomeScrollRequest((prev) => ({
        sectionId,
        tick: (prev?.tick ?? 0) + 1,
      }));
    } else {
      setHomeScrollRequest(null);
      if (typeof window !== 'undefined') {
        if (window.location.hash) {
          window.history.replaceState(
            {},
            '',
            `${window.location.pathname}${window.location.search}`
          );
        }
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      }
    }
  };

  const navigateToDashboardSection = (
    page: 'student-dashboard' | 'agent-dashboard' | 'sug-dashboard' | 'tech-dashboard',
    section: string
  ) => {
    setHomeScrollRequest(null);
    if (page === 'student-dashboard') {
      setStudentSectionState(section as StudentSection);
    } else if (page === 'agent-dashboard') {
      setAgentSectionState(section as AgentSection);
      setAgentSectionResetTick((t) => t + 1);
    } else if (page === 'sug-dashboard') {
      setSugSectionState(section as SugSection);
    } else if (page === 'tech-dashboard') {
      setTechSectionState(section as TechSection);
    }
    setActivePageState(page);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  };

  useEffect(() => {
    navStateRef.current = {
      activePage,
      studentSection,
      agentSection,
      sugSection,
      techSection,
      selectedPropertyId,
    };
    if (typeof window === 'undefined') return;
    if (authCallbackState === 'processing') return;
    if (skipNextHistoryPushRef.current) {
      skipNextHistoryPushRef.current = false;
      return;
    }
    const nextSearch = buildDashboardSearch(window.location.search, {
      page: activePage,
      studentSection,
      agentSection,
      sugSection,
      techSection,
      selectedPropertyId,
    });
    if (nextSearch !== window.location.search) {
      const currentHash = window.location.hash;
      const isAuthHash =
        currentHash.includes('access_token=') ||
        currentHash.includes('error_code=') ||
        currentHash.includes('type=');
      const nextUrl = `${window.location.pathname}${nextSearch}${isAuthHash ? currentHash : ''}`;
      window.history.pushState({}, '', nextUrl);
    }
  }, [activePage, studentSection, agentSection, sugSection, techSection, selectedPropertyId, authCallbackState]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const parsed = parseDashboardUrlState(window.location.search);
      const prev = navStateRef.current;
      const nextPropId = parsed.propertyId || prev.selectedPropertyId;
      const willDepsChange =
        parsed.page !== prev.activePage ||
        parsed.studentSection !== prev.studentSection ||
        parsed.agentSection !== prev.agentSection ||
        parsed.sugSection !== prev.sugSection ||
        parsed.techSection !== prev.techSection ||
        nextPropId !== prev.selectedPropertyId;

      if (willDepsChange) {
        skipNextHistoryPushRef.current = true;
      }
      setHomeScrollRequest(null);
      setActivePageState(parsed.page);
      setStudentSectionState(parsed.studentSection);
      setAgentSectionState(parsed.agentSection);
      setSugSectionState(parsed.sugSection);
      setTechSectionState(parsed.techSection);
      if (parsed.propertyId) {
        setSelectedPropertyId(parsed.propertyId);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const routeToDashboardForRole = (role: UserRole) => {
    if (role === 'tech_admin' || role === 'tech_manager' || role === 'super_admin') {
      setActivePage('tech-dashboard');
      return;
    }
    if (role === 'sug_president' || role === 'sug_admin') {
      setActivePage('sug-dashboard');
      return;
    }
    if (role === 'agent') {
      setActivePage('agent-dashboard');
      return;
    }
    setActivePage('student-dashboard');
  };

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      if (IS_PRODUCTION_BUILD) {
        const diag = getSupabaseDiagnostics();
        const missingList = diag.missingVars.length
          ? diag.missingVars.join(', ')
          : 'VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY';
        const prodConfigErr = `Production Supabase configuration error: missing or invalid ${missingList}. Configure both variables in Vercel Project Settings -> Environment Variables and redeploy.`;
        setAuthError(prodConfigErr);
        setDataError(prodConfigErr);
        const parsedOnEntry = parseAuthCallbackFromUrl();
        if (
          parsedOnEntry.hasSessionExchangeParams ||
          parsedOnEntry.flow === 'agent-invite' ||
          parsedOnEntry.flow === 'admin-invite' ||
          parsedOnEntry.flow === 'recovery'
        ) {
          setActiveAuthFlow('link-error');
          setAuthCallbackState('error');
          setAuthLinkError(prodConfigErr);
          patchAuthDiagnostics({
            processingStatus: 'failed',
            passwordSetupState: 'error',
            lastError: prodConfigErr,
          });
        }
      }
      setAuthReady(true);
      return;
    }

    let isMounted = true;
    const unsubRealtime = subscribeMarketplaceRealtime((table) => {
      setRealtimeConnected(true);
      if (table === 'bookings' || table === 'properties') {
        testSupabaseConnection().then((r) => setSupabaseConnected(r.connected));
      }
      if (
        (table === 'support_tickets' || table === 'support_messages' || table === 'notifications') &&
        currentUserRef.current
      ) {
        if (table === 'notifications' && !currentUserRef.current.isDemo) {
          void hydrateFromSupabase(currentUserRef.current);
        }
        if (table === 'support_tickets' || table === 'support_messages') {
          void refreshSupportTickets();
        }
      }
    });

    const syncAuthenticatedUser = async (
      event: string,
      session: {
        user: {
          id: string;
          email?: string;
          user_metadata?: Record<string, unknown>;
          created_at?: string;
        };
      } | null,
      callbackMeta?: Pick<AuthCallbackProcessResult, 'flow' | 'exchangedFromCallback'>
    ) => {
      const parsedUrl = parseAuthCallbackFromUrl();
      if (parsedUrl.flow === 'link-error') {
        setActiveAuthFlow('link-error');
        setAuthLinkError(parsedUrl.errorDescription || 'This link has expired or is invalid.');
        setAuthCallbackState('invalid');
        patchAuthDiagnostics({
          processingStatus: 'failed',
          passwordSetupState: 'invalid_link',
          lastError: parsedUrl.errorDescription || 'This link has expired or is invalid.',
        });
      }

      const sbUser = session?.user;
      if (!sbUser) {
        if (event === 'SIGNED_OUT') {
          setCurrentUser((prev) => (prev?.isDemo ? prev : null));
          setAdminInvitations([]);
          setBootstrappedAdmins([]);
          setAuthError(null);
          setAuthCallbackState('idle');
          patchAuthDiagnostics({
            sessionFound: false,
            authenticatedUserId: null,
            serverRole: null,
            pendingInvitationStatus: 'not_checked',
            passwordSetupState: 'idle',
            lastError: undefined,
          });
          if (navStateRef.current.activePage.endsWith('-dashboard')) {
            setActivePage('home');
          }
        }
        if (isMounted) setAuthReady(true);
        return;
      }

      const syncKey = sbUser.id;
      if (inFlightSessionSyncRef.current?.key === syncKey) {
        await inFlightSessionSyncRef.current.promise;
        return;
      }

      const runSync = async () => {
        const [identity, profileRow] = await Promise.all([
          fetchServerControlledAuthIdentity(sbUser.id),
          fetchUserProfileRow(sbUser.id),
        ]);

        if (!isMounted) return;

        if (!identity.ok || !identity.role) {
          const errMessage =
            identity.error ||
            'Unable to verify your ABSU LodgeSafe account role. Please sign in again.';
          console.error('[ABSU Auth] Blocking session activation because role resolution failed:', {
            userId: sbUser.id,
            event,
            error: errMessage,
          });
          setCurrentUser(null);
          setAuthError(errMessage);
          setAuthCallbackState('error');
          patchAuthDiagnostics({
            sessionFound: true,
            authenticatedUserId: sbUser.id,
            serverRole: null,
            passwordSetupState: 'error',
            lastError: errMessage,
          });
          setAuthReady(true);
          showToast('error', errMessage);
          return;
        }

        if (!identity.isActive || profileRow?.isActive === false) {
          await supabase.auth.signOut();
          if (!isMounted) return;
          const disabledMsg =
            identity.error ||
            'Your ABSU LodgeSafe account has been disabled by Platform Administration.';
          setCurrentUser(null);
          setAdminInvitations([]);
          setBootstrappedAdmins([]);
          setAuthError(disabledMsg);
          setAuthCallbackState('invalid');
          patchAuthDiagnostics({
            sessionFound: false,
            authenticatedUserId: sbUser.id,
            serverRole: identity.role,
            passwordSetupState: 'invalid_link',
            lastError: disabledMsg,
          });
          if (navStateRef.current.activePage.endsWith('-dashboard')) {
            setActivePage('home');
          }
          setAuthReady(true);
          showToast('error', disabledMsg);
          return;
        }

        const authoritativeRole = identity.role;
        const resolvedWhatsapp =
          profileRow?.whatsappNumber ||
          (sbUser.user_metadata?.whatsapp_number as string) ||
          (sbUser.user_metadata?.phone as string) ||
          '';
        const resolvedFullName =
          profileRow?.fullName ||
          (sbUser.user_metadata?.full_name as string) ||
          sbUser.email?.split('@')[0] ||
          'ABSU Member';

        if (authoritativeRole === 'student' && sbUser.email) {
          const syncRes = await ensureUserProfileAndRole({
            userId: sbUser.id,
            email: sbUser.email,
            fullName: resolvedFullName,
            whatsappNumber: resolvedWhatsapp,
          });
          if (!isMounted) return;
          setProfileSyncWarning(
            syncRes.ok
              ? null
              : 'Profile details are syncing. Click Retry Profile Sync if your WhatsApp number is missing.'
          );
        } else {
          setProfileSyncWarning(null);
        }

        const hydratedUser: UserProfile = {
          uid: sbUser.id,
          fullName: resolvedFullName,
          email: sbUser.email || profileRow?.email || '',
          phone: resolvedWhatsapp,
          whatsappNumber: resolvedWhatsapp,
          role: authoritativeRole,
          officeTitle: identity.officeTitle || profileRow?.officeTitle,
          isActive: true,
          matricNumber: (sbUser.user_metadata?.matric_number as string) || undefined,
          department: (sbUser.user_metadata?.department as string) || undefined,
          faculty: (sbUser.user_metadata?.faculty as string) || 'ABSU Uturu',
          isDemo: false,
          createdAt: sbUser.created_at || new Date().toISOString(),
        };

        try {
          window.sessionStorage.removeItem(SANDBOX_DEMO_ROLE_KEY);
        } catch {
          // Ignore storage errors
        }
        setAuthError(null);
        setCurrentUser(hydratedUser);
        const pendingPolicyIds = Array.isArray(sbUser.user_metadata?.pending_policy_acceptances)
          ? (sbUser.user_metadata.pending_policy_acceptances as unknown[])
              .map((v) => String(v || '').trim())
              .filter(Boolean)
          : [];
        if (pendingPolicyIds.length > 0) {
          void invokeSupabaseEdgeFunction('accept-policy', {
            policyVersionIds: pendingPolicyIds,
            acceptanceContext: 'student_signup',
          }).then(async (res) => {
            if (res.ok) {
              await supabase.auth
                .updateUser({
                  data: { ...(sbUser.user_metadata || {}), pending_policy_acceptances: [] },
                })
                .catch(() => null);
              void refreshPoliciesInternal(hydratedUser);
            }
          });
        }
        void hydrateFromSupabase(hydratedUser);

        const inviteLookup = await fetchPendingInvitationStatus({
          userId: sbUser.id,
          email: hydratedUser.email,
          role: authoritativeRole,
        });
        if (!isMounted) return;

        const baseUrlFlow = callbackMeta?.flow ?? parsedUrl.flow;
        const effectiveUrlFlow = event === 'PASSWORD_RECOVERY' ? 'recovery' : baseUrlFlow;
        const invitePending = Boolean(sbUser.user_metadata?.invite_setup_pending);
        const passwordSetupCompleted = Boolean(sbUser.user_metadata?.password_setup_completed);

        const flowResolution = resolveAuthoritativeInviteFlow({
          urlFlow: effectiveUrlFlow,
          serverRole: authoritativeRole,
          inviteSetupPendingMetadata: invitePending,
          passwordSetupCompletedMetadata: passwordSetupCompleted,
          agentInvitationStatus: inviteLookup.agentInvitationStatus,
          adminInvitationStatus: inviteLookup.adminInvitationStatus,
          exchangedFromCallback: callbackMeta?.exchangedFromCallback,
        });

        console.info('[ABSU Auth Diagnostics] flow_resolved', {
          authenticatedUserId: sbUser.id,
          serverRole: authoritativeRole,
          pendingInvitationStatus: inviteLookup.lookupStatus,
          resolvedFlow: flowResolution.flow,
          alreadyActivated: Boolean(flowResolution.alreadyActivated),
          urlFlow: effectiveUrlFlow,
          event,
        });

        if (flowResolution.flow === 'recovery') {
          setActiveAuthFlow('recovery');
          setAuthLinkError(null);
          setAuthCallbackState('ready');
          patchAuthDiagnostics({
            sessionFound: true,
            authenticatedUserId: sbUser.id,
            serverRole: authoritativeRole,
            pendingInvitationStatus: inviteLookup.lookupStatus,
            passwordSetupState: 'ready_for_setup',
            lastError: undefined,
          });
        } else if (flowResolution.flow === 'admin-invite') {
          setActiveAuthFlow('admin-invite');
          setAuthLinkError(null);
          setAuthCallbackState('ready');
          patchAuthDiagnostics({
            sessionFound: true,
            authenticatedUserId: sbUser.id,
            serverRole: authoritativeRole,
            pendingInvitationStatus: inviteLookup.lookupStatus,
            passwordSetupState: 'ready_for_setup',
            lastError: undefined,
          });
        } else if (flowResolution.flow === 'agent-invite') {
          setActiveAuthFlow('agent-invite');
          setAuthLinkError(null);
          setAuthCallbackState('ready');
          patchAuthDiagnostics({
            sessionFound: true,
            authenticatedUserId: sbUser.id,
            serverRole: authoritativeRole,
            pendingInvitationStatus: inviteLookup.lookupStatus,
            passwordSetupState: 'ready_for_setup',
            lastError: undefined,
          });
        } else if (flowResolution.flow === 'link-error') {
          const linkErrMsg =
            flowResolution.error ||
            'Unable to verify this Supabase invitation session. Please request a fresh invitation link.';
          setActiveAuthFlow('link-error');
          setAuthLinkError(linkErrMsg);
          setAuthCallbackState('invalid');
          patchAuthDiagnostics({
            sessionFound: true,
            authenticatedUserId: sbUser.id,
            serverRole: authoritativeRole,
            pendingInvitationStatus: inviteLookup.lookupStatus,
            passwordSetupState: 'invalid_link',
            lastError: linkErrMsg,
          });
        } else if (flowResolution.alreadyActivated) {
          const inviteFlow: AuthFlowType =
            isSugAdminRole(authoritativeRole) || isSuperAdminRole(authoritativeRole)
              ? 'admin-invite'
              : 'agent-invite';
          setActiveAuthFlow(inviteFlow);
          setAuthLinkError(null);
          setAuthCallbackState('ready');
          patchAuthDiagnostics({
            sessionFound: true,
            authenticatedUserId: sbUser.id,
            serverRole: authoritativeRole,
            pendingInvitationStatus: 'found_accepted',
            passwordSetupState: 'already_accepted',
            lastError: undefined,
          });
        } else if (flowResolution.flow === 'student-verify') {
          setAuthCallbackState('ready');
          setPendingVerificationEmail(null);
          patchAuthDiagnostics({
            sessionFound: true,
            authenticatedUserId: sbUser.id,
            serverRole: authoritativeRole,
            pendingInvitationStatus: inviteLookup.lookupStatus,
            passwordSetupState: 'completed',
            lastError: undefined,
          });
          routeToDashboardForRole(authoritativeRole);
          clearAuthFlow();
          showToast('success', 'Email verified! Welcome to your ABSU Student Dashboard.');
        } else {
          setAuthCallbackState('ready');
          patchAuthDiagnostics({
            sessionFound: true,
            authenticatedUserId: sbUser.id,
            serverRole: authoritativeRole,
            pendingInvitationStatus: inviteLookup.lookupStatus,
            passwordSetupState: 'idle',
            lastError: undefined,
          });
          if (event === 'SIGNED_IN') {
            setPendingVerificationEmail(null);
            routeToDashboardForRole(authoritativeRole);
          } else if (event === 'INITIAL_SESSION') {
            const currentPage = navStateRef.current.activePage;
            const expectedDashboard = getDashboardPageForRole(authoritativeRole);
            if (currentPage.endsWith('-dashboard') && currentPage !== expectedDashboard) {
              routeToDashboardForRole(authoritativeRole);
            }
          }
        }

        setAuthReady(true);
      };

      const syncPromise = runSync().finally(() => {
        if (inFlightSessionSyncRef.current?.key === syncKey) {
          inFlightSessionSyncRef.current = null;
        }
      });
      inFlightSessionSyncRef.current = { key: syncKey, promise: syncPromise };
      await syncPromise;
    };

    const initializeAuthAndData = async () => {
      authInitInProgressRef.current = true;
      setIsLoadingData(true);
      setDataError(null);

      try {
        const parsedOnEntry = parseAuthCallbackFromUrl();
        const hasPendingAuthWork = Boolean(
          parsedOnEntry.hasSessionExchangeParams ||
            parsedOnEntry.flow === 'agent-invite' ||
            parsedOnEntry.flow === 'admin-invite' ||
            parsedOnEntry.flow === 'recovery' ||
            parsedOnEntry.flow === 'student-verify'
        );

        if (hasPendingAuthWork) {
          setAuthCallbackState('processing');
        }

        // Process Supabase callback FIRST in isolation (no competing getSession calls)
        // so navigator.locks and PKCE/implicit token exchange never race.
        const callbackResult = await processSupabaseAuthCallback(supabase);
        if (!isMounted) return;

        patchAuthDiagnostics({
          callbackDetected: callbackResult.callbackDetected,
          callbackType: callbackResult.callbackType,
          urlFlowParam: callbackResult.flow,
          processingStatus:
            callbackResult.state === 'invalid' || callbackResult.state === 'error'
              ? 'failed'
              : callbackResult.callbackDetected || callbackResult.session
              ? 'succeeded'
              : 'idle',
          sessionFound: Boolean(callbackResult.session),
          authenticatedUserId: callbackResult.user?.id || null,
          lastError: callbackResult.error,
        });

        let connected = Boolean(callbackResult.session && callbackResult.user);
        let connError: string | undefined;
        if (!connected) {
          const connRes = await testSupabaseConnection();
          if (!isMounted) return;
          connected = connRes.connected;
          connError = connRes.error;
        }

        setSupabaseConnected(connected);
        if (!connected && supabaseConfigured) {
          setDataError(connError || 'Unable to reach Supabase backend.');
        }

        if (callbackResult.state === 'invalid' || callbackResult.state === 'error') {
          setAuthCallbackState(callbackResult.state);
          patchAuthDiagnostics({
            passwordSetupState: callbackResult.state === 'invalid' ? 'invalid_link' : 'error',
            lastError: callbackResult.error,
          });
          if (
            callbackResult.flow === 'link-error' ||
            callbackResult.intendedFlow === 'agent-invite' ||
            callbackResult.intendedFlow === 'admin-invite' ||
            callbackResult.intendedFlow === 'recovery'
          ) {
            setActiveAuthFlow('link-error');
            setAuthLinkError(
              callbackResult.error ||
                'Your Supabase invitation or recovery link is invalid or has expired. Please ask an administrator to resend your invitation.'
            );
          } else if (callbackResult.error) {
            setAuthError(callbackResult.error);
          }
          if (connected) {
            await hydrateFromSupabase(null);
          }
          if (isMounted) {
            setAuthReady(true);
            setIsLoadingData(false);
          }
          return;
        }

        if (callbackResult.session && callbackResult.user) {
          await syncAuthenticatedUser('INITIAL_SESSION', callbackResult.session as any, {
            flow: callbackResult.flow,
            exchangedFromCallback: callbackResult.exchangedFromCallback,
          });
        } else {
          setAuthCallbackState('idle');
          if (connected) {
            await hydrateFromSupabase(null);
          }
          if (isMounted) setAuthReady(true);
        }
        if (isMounted) setIsLoadingData(false);
      } finally {
        authInitInProgressRef.current = false;
      }
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') {
        // Initial session restoration is explicitly awaited via initializeAuthAndData()
        return;
      }
      if (
        (authInitInProgressRef.current ||
          manualSignInPendingRef.current ||
          onboardingInFlightRef.current) &&
        event !== 'SIGNED_OUT' &&
        event !== 'PASSWORD_RECOVERY'
      ) {
        return;
      }
      void syncAuthenticatedUser(event, session as any);
    });

    retryAuthInitRef.current = initializeAuthAndData;
    void initializeAuthAndData();

    return () => {
      isMounted = false;
      retryAuthInitRef.current = null;
      subscription.unsubscribe();
      unsubRealtime();
    };
  }, []);

  const retryAuthCallbackVerification = async () => {
    resetAuthCallbackCache();
    setAuthCallbackState('processing');
    setAuthLinkError(null);
    patchAuthDiagnostics({
      processingStatus: 'started',
      passwordSetupState: 'verifying',
      lastError: undefined,
    });
    if (retryAuthInitRef.current) {
      await retryAuthInitRef.current();
    } else {
      const conn = await testSupabaseConnection();
      setSupabaseConnected(conn.connected);
      if (!conn.connected) {
        setAuthCallbackState('error');
        setAuthLinkError(conn.error || 'Unable to connect to Supabase.');
        patchAuthDiagnostics({
          processingStatus: 'failed',
          passwordSetupState: 'error',
          lastError: conn.error || 'Unable to connect to Supabase.',
        });
      }
      setAuthReady(true);
    }
  };

  const completeOnboardingSuccessRedirect = () => {
    const activeUser = currentUserRef.current;
    clearAuthFlow();
    if (activeUser) {
      routeToDashboardForRole(activeUser.role);
    } else {
      setActivePage('home');
    }
  };

  const requestExpiredInviteResend = async (
    email: string,
    note?: string
  ): Promise<{ ok: boolean; error?: string; ticketNumber?: string }> => {
    const check = validateEmailAddress(email);
    if (!check.valid) {
      return { ok: false, error: check.error || 'Enter the email address that received the invitation.' };
    }
    const res = await createHumanSupportTicket({
      subject: `Resend Expired Invitation — ${check.normalized}`,
      question:
        `An invited account (${check.normalized}) attempted to open an expired invitation link and is requesting an administrator resend.` +
        (note?.trim() ? `\n\nNote: ${note.trim()}` : ''),
      category: 'Agent Onboarding & KYC',
      guestEmail: check.normalized,
      guestName: currentUserRef.current?.fullName || check.normalized,
    });
    if (!res.ok) {
      return {
        ok: false,
        error:
          res.error ||
          'Direct automatic resend request could not be queued while signed out. Contact your ABSU SUG Admin or Platform Technician directly with this email address.',
      };
    }
    return { ok: true, ticketNumber: res.ticket?.ticketNumber };
  };

  // Background check every 15s to auto-release expired 30-min room reservation locks
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nowMs = Date.now();
      const nowIso = new Date().toISOString();
      setReservations((prev) => {
        const expiredIds: string[] = [];
        const expiredRoomIds = new Set<string>();
        const next = prev.map((r) => {
          if (
            r.status === 'active' &&
            !r.lockPausedForVerification &&
            new Date(r.expiresAt).getTime() <= nowMs
          ) {
            expiredIds.push(r.reservationId);
            expiredRoomIds.add(r.roomId);
            return { ...r, status: 'expired' as const, updatedAt: nowIso };
          }
          return r;
        });

        if (expiredRoomIds.size > 0) {
          setProperties((propsPrev) =>
            propsPrev.map((p) => {
              if (!p.rooms.some((rm) => expiredRoomIds.has(rm.roomId))) return p;
              const nextRooms = p.rooms.map((rm) =>
                expiredRoomIds.has(rm.roomId) && rm.status === 'Reserved'
                  ? { ...rm, status: 'Available' as RoomStatus, updatedAt: nowIso }
                  : rm
              );
              return syncPropertyRoomSummary(p, nextRooms);
            })
          );
          setActiveReservation((curr) =>
            curr && expiredIds.includes(curr.reservationId) ? null : curr
          );
        }

        return expiredIds.length > 0 ? next : prev;
      });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const appendAudit = (
    action: string,
    targetType: AuditLogEntry['targetType'],
    targetId: string,
    summary: string,
    actor?: UserProfile | null
  ) => {
    const actorProfile = actor || currentUser;
    setAuditLogs((prev) => [
      {
        logId: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        actorUid: actorProfile?.uid || 'system',
        actorName: actorProfile?.fullName || 'System',
        actorRole: actorProfile?.role || 'super_admin',
        action,
        targetType,
        targetId,
        summary,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  const pushNotification = (
    recipientUid: string,
    recipientRole: UserRole,
    title: string,
    message: string,
    meta?: {
      relatedBookingRef?: string;
      relatedPropertyId?: string;
      relatedDisputeId?: string;
      relatedTicketId?: string;
      category?: NotificationItem['category'];
    }
  ) => {
    setNotifications((prev) => [
      {
        notificationId: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        recipientUid,
        recipientRole,
        title,
        message,
        channel: 'in_app',
        read: false,
        createdAt: new Date().toISOString(),
        ...meta,
      },
      ...prev,
    ]);
  };

  const openPropertyDetails = (propertyId: string) => {
    setSelectedPropertyId(propertyId);
    setActivePage('lodge-details');
    window.scrollTo(0, 0);
  };

  const signInWithGoogle = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      showToast(
        IS_PRODUCTION_BUILD ? 'error' : 'info',
        IS_PRODUCTION_BUILD
          ? 'Supabase environment variables (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY) are missing in Vercel.'
          : 'Configure VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY for Google OAuth, or use the Sandbox Role Switcher below.'
      );
      return;
    }
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      });
      if (error) throw error;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Supabase Google sign-in unavailable.';
      showToast('error', msg);
    }
  };

  const retryStudentProfileSync = async (): Promise<boolean> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser || currentUser.isDemo) return false;
    const res = await ensureUserProfileAndRole({
      userId: currentUser.uid,
      email: currentUser.email,
      fullName: currentUser.fullName,
      whatsappNumber: currentUser.whatsappNumber || currentUser.phone,
    });
    if (res.ok) {
      setProfileSyncWarning(null);
      showToast('success', 'Student profile synced with Supabase.');
      return true;
    }
    showToast('error', res.error || 'Could not sync student profile.');
    return false;
  };

  const signInWithSupabaseEmail = async (
    email: string,
    password: string,
    expectedPortal: 'student' | 'agent' | 'any' = 'any'
  ): Promise<{ ok: boolean; error?: string; needsInviteSetup?: boolean }> => {
    const emailCheck = validateEmailAddress(email);
    if (!emailCheck.valid) {
      return { ok: false, error: emailCheck.error };
    }
    if (!password) {
      return { ok: false, error: 'Password is required.' };
    }
    const supabase = getSupabaseClient();
    if (!supabase) {
      return {
        ok: false,
        error: IS_PRODUCTION_BUILD
          ? 'Supabase environment variables (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) are not configured in this production deployment.'
          : 'Supabase environment variables (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) are not configured. Live authentication requires Supabase configuration; use the Sandbox Role Switcher below only for local UI preview.',
      };
    }

    setAuthError(null);
    manualSignInPendingRef.current = true;
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailCheck.normalized,
        password,
      });
      if (error || !data.user) {
        const msg = error?.message || 'Sign-in failed.';
        if (/email not confirmed/i.test(msg)) {
          setPendingVerificationEmail(emailCheck.normalized);
          return {
            ok: false,
            error:
              'Please verify your email address using the link sent to your inbox before signing in.',
          };
        }
        return { ok: false, error: msg };
      }

      const [identity, profileRow] = await Promise.all([
        fetchServerControlledAuthIdentity(data.user.id),
        fetchUserProfileRow(data.user.id),
      ]);

      if (!identity.ok || !identity.role) {
        const errMessage =
          identity.error ||
          'Unable to verify your account permissions. Please try again.';
        await supabase.auth.signOut();
        setCurrentUser(null);
        setAuthError(errMessage);
        return { ok: false, error: errMessage };
      }

      if (!identity.isActive || profileRow?.isActive === false) {
        const disabledMsg =
          identity.error ||
          'This account has been disabled or revoked by Platform Administration. Contact the Technician / Super Admin Team.';
        await supabase.auth.signOut();
        setCurrentUser(null);
        setAuthError(disabledMsg);
        return { ok: false, error: disabledMsg };
      }

      const authoritativeRole = identity.role;
      if (expectedPortal === 'agent' && authoritativeRole !== 'agent') {
        await supabase.auth.signOut();
        setCurrentUser(null);
        return {
          ok: false,
          error:
            'This email does not belong to an invited ABSU LodgeSafe agent. Agents must receive an official SUG Admin invitation.',
        };
      }

      const resolvedWhatsapp =
        profileRow?.whatsappNumber ||
        (data.user.user_metadata?.whatsapp_number as string) ||
        (data.user.user_metadata?.phone as string) ||
        '';
      const resolvedFullName =
        profileRow?.fullName ||
        (data.user.user_metadata?.full_name as string) ||
        data.user.email?.split('@')[0] ||
        'ABSU Member';

      const hydratedUser: UserProfile = {
        uid: data.user.id,
        fullName: resolvedFullName,
        email: data.user.email || profileRow?.email || emailCheck.normalized,
        phone: resolvedWhatsapp,
        whatsappNumber: resolvedWhatsapp,
        role: authoritativeRole,
        officeTitle: identity.officeTitle || profileRow?.officeTitle,
        isActive: true,
        matricNumber: (data.user.user_metadata?.matric_number as string) || undefined,
        department: (data.user.user_metadata?.department as string) || undefined,
        faculty: (data.user.user_metadata?.faculty as string) || 'ABSU Uturu',
        isDemo: false,
        createdAt: data.user.created_at || new Date().toISOString(),
      };

      if (data.user.user_metadata?.invite_setup_pending) {
        if (authoritativeRole === 'agent') {
          setCurrentUser(hydratedUser);
          setActiveAuthFlow('agent-invite');
          setAuthCallbackState('ready');
          setAuthLinkError(null);
          setAuthModalOpen(false);
          return { ok: true, needsInviteSetup: true };
        }
        if (isSugAdminRole(authoritativeRole) || isSuperAdminRole(authoritativeRole)) {
          setCurrentUser(hydratedUser);
          setActiveAuthFlow('admin-invite');
          setAuthCallbackState('ready');
          setAuthLinkError(null);
          setAuthModalOpen(false);
          return { ok: true, needsInviteSetup: true };
        }
      }

      if (authoritativeRole === 'agent') {
        const { data: invRows } = await supabase
          .from('agent_invitations')
          .select('status')
          .or(`agent_user_id.eq.${data.user.id},email.ilike.${emailCheck.normalized}`)
          .order('invited_at', { ascending: false })
          .limit(1);
        const invStatus = invRows?.[0]?.status;
        if (invStatus === 'suspended' || invStatus === 'revoked') {
          await supabase.auth.signOut();
          setCurrentUser(null);
          return {
            ok: false,
            error: `Your agent access is currently ${invStatus}. Contact an authorized ABSU SUG Admin.`,
          };
        }
      }

      if (isSugAdminRole(authoritativeRole) || isSuperAdminRole(authoritativeRole)) {
        const { data: adminInvRows } = await supabase
          .from('admin_invitations')
          .select('status, account_active')
          .or(`target_user_id.eq.${data.user.id},email.ilike.${emailCheck.normalized}`)
          .order('invited_at', { ascending: false })
          .limit(1);
        const adminInv = adminInvRows?.[0];
        if (
          adminInv &&
          (adminInv.account_active === false ||
            adminInv.status === 'suspended' ||
            adminInv.status === 'revoked')
        ) {
          await supabase.auth.signOut();
          setCurrentUser(null);
          return {
            ok: false,
            error:
              adminInv.status === 'revoked'
                ? 'Your administrative invitation was revoked by Platform Administration.'
                : 'Your administrative account is currently disabled. Contact Platform Administration.',
          };
        }
      }

      try {
        window.sessionStorage.removeItem(SANDBOX_DEMO_ROLE_KEY);
      } catch {
        // Ignore storage access errors
      }
      setAuthError(null);
      setPendingVerificationEmail(null);
      setCurrentUser(hydratedUser);
      setAuthReady(true);
      void hydrateFromSupabase(hydratedUser);

      setAuthModalOpen(false);
      routeToDashboardForRole(authoritativeRole);
      showToast('success', 'Signed in via Supabase Authentication.');
      return { ok: true };
    } finally {
      manualSignInPendingRef.current = false;
    }
  };

  const requestPasswordReset = async (email: string): Promise<{ ok: boolean; error?: string }> => {
    const emailCheck = validateEmailAddress(email);
    if (!emailCheck.valid) {
      return { ok: false, error: emailCheck.error };
    }
    const supabase = getSupabaseClient();
    if (!supabase) {
      return {
        ok: false,
        error:
          'Supabase environment variables (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) are not configured.',
      };
    }
    const { error } = await supabase.auth.resetPasswordForEmail(emailCheck.normalized, {
      redirectTo: getAuthRedirectUrl('recovery'),
    });
    if (error) {
      return { ok: false, error: error.message };
    }
    showToast('success', `Password reset link sent to ${emailCheck.normalized}.`);
    return { ok: true };
  };

  const completeAgentInviteOnboarding = async (
    newPassword: string,
    confirmPassword: string,
    acceptedPolicyVersionIds: string[] = []
  ): Promise<{ ok: boolean; error?: string }> => {
    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) return { ok: false, error: pwCheck.error };
    const matchCheck = validatePasswordsMatch(newPassword, confirmPassword);
    if (!matchCheck.valid) return { ok: false, error: matchCheck.error };

    const supabase = getSupabaseClient();
    if (!supabase) {
      return {
        ok: false,
        error: 'Supabase is not configured in this environment.',
      };
    }

    onboardingInFlightRef.current = true;
    patchAuthDiagnostics({ passwordSetupState: 'submitting', lastError: undefined });

    try {
      const [{ data: preSession, error: preSessErr }, { data: preUser, error: preUsrErr }] =
        await Promise.all([supabase.auth.getSession(), supabase.auth.getUser()]);

      if (preSessErr || preUsrErr || !preSession.session || !preUser.user) {
        const msg =
          preUsrErr?.message ||
          preSessErr?.message ||
          'Your Supabase invitation session is missing or has expired. Please ask an administrator to resend your invitation.';
        setAuthCallbackState('invalid');
        setActiveAuthFlow('link-error');
        setAuthLinkError(msg);
        patchAuthDiagnostics({
          sessionFound: false,
          passwordSetupState: 'invalid_link',
          lastError: msg,
        });
        return { ok: false, error: msg };
      }

      const { error: updErr } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updErr) {
        patchAuthDiagnostics({ passwordSetupState: 'error', lastError: updErr.message });
        return { ok: false, error: updErr.message };
      }

      const fnRes = await invokeSupabaseEdgeFunction<{
        ok: boolean;
        role: UserRole;
        fullName: string;
        email: string;
        whatsappNumber: string;
      }>('complete-agent-invite', {
        agreedPolicies: acceptedPolicyVersionIds.length > 0,
        acceptedPolicyVersionIds,
      });

      if (!fnRes.ok || !fnRes.data?.ok) {
        const errMsg = fnRes.error || 'Could not finalize agent invitation with backend.';
        const derivedInvStatus: AuthCallbackDiagnostics['pendingInvitationStatus'] =
          /expired/i.test(errMsg)
            ? 'found_expired'
            : /revoked|suspended/i.test(errMsg)
            ? 'found_revoked'
            : /already.*accepted|already.*used/i.test(errMsg)
            ? 'found_accepted'
            : 'error';
        patchAuthDiagnostics({
          pendingInvitationStatus: derivedInvStatus,
          passwordSetupState:
            derivedInvStatus === 'found_accepted'
              ? 'already_accepted'
              : derivedInvStatus === 'found_expired' || derivedInvStatus === 'found_revoked'
              ? 'invalid_link'
              : 'error',
          lastError: errMsg,
        });
        if (derivedInvStatus === 'found_expired' || derivedInvStatus === 'found_revoked') {
          setAuthCallbackState('invalid');
          setActiveAuthFlow('link-error');
          setAuthLinkError(errMsg);
        }
        return {
          ok: false,
          error: errMsg,
        };
      }

      // Refresh session, server-controlled role, and profile before redirecting
      await supabase.auth.refreshSession().catch(() => null);
      const { data: refreshedData, error: refreshedErr } = await supabase.auth.getUser();
      if (refreshedErr || !refreshedData.user) {
        const errMsg =
          refreshedErr?.message ||
          'Password was updated, but we could not refresh your authenticated agent user. Please sign in.';
        patchAuthDiagnostics({ passwordSetupState: 'error', lastError: errMsg });
        return {
          ok: false,
          error: errMsg,
        };
      }

      const verifiedUser = refreshedData.user;
      const [identity, profileRow] = await Promise.all([
        fetchServerControlledAuthIdentity(verifiedUser.id),
        fetchUserProfileRow(verifiedUser.id),
      ]);

      if (!identity.ok || !identity.isActive || identity.role !== 'agent') {
        const errMsg =
          identity.error ||
          'Unable to verify active agent role permissions from the server after setup.';
        patchAuthDiagnostics({ passwordSetupState: 'error', lastError: errMsg });
        return {
          ok: false,
          error: errMsg,
        };
      }

      const resolvedName =
        profileRow?.fullName ||
        fnRes.data.fullName ||
        (verifiedUser.user_metadata?.full_name as string) ||
        'Verified Agent';
      const resolvedWa =
        profileRow?.whatsappNumber ||
        fnRes.data.whatsappNumber ||
        (verifiedUser.user_metadata?.whatsapp_number as string) ||
        '';

      const hydratedAgent: UserProfile = {
        uid: verifiedUser.id,
        fullName: resolvedName,
        email: profileRow?.email || fnRes.data.email || verifiedUser.email || '',
        phone: resolvedWa,
        whatsappNumber: resolvedWa,
        role: identity.role,
        officeTitle: identity.officeTitle || profileRow?.officeTitle,
        isActive: true,
        isDemo: false,
        createdAt: verifiedUser.created_at || new Date().toISOString(),
      };

      setAuthError(null);
      setCurrentUser(hydratedAgent);
      await hydrateFromSupabase(hydratedAgent);
      setActiveAuthFlow('agent-invite');
      setAuthCallbackState('ready');
      setAuthLinkError(null);
      patchAuthDiagnostics({
        sessionFound: true,
        authenticatedUserId: verifiedUser.id,
        serverRole: identity.role,
        pendingInvitationStatus: 'found_accepted',
        passwordSetupState: 'completed',
        lastError: undefined,
      });
      showToast('success', 'Agent password successfully created! Opening your Agent Dashboard...');
      return { ok: true };
    } finally {
      onboardingInFlightRef.current = false;
    }
  };

  const completeAdminInviteOnboarding = async (
    newPassword: string,
    confirmPassword: string,
    acceptedPolicyVersionIds: string[] = []
  ): Promise<{ ok: boolean; error?: string }> => {
    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) return { ok: false, error: pwCheck.error };
    const matchCheck = validatePasswordsMatch(newPassword, confirmPassword);
    if (!matchCheck.valid) return { ok: false, error: matchCheck.error };

    const supabase = getSupabaseClient();
    if (!supabase) {
      return {
        ok: false,
        error: 'Supabase is not configured in this environment.',
      };
    }

    onboardingInFlightRef.current = true;
    patchAuthDiagnostics({ passwordSetupState: 'submitting', lastError: undefined });

    try {
      const [{ data: preSession, error: preSessErr }, { data: preUser, error: preUsrErr }] =
        await Promise.all([supabase.auth.getSession(), supabase.auth.getUser()]);

      if (preSessErr || preUsrErr || !preSession.session || !preUser.user) {
        const msg =
          preUsrErr?.message ||
          preSessErr?.message ||
          'Your official Supabase invitation session is missing or has expired. Ask Platform Administration to resend your invitation.';
        setAuthCallbackState('invalid');
        setActiveAuthFlow('link-error');
        setAuthLinkError(msg);
        patchAuthDiagnostics({
          sessionFound: false,
          passwordSetupState: 'invalid_link',
          lastError: msg,
        });
        return { ok: false, error: msg };
      }

      const { error: updErr } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updErr) {
        patchAuthDiagnostics({ passwordSetupState: 'error', lastError: updErr.message });
        return { ok: false, error: updErr.message };
      }

      const fnRes = await invokeSupabaseEdgeFunction<{
        ok: boolean;
        role: UserRole;
        officeTitle?: string;
        fullName: string;
        email: string;
        whatsappNumber: string;
      }>('complete-admin-invite', {
        agreedPolicies: acceptedPolicyVersionIds.length > 0,
        acceptedPolicyVersionIds,
      });

      if (!fnRes.ok || !fnRes.data?.ok) {
        const errMsg = fnRes.error || 'Could not finalize official admin invitation.';
        const derivedInvStatus: AuthCallbackDiagnostics['pendingInvitationStatus'] =
          /expired/i.test(errMsg)
            ? 'found_expired'
            : /revoked|suspended/i.test(errMsg)
            ? 'found_revoked'
            : /already.*accepted|already.*used/i.test(errMsg)
            ? 'found_accepted'
            : 'error';
        patchAuthDiagnostics({
          pendingInvitationStatus: derivedInvStatus,
          passwordSetupState:
            derivedInvStatus === 'found_accepted'
              ? 'already_accepted'
              : derivedInvStatus === 'found_expired' || derivedInvStatus === 'found_revoked'
              ? 'invalid_link'
              : 'error',
          lastError: errMsg,
        });
        if (derivedInvStatus === 'found_expired' || derivedInvStatus === 'found_revoked') {
          setAuthCallbackState('invalid');
          setActiveAuthFlow('link-error');
          setAuthLinkError(errMsg);
        }
        return { ok: false, error: errMsg };
      }

      await supabase.auth.refreshSession().catch(() => null);
      const { data: refreshedData, error: refreshedErr } = await supabase.auth.getUser();
      if (refreshedErr || !refreshedData.user) {
        const errMsg =
          refreshedErr?.message ||
          'Unable to verify your refreshed administrative session. Please sign in.';
        patchAuthDiagnostics({ passwordSetupState: 'error', lastError: errMsg });
        return {
          ok: false,
          error: errMsg,
        };
      }

      const verifiedUser = refreshedData.user;
      const [identity, profileRow] = await Promise.all([
        fetchServerControlledAuthIdentity(verifiedUser.id),
        fetchUserProfileRow(verifiedUser.id),
      ]);

      const assignedRole =
        identity.ok && identity.isActive && identity.role ? identity.role : fnRes.data?.role;
      if (
        !assignedRole ||
        (!isSugAdminRole(assignedRole) && !isSuperAdminRole(assignedRole))
      ) {
        const errMsg =
          identity.error ||
          'Unable to confirm your active administrative role permissions from server.';
        patchAuthDiagnostics({ passwordSetupState: 'error', lastError: errMsg });
        return {
          ok: false,
          error: errMsg,
        };
      }

      const resolvedName =
        profileRow?.fullName ||
        fnRes.data.fullName ||
        (verifiedUser.user_metadata?.full_name as string) ||
        'ABSU Administrator';
      const resolvedWa =
        profileRow?.whatsappNumber ||
        fnRes.data.whatsappNumber ||
        (verifiedUser.user_metadata?.whatsapp_number as string) ||
        '';

      const hydratedAdmin: UserProfile = {
        uid: verifiedUser.id,
        fullName: resolvedName,
        email: profileRow?.email || fnRes.data.email || verifiedUser.email || '',
        phone: resolvedWa,
        whatsappNumber: resolvedWa,
        role: assignedRole,
        officeTitle: identity.officeTitle || profileRow?.officeTitle || fnRes.data.officeTitle,
        isActive: true,
        isDemo: false,
        createdAt: verifiedUser.created_at || new Date().toISOString(),
      };

      setAuthError(null);
      setCurrentUser(hydratedAdmin);
      await hydrateFromSupabase(hydratedAdmin);
      setActiveAuthFlow('admin-invite');
      setAuthCallbackState('ready');
      setAuthLinkError(null);
      patchAuthDiagnostics({
        sessionFound: true,
        authenticatedUserId: verifiedUser.id,
        serverRole: assignedRole,
        pendingInvitationStatus: 'found_accepted',
        passwordSetupState: 'completed',
        lastError: undefined,
      });
      showToast('success', 'Official password successfully created! Opening your portal...');
      return { ok: true };
    } finally {
      onboardingInFlightRef.current = false;
    }
  };

  const completePasswordRecovery = async (
    newPassword: string,
    confirmPassword: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) return { ok: false, error: pwCheck.error };
    const matchCheck = validatePasswordsMatch(newPassword, confirmPassword);
    if (!matchCheck.valid) return { ok: false, error: matchCheck.error };

    const supabase = getSupabaseClient();
    if (!supabase) {
      return { ok: false, error: 'Supabase is not configured in this environment.' };
    }

    patchAuthDiagnostics({ passwordSetupState: 'submitting', lastError: undefined });
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      patchAuthDiagnostics({ passwordSetupState: 'error', lastError: error.message });
      return { ok: false, error: error.message };
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const identity = await fetchServerControlledAuthIdentity(user.id);
      if (!identity.ok || !identity.role) {
        const msg = identity.error || 'Unable to verify your account permissions.';
        setAuthError(msg);
        patchAuthDiagnostics({ passwordSetupState: 'error', lastError: msg });
        return { ok: false, error: msg };
      }
      if (!identity.isActive) {
        await supabase.auth.signOut();
        clearAuthFlow();
        return {
          ok: false,
          error: identity.error || 'Your account is currently disabled by Platform Administration.',
        };
      }
      const profileRow = await fetchUserProfileRow(user.id);
      const wa =
        profileRow?.whatsappNumber ||
        (user.user_metadata?.whatsapp_number as string) ||
        '';
      setAuthError(null);
      setCurrentUser({
        uid: user.id,
        fullName:
          profileRow?.fullName ||
          (user.user_metadata?.full_name as string) ||
          user.email?.split('@')[0] ||
          'ABSU Member',
        email: user.email || profileRow?.email || '',
        phone: wa,
        whatsappNumber: wa,
        role: identity.role,
        officeTitle: identity.officeTitle || profileRow?.officeTitle,
        isActive: true,
        isDemo: false,
        createdAt: user.created_at || new Date().toISOString(),
      });
      setActiveAuthFlow('recovery');
      setAuthCallbackState('ready');
      patchAuthDiagnostics({
        sessionFound: true,
        authenticatedUserId: user.id,
        serverRole: identity.role,
        passwordSetupState: 'completed',
        lastError: undefined,
      });
    } else {
      clearAuthFlow();
      setActivePage('home');
    }

    showToast('success', 'Password updated successfully.');
    return { ok: true };
  };

  const switchDemoRole = (
    role: 'student' | 'agent' | 'sug_admin' | 'super_admin' | 'sug_president' | 'tech_manager'
  ) => {
    if (IS_PRODUCTION_BUILD) {
      showToast('error', 'Sandbox demo accounts are disabled in production.');
      return;
    }
    const user = DEMO_USERS[role] || DEMO_USERS.student;
    try {
      window.sessionStorage.setItem(SANDBOX_DEMO_ROLE_KEY, role);
    } catch {
      // Ignore storage access errors
    }
    setAuthError(null);
    setSupportMessagesByTicket({});
    setCurrentUser(user);
    setAuthModalOpen(false);
    routeToDashboardForRole(user.role);
    window.scrollTo(0, 0);
    showToast('info', `Sandbox preview active: ${user.fullName}`);
  };

  const registerStudentAccount = async (input: {
    fullName: string;
    email: string;
    whatsappNumber: string;
    password: string;
    confirmPassword: string;
    acceptedPolicyVersionIds?: string[];
  }): Promise<{
    ok: boolean;
    requiresEmailVerification?: boolean;
    duplicateEmail?: boolean;
    email?: string;
    error?: string;
  }> => {
    const validation = validateStudentRegistrationInput(input);
    if (!validation.valid || !validation.normalizedEmail || !validation.normalizedWhatsapp) {
      return { ok: false, error: validation.error || 'Please check your registration details.' };
    }

    const acceptedVersionIds = Array.isArray(input.acceptedPolicyVersionIds)
      ? input.acceptedPolicyVersionIds
      : [];

    const supabase = getSupabaseClient();
    if (!supabase) {
      return {
        ok: false,
        error:
          'Supabase environment variables (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) are not configured. Real student registration requires live Supabase Auth.',
      };
    }

    const { data, error } = await supabase.auth.signUp({
      email: validation.normalizedEmail,
      password: input.password,
      options: {
        emailRedirectTo: getAuthRedirectUrl('student-verify'),
        data: {
          full_name: input.fullName.trim(),
          whatsapp_number: validation.normalizedWhatsapp,
          phone: validation.normalizedWhatsapp,
          pending_policy_acceptances: acceptedVersionIds,
        },
      },
    });

    if (error) {
      const duplicate = /already registered|already exists/i.test(error.message);
      return {
        ok: false,
        duplicateEmail: duplicate,
        error: duplicate
          ? 'An account with this email already exists. Please sign in or reset your password.'
          : error.message,
      };
    }

    // Supabase returns empty identities when email already exists and confirmation is enabled
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return {
        ok: false,
        duplicateEmail: true,
        error: 'An account with this email already exists. Please sign in or reset your password.',
      };
    }

    if (data.user && data.session) {
      const profileSync = await ensureUserProfileAndRole({
        userId: data.user.id,
        email: validation.normalizedEmail,
        fullName: input.fullName.trim(),
        whatsappNumber: validation.normalizedWhatsapp,
      });
      if (!profileSync.ok) {
        setProfileSyncWarning(
          'Your auth account was created, but profile sync needs retry. Click Retry Profile Sync in your dashboard.'
        );
      }

      if (acceptedVersionIds.length > 0) {
        await invokeSupabaseEdgeFunction('accept-policy', {
          policyVersionIds: acceptedVersionIds,
          acceptanceContext: 'student_signup',
        });
      }

      const createdStudent: UserProfile = {
        uid: data.user.id,
        fullName: input.fullName.trim(),
        email: validation.normalizedEmail,
        phone: validation.normalizedWhatsapp,
        whatsappNumber: validation.normalizedWhatsapp,
        role: 'student',
        faculty: 'ABSU Uturu',
        isDemo: false,
        createdAt: data.user.created_at || new Date().toISOString(),
      };
      setCurrentUser(createdStudent);
      void refreshPoliciesInternal(createdStudent);
      setPendingVerificationEmail(null);
      setAuthModalOpen(false);
      setActivePage('student-dashboard');
      showToast('success', 'Student account created! Redirecting to your Student Dashboard.');
      return { ok: true, requiresEmailVerification: false, email: validation.normalizedEmail };
    }

    setPendingVerificationEmail(validation.normalizedEmail);
    showToast('info', `Verification email sent to ${validation.normalizedEmail}.`);
    return { ok: true, requiresEmailVerification: true, email: validation.normalizedEmail };
  };

  const resendStudentVerificationEmail = async (
    email: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const emailCheck = validateEmailAddress(email);
    if (!emailCheck.valid) return { ok: false, error: emailCheck.error };
    const supabase = getSupabaseClient();
    if (!supabase) {
      return { ok: false, error: 'Supabase is not configured in this environment.' };
    }
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: emailCheck.normalized,
      options: { emailRedirectTo: getAuthRedirectUrl('student-verify') },
    });
    if (error) return { ok: false, error: error.message };
    showToast('success', `Verification email resent to ${emailCheck.normalized}.`);
    return { ok: true };
  };

  const fetchAgentInvitationsAsAdmin = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || !canRoleInviteAgents(currentUser.role)) {
      return { ok: false, error: 'Unauthorized.' };
    }
    if (currentUser.isDemo) {
      return { ok: true };
    }
    setIsLoadingAgentInvitations(true);
    const res = await invokeSupabaseEdgeFunction<{ invitations: AgentInvitationRecord[] }>(
      'manage-agent-invitation',
      { action: 'list' }
    );
    setIsLoadingAgentInvitations(false);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    if (Array.isArray(res.data?.invitations)) {
      setAgentInvitations(res.data.invitations);
    }
    return { ok: true };
  };

  const inviteAgentAsAdmin = async (input: {
    fullName: string;
    email: string;
    whatsappNumber: string;
    referenceNumber?: string;
  }): Promise<{ ok: boolean; invitation?: AgentInvitationRecord; error?: string }> => {
    if (!currentUser || !canRoleInviteAgents(currentUser.role)) {
      return {
        ok: false,
        error: 'Only authorized ABSU SUG Admins or Super Admins can invite new agents.',
      };
    }
    if (!input.fullName.trim() || input.fullName.trim().length < 2) {
      return { ok: false, error: 'Agent Full Name is required.' };
    }
    const emailCheck = validateEmailAddress(input.email);
    if (!emailCheck.valid) {
      return { ok: false, error: emailCheck.error };
    }
    const waCheck = validateNigerianWhatsApp(input.whatsappNumber);
    if (!waCheck.valid) {
      return { ok: false, error: waCheck.error };
    }

    const dup = findDuplicateActiveInvitation(agentInvitations, emailCheck.normalized);
    if (dup.duplicate) {
      return {
        ok: false,
        error: `An active or ${dup.existingStatus} invitation already exists for ${emailCheck.normalized}.`,
      };
    }

    if (currentUser.isDemo) {
      return {
        ok: false,
        error:
          'Sandbox Demo mode cannot send real Supabase Auth invitation emails. Sign in with a real authenticated SUG Admin Supabase account to invoke the invite-agent Edge Function.',
      };
    }

    const res = await invokeSupabaseEdgeFunction<{
      ok: boolean;
      invitation: AgentInvitationRecord;
    }>('invite-agent', {
      fullName: input.fullName.trim(),
      email: emailCheck.normalized,
      whatsappNumber: waCheck.normalized,
      referenceNumber: input.referenceNumber?.trim() || undefined,
    });

    if (!res.ok || !res.data?.invitation) {
      return { ok: false, error: res.error || 'Failed to invite agent.' };
    }

    const inv = res.data.invitation;
    setAgentInvitations((prev) => [inv, ...prev.filter((i) => i.invitationId !== inv.invitationId)]);
    appendAudit(
      'AGENT_INVITED',
      'agent',
      inv.agentUserId || inv.invitationId,
      `${currentUser.fullName} invited agent ${inv.fullName} (${inv.email}) via Supabase Auth.`
    );
    showToast('success', `Official Supabase invitation email sent to ${inv.email}.`);
    return { ok: true, invitation: inv };
  };

  const manageAgentInvitationAsAdmin = async (
    invitationId: string,
    action: 'resend' | 'suspend' | 'reactivate' | 'revoke'
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || !canRoleInviteAgents(currentUser.role)) {
      return { ok: false, error: 'Unauthorized.' };
    }
    if (currentUser.isDemo) {
      return {
        ok: false,
        error:
          'Sandbox Demo mode cannot mutate live Supabase Auth invitations. Sign in with a real SUG Admin Supabase account.',
      };
    }

    const res = await invokeSupabaseEdgeFunction<{
      ok: boolean;
      invitation: AgentInvitationRecord;
    }>('manage-agent-invitation', { action, invitationId });

    if (!res.ok || !res.data?.invitation) {
      return { ok: false, error: res.error || `Unable to ${action} invitation.` };
    }

    const updated = res.data.invitation;
    setAgentInvitations((prev) =>
      prev.map((inv) => (inv.invitationId === invitationId ? updated : inv))
    );
    appendAudit(
      `AGENT_INVITE_${action.toUpperCase()}`,
      'agent',
      updated.agentUserId || updated.invitationId,
      `${currentUser.fullName} executed ${action} for agent ${updated.fullName} (${updated.email}).`
    );
    showToast('success', `Agent invitation updated (${action}).`);
    return { ok: true };
  };

  const fetchAdminDirectoryAsTech = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || !canRoleInviteSugAdmins(currentUser.role, currentUser.isActive !== false)) {
      return { ok: false, error: 'Unauthorized.' };
    }
    if (currentUser.isDemo) {
      return { ok: true };
    }
    setIsLoadingAdminDirectory(true);
    const res = await invokeSupabaseEdgeFunction<{
      invitations: AdminInvitationRecord[];
      bootstrappedAccounts?: BootstrappedAdminAccount[];
    }>('manage-admin-access', { action: 'list' });
    setIsLoadingAdminDirectory(false);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    if (Array.isArray(res.data?.invitations)) {
      setAdminInvitations(res.data.invitations);
    }
    if (Array.isArray(res.data?.bootstrappedAccounts)) {
      setBootstrappedAdmins(res.data.bootstrappedAccounts);
    }
    return { ok: true };
  };

  const inviteSugAdminAsTech = async (input: {
    fullName: string;
    email: string;
    whatsappNumber: string;
    officeTitle: string;
    targetRole: 'sug_admin' | 'sug_president';
  }): Promise<{ ok: boolean; invitation?: AdminInvitationRecord; error?: string }> => {
    if (!currentUser || !canRoleInviteSugAdmins(currentUser.role, currentUser.isActive !== false)) {
      return {
        ok: false,
        error: 'Only active Technician / Super Admin accounts can invite SUG Officials.',
      };
    }
    const validation = validateAdminInvitationInput({
      ...input,
      allowedRoles: ['sug_admin', 'sug_president'],
    });
    if (!validation.valid || !validation.normalizedEmail || !validation.normalizedWhatsapp) {
      return { ok: false, error: validation.error || 'Please check invitation details.' };
    }
    const dup = findDuplicateActiveAdminInvitation(
      adminInvitations,
      validation.normalizedEmail,
      input.targetRole
    );
    if (dup.duplicate) {
      return { ok: false, error: dup.reason || 'Duplicate administrative invitation.' };
    }

    if (currentUser.isDemo) {
      return {
        ok: false,
        error:
          'Sandbox Demo mode cannot send real Supabase Auth invitation emails. Sign in with your live Technician / Super Admin Supabase account to invoke invite-sug-admin.',
      };
    }

    const res = await invokeSupabaseEdgeFunction<{
      ok: boolean;
      invitation: AdminInvitationRecord;
    }>('invite-sug-admin', {
      fullName: input.fullName.trim(),
      email: validation.normalizedEmail,
      whatsappNumber: validation.normalizedWhatsapp,
      officeTitle: input.officeTitle.trim(),
      targetRole: input.targetRole as AdminInvitationRole,
    });

    if (!res.ok || !res.data?.invitation) {
      return { ok: false, error: res.error || 'Failed to invite SUG official.' };
    }

    const inv = res.data.invitation;
    setAdminInvitations((prev) => [inv, ...prev.filter((i) => i.invitationId !== inv.invitationId)]);
    appendAudit(
      'SUG_OFFICIAL_INVITED',
      'user',
      inv.targetUserId || inv.invitationId,
      `${currentUser.fullName} invited ${inv.targetRole} ${inv.fullName} (${inv.email}) via Supabase Auth.`
    );
    showToast('success', `Official Supabase invitation email dispatched to ${inv.email}.`);
    return { ok: true, invitation: inv };
  };

  const inviteTechAdminAsTech = async (input: {
    fullName: string;
    email: string;
    whatsappNumber: string;
    officeTitle: string;
  }): Promise<{ ok: boolean; invitation?: AdminInvitationRecord; error?: string }> => {
    if (!currentUser || !canRoleInviteTechAdmins(currentUser.role, currentUser.isActive !== false)) {
      return {
        ok: false,
        error: 'Only active Technician / Super Admin accounts can invite additional Technicians.',
      };
    }
    const validation = validateAdminInvitationInput({
      ...input,
      targetRole: 'tech_admin',
      allowedRoles: ['tech_admin'],
    });
    if (!validation.valid || !validation.normalizedEmail || !validation.normalizedWhatsapp) {
      return { ok: false, error: validation.error || 'Please check technician invitation details.' };
    }
    const dup = findDuplicateActiveAdminInvitation(
      adminInvitations,
      validation.normalizedEmail,
      'tech_admin'
    );
    if (dup.duplicate) {
      return { ok: false, error: dup.reason || 'Duplicate technician invitation.' };
    }

    if (currentUser.isDemo) {
      return {
        ok: false,
        error:
          'Sandbox Demo mode cannot provision live Technician accounts. Sign in with your live Technician / Super Admin Supabase account to invoke invite-tech-admin.',
      };
    }

    const res = await invokeSupabaseEdgeFunction<{
      ok: boolean;
      invitation: AdminInvitationRecord;
    }>('invite-tech-admin', {
      fullName: input.fullName.trim(),
      email: validation.normalizedEmail,
      whatsappNumber: validation.normalizedWhatsapp,
      officeTitle: input.officeTitle.trim(),
    });

    if (!res.ok || !res.data?.invitation) {
      return { ok: false, error: res.error || 'Failed to invite Technician.' };
    }

    const inv = res.data.invitation;
    setAdminInvitations((prev) => [inv, ...prev.filter((i) => i.invitationId !== inv.invitationId)]);
    appendAudit(
      'TECH_ADMIN_INVITED',
      'user',
      inv.targetUserId || inv.invitationId,
      `${currentUser.fullName} invited Technician ${inv.fullName} (${inv.email}) via Supabase Auth.`
    );
    showToast('success', `Official Technician invitation email dispatched to ${inv.email}.`);
    return { ok: true, invitation: inv };
  };

  const manageAdminAccessAsTech = async (params: {
    action: 'resend' | 'disable' | 'enable' | 'revoke' | 'disable_user' | 'enable_user';
    invitationId?: string;
    userId?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const authz = canRoleManageAdminAccount({
      actorRole: currentUser?.role,
      actorUid: currentUser?.uid,
      actorActive: currentUser?.isActive !== false,
      targetUid: params.userId,
    });
    if (!authz.allowed) {
      return { ok: false, error: authz.reason || 'Unauthorized.' };
    }
    if (currentUser?.isDemo) {
      return {
        ok: false,
        error:
          'Sandbox Demo mode cannot mutate live Supabase Admin accounts. Sign in with a real Technician / Super Admin Supabase account.',
      };
    }

    const res = await invokeSupabaseEdgeFunction<{
      ok: boolean;
      invitation?: AdminInvitationRecord;
    }>('manage-admin-access', params);

    if (!res.ok) {
      return { ok: false, error: res.error || `Unable to execute ${params.action}.` };
    }

    if (res.data?.invitation) {
      const updated = res.data.invitation;
      setAdminInvitations((prev) =>
        prev.map((inv) => (inv.invitationId === updated.invitationId ? updated : inv))
      );
    }
    void fetchAdminDirectoryAsTech();
    appendAudit(
      `ADMIN_ACCESS_${params.action.toUpperCase()}`,
      'user',
      params.userId || params.invitationId || 'admin',
      `${currentUser?.fullName} executed ${params.action} on administrative access.`
    );
    showToast('success', `Administrative access updated (${params.action.replace('_', ' ')}).`);
    return { ok: true };
  };

  const fetchManagedAccountsAsTech = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || !isSuperAdminRole(currentUser.role) || currentUser.isActive === false) {
      return { ok: false, error: 'Only active Technician / Super Admin accounts can view account management.' };
    }
    if (currentUser.isDemo) {
      return { ok: true };
    }
    setIsLoadingManagedAccounts(true);
    setManagedAccountsError(null);
    const res = await invokeSupabaseEdgeFunction<{
      ok: boolean;
      accounts?: ManagedAccountSummary[];
      deletionHistory?: AccountDeletionAuditRecord[];
      auditTableError?: string;
    }>('manage-user-accounts', { action: 'list' });
    setIsLoadingManagedAccounts(false);

    if (!res.ok) {
      const msg = res.error || 'Unable to load platform accounts.';
      setManagedAccountsError(msg);
      return { ok: false, error: msg };
    }
    if (Array.isArray(res.data?.accounts)) {
      setManagedAccounts(res.data.accounts);
    }
    if (Array.isArray(res.data?.deletionHistory)) {
      setAccountDeletionHistory(res.data.deletionHistory);
    }
    if (res.data?.auditTableError) {
      setManagedAccountsError(
        `Deletion history table not ready yet (${res.data.auditTableError}). Run the latest SQL migration.`
      );
    }
    return { ok: true };
  };

  const permanentlyDeleteAccountAsTech = async (params: {
    targetUserId: string;
    targetEmail: string;
    targetRoles: string[];
    reason: string;
    confirmEmail: string;
    confirmPermanentDelete: boolean;
  }): Promise<{
    ok: boolean;
    error?: string;
    auditRecord?: AccountDeletionAuditRecord;
    recordsPreservedSummary?: Record<string, number>;
    storageObjectsPreserved?: number;
  }> => {
    const activeTechCount = managedAccounts.filter(
      (a) => a.hasProtectedTechRole && a.isActive
    ).length;

    const validation = validatePermanentDeletionRequest({
      actorRole: currentUser?.role,
      actorUid: currentUser?.uid,
      actorActive: currentUser?.isActive !== false,
      targetUid: params.targetUserId,
      targetEmail: params.targetEmail,
      targetRoles: params.targetRoles,
      reason: params.reason,
      confirmEmail: params.confirmEmail,
      confirmPermanentDelete: params.confirmPermanentDelete,
      activeTechAdminCount: activeTechCount > 0 ? activeTechCount : undefined,
    });

    if (!validation.valid) {
      return { ok: false, error: validation.error || 'Permanent deletion validation failed.' };
    }

    if (currentUser?.isDemo) {
      return {
        ok: false,
        error:
          'Sandbox Demo mode cannot permanently delete live Supabase Auth accounts. Sign in with a real Technician / Super Admin Supabase account.',
      };
    }

    const res = await invokeSupabaseEdgeFunction<{
      ok: boolean;
      deletedUserId?: string;
      error?: string;
      auditRecord?: AccountDeletionAuditRecord;
      recordsPreservedSummary?: Record<string, number>;
      storageObjectsPreserved?: number;
    }>('delete-user-account', {
      targetUserId: params.targetUserId,
      reason: params.reason.trim(),
      confirmEmail: params.confirmEmail.trim().toLowerCase(),
      confirmPermanentDelete: params.confirmPermanentDelete,
    });

    if (!res.ok || !res.data?.ok) {
      if (res.data?.auditRecord) {
        setAccountDeletionHistory((prev) => [
          res.data!.auditRecord!,
          ...prev.filter((item) => item.auditId !== res.data!.auditRecord!.auditId),
        ]);
      }
      const errMsg =
        res.error ||
        res.data?.error ||
        'Permanent account deletion failed. The account was NOT removed.';
      showToast('error', errMsg);
      return { ok: false, error: errMsg, auditRecord: res.data?.auditRecord };
    }

    // Only update local UI state after backend confirms auth.admin.deleteUser succeeded
    setManagedAccounts((prev) => prev.filter((a) => a.userId !== params.targetUserId));
    setAgents((prev) =>
      prev.filter(
        (ag) =>
          ag.ownerUid !== params.targetUserId &&
          ag.email.toLowerCase() !== params.targetEmail.trim().toLowerCase()
      )
    );
    setAgentInvitations((prev) =>
      prev.filter(
        (inv) =>
          inv.agentUserId !== params.targetUserId &&
          inv.email.toLowerCase() !== params.targetEmail.trim().toLowerCase()
      )
    );
    setAdminInvitations((prev) =>
      prev.filter(
        (inv) =>
          inv.targetUserId !== params.targetUserId &&
          inv.email.toLowerCase() !== params.targetEmail.trim().toLowerCase()
      )
    );
    setBootstrappedAdmins((prev) => prev.filter((b) => b.userId !== params.targetUserId));
    setSugAdmins((prev) => prev.filter((s) => s.uid !== params.targetUserId));

    if (res.data.auditRecord) {
      setAccountDeletionHistory((prev) => [
        res.data!.auditRecord!,
        ...prev.filter((item) => item.auditId !== res.data!.auditRecord!.auditId),
      ]);
    }

    void fetchManagedAccountsAsTech();
    void fetchAdminDirectoryAsTech();

    appendAudit(
      'PERMANENT_ACCOUNT_DELETED',
      'user',
      params.targetUserId,
      `${currentUser?.fullName} permanently deleted account ${params.targetEmail} while preserving business and financial records.`
    );
    showToast(
      'success',
      `Account ${params.targetEmail} was permanently deleted. Financial, booking, and property history preserved.`
    );

    return {
      ok: true,
      auditRecord: res.data.auditRecord,
      recordsPreservedSummary: res.data.recordsPreservedSummary,
      storageObjectsPreserved: res.data.storageObjectsPreserved,
    };
  };

  const logoutUser = async () => {
    try {
      const supabase = getSupabaseClient();
      if (supabase) {
        await Promise.race([
          supabase.auth.signOut(),
          new Promise((resolve) => window.setTimeout(resolve, 2500)),
        ]);
      }
    } catch {
      // Ignore signout error in sandbox or offline mode
    }
    try {
      window.sessionStorage.removeItem(SANDBOX_DEMO_ROLE_KEY);
    } catch {
      // Ignore storage access errors
    }
    setHomeScrollRequest(null);
    setCurrentUser(null);
    setAdminInvitations([]);
    setBootstrappedAdmins([]);
    setManagedAccounts([]);
    setAccountDeletionHistory([]);
    setManagedAccountsError(null);
    setSupportTickets([]);
    setSupportMessagesByTicket({});
    setSupportWidgetOpen(false);
    setAuthError(null);
    setPendingVerificationEmail(null);
    setProfileSyncWarning(null);
    setAuthModalOpen(false);
    setCheckoutProperty(null);
    setCheckoutRoom(null);
    setActivePage('home');
    showToast('info', 'Logged out of ABSU LodgeSafe.');
  };

  const updatePlatformSettings = async (
    next: Partial<PlatformSettings>
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      return { ok: false, error: 'Only authorized Technicians / Super Admins can update gateway or map origin settings.' };
    }
    const merged: PlatformSettings = {
      ...settings,
      ...next,
      updatedAt: new Date().toISOString(),
    };
    if (merged.agentSharePct + merged.sugSharePct + merged.platformSharePct !== 100) {
      return { ok: false, error: 'Agent + SUG + Technical Team split percentages must equal 100%.' };
    }
    if (merged.agentCommissionPct < 0 || merged.agentCommissionPct > 25) {
      return { ok: false, error: 'Agent Fee percentage must be between 0% and 25%.' };
    }
    if (
      !isValidCoordinate({ lat: merged.absuMainGateLat, lng: merged.absuMainGateLng }) ||
      !isWithinUturuArea({ lat: merged.absuMainGateLat, lng: merged.absuMainGateLng })
    ) {
      return {
        ok: false,
        error: 'ABSU Main Gate coordinates must be valid GPS coordinates inside Uturu, Abia State.',
      };
    }

    const supabase = getSupabaseClient();
    if (supabase && !currentUser.isDemo) {
      const { error: dbErr } = await supabase
        .from('platform_settings')
        .update({
          agent_commission_pct: merged.agentCommissionPct,
          infrastructure_fee_kobo: merged.infrastructureFeeKobo,
          inspection_fee_kobo: merged.inspectionFeeKobo,
          reservation_window_minutes: merged.reservationWindowMinutes,
          absu_main_gate_lat: merged.absuMainGateLat,
          absu_main_gate_lng: merged.absuMainGateLng,
          absu_main_gate_label: merged.absuMainGateLabel,
          absu_main_gate_place_id: merged.absuMainGatePlaceId || null,
          updated_at: merged.updatedAt,
        })
        .eq('id', 1);
      if (dbErr) {
        return { ok: false, error: `Could not persist settings to Supabase: ${dbErr.message}` };
      }
    }

    try {
      await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
    } catch {
      // Offline / static host fallback
    }
    setSettings(merged);
    appendAudit(
      'SETTINGS_UPDATED',
      'settings',
      'global',
      `Updated settings — Agent Fee: ${merged.agentCommissionPct}%, Origin: ${merged.absuMainGateLabel} (${merged.absuMainGateLat.toFixed(6)}, ${merged.absuMainGateLng.toFixed(6)}).`
    );
    showToast('success', 'Platform pricing & ABSU starting location updated.');
    return { ok: true };
  };

  // Atomic 30-minute Room Reservation Hold
  const reserveRoomForStudent = async (
    property: PropertyListing,
    room: RoomUnit
  ): Promise<{ ok: boolean; reservation?: RoomReservation; error?: string }> => {
    if (!currentUser) {
      return { ok: false, error: 'Please sign in first to reserve a room.' };
    }
    if (room.status === 'Occupied' || room.status === 'Maintenance') {
      return { ok: false, error: `${room.roomNumber} is currently ${room.status.toLowerCase()}.` };
    }

    const existingMine = reservations.find(
      (r) =>
        r.roomId === room.roomId &&
        r.studentUid === currentUser.uid &&
        r.status === 'active' &&
        new Date(r.expiresAt).getTime() > Date.now()
    );
    if (existingMine) {
      setActiveReservation(existingMine);
      setCheckoutRoom(room);
      setCheckoutProperty(property);
      return { ok: true, reservation: existingMine };
    }

    const existingOther = reservations.find(
      (r) =>
        r.roomId === room.roomId &&
        r.studentUid !== currentUser.uid &&
        (r.status === 'active' || r.status === 'payment_verification') &&
        new Date(r.expiresAt).getTime() > Date.now()
    );
    if (existingOther) {
      return {
        ok: false,
        error: `${room.roomNumber} is temporarily held by another student until ${existingOther.expiresAt.slice(11, 16)} UTC.`,
      };
    }

    let reservation: RoomReservation | undefined;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(room.roomId)}/reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentUid: currentUser.uid, propertyId: property.propertyId }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data?.error || 'Room is currently reserved.' };
      }
      reservation = data.reservation as RoomReservation;
    } catch {
      const now = new Date().toISOString();
      reservation = {
        reservationId: `res_${Date.now().toString().slice(-7)}`,
        roomId: room.roomId,
        propertyId: property.propertyId,
        studentUid: currentUser.uid,
        status: 'active',
        expiresAt: computeReservationExpiryIso(now, settings.reservationWindowMinutes),
        lockPausedForVerification: false,
        createdAt: now,
        updatedAt: now,
      };
    }

    setReservations((prev) => [reservation!, ...prev.filter((r) => r.reservationId !== reservation!.reservationId)]);
    setProperties((prev) =>
      prev.map((p) => {
        if (p.propertyId !== property.propertyId) return p;
        const nextRooms = p.rooms.map((rm) =>
          rm.roomId === room.roomId ? { ...rm, status: 'Reserved' as RoomStatus } : rm
        );
        return syncPropertyRoomSummary(p, nextRooms);
      })
    );
    setActiveReservation(reservation);
    setCheckoutRoom({ ...room, status: 'Reserved' });
    setCheckoutProperty(property);
    appendAudit(
      'ROOM_RESERVED',
      'room',
      room.roomId,
      `Locked ${room.roomNumber} in ${property.title} for ${settings.reservationWindowMinutes} minutes.`
    );
    return { ok: true, reservation };
  };

  const releaseRoomReservation = async (reservationId: string) => {
    const target = reservations.find((r) => r.reservationId === reservationId);
    if (!target || target.status === 'confirmed') return;
    try {
      await fetch(`/api/reservations/${encodeURIComponent(reservationId)}/release`, {
        method: 'POST',
      });
    } catch {
      // Offline / static host fallback
    }
    const now = new Date().toISOString();
    setReservations((prev) =>
      prev.map((r) =>
        r.reservationId === reservationId ? { ...r, status: 'released', updatedAt: now } : r
      )
    );
    setProperties((prev) =>
      prev.map((p) => {
        if (p.propertyId !== target.propertyId) return p;
        const nextRooms = p.rooms.map((rm) =>
          rm.roomId === target.roomId && rm.status === 'Reserved'
            ? { ...rm, status: 'Available' as RoomStatus, updatedAt: now }
            : rm
        );
        return syncPropertyRoomSummary(p, nextRooms);
      })
    );
    setActiveReservation((curr) => (curr?.reservationId === reservationId ? null : curr));
    showToast('info', 'Room reservation hold released.');
  };

  const recordPolicyAcceptances = async (input: {
    policyVersionIds: string[];
    acceptanceContext: AcceptanceContext;
    relatedEntityId?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) {
      return { ok: false, error: 'You must be signed in to record policy acceptance.' };
    }
    if (input.policyVersionIds.length === 0) {
      return { ok: false, error: 'Select at least one policy version.' };
    }

    if (!currentUser.isDemo && isSupabaseConfigured()) {
      const res = await invokeSupabaseEdgeFunction<{
        ok: boolean;
        acceptances?: Record<string, any>[];
        error?: string;
      }>('accept-policy', input);
      if (!res.ok) {
        return { ok: false, error: res.error || 'Could not record policy acceptance.' };
      }
      await refreshPoliciesInternal(currentUser);
      return { ok: true };
    }

    const now = new Date().toISOString();
    const newRows: PolicyAcceptanceRecord[] = [];
    for (const vid of input.policyVersionIds) {
      const match = policies.find((p) =>
        p.versions.some((v) => v.versionId === vid && v.status === 'published')
      );
      const ver = match?.versions.find((v) => v.versionId === vid);
      if (!match || !ver) continue;
      newRows.push({
        acceptanceId: `acc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        userId: currentUser.uid,
        userEmailSnapshot: currentUser.email,
        userNameSnapshot: currentUser.fullName,
        userRole: currentUser.role,
        policyId: match.document.policyId,
        policySlug: match.document.slug,
        policyTitle: match.document.title,
        policyVersionId: ver.versionId,
        versionNumber: ver.versionNumber,
        acceptanceContext: input.acceptanceContext,
        relatedEntityId: input.relatedEntityId || null,
        acceptedAt: now,
      });
    }
    setMyPolicyAcceptances((prev) => [...newRows, ...prev]);
    setPolicyAcceptancesAll((prev) => [...newRows, ...prev]);
    return { ok: true };
  };

  const initializeAndVerifyBooking = async (input: {
    property: PropertyListing;
    room?: RoomUnit;
    reservationId?: string;
    inspectionRequested?: boolean;
    inspectionDate: string;
    agreedPolicy: boolean;
    acceptedPolicyVersionIds?: string[];
    outcome: 'success' | 'fail';
    paystackReference?: string;
  }): Promise<{ ok: boolean; booking?: BookingRecord; error?: string }> => {
    if (!currentUser) {
      return { ok: false, error: 'Please sign in as an ABSU student before booking.' };
    }
    if (!input.agreedPolicy) {
      return { ok: false, error: 'Please read and agree to the Direct Booking Policy first.' };
    }
    if (input.property.lodgeStatus !== 'Approved' && input.property.verificationStatus !== 'SUG Verified') {
      return { ok: false, error: 'Only SUG Approved lodges can be booked.' };
    }

    const selectedRoom =
      input.room ||
      checkoutRoom ||
      input.property.rooms.find((r) => r.status === 'Available' || r.status === 'Reserved') ||
      input.property.rooms[0];

    const effectiveRentKobo = selectedRoom?.yearlyRentKobo || input.property.yearlyRentKobo;
    const agentObj = agents.find(
      (a) => a.agentId === input.property.agentId || a.ownerUid === input.property.agentUid
    );
    const landlordObj = landlords.find(
      (l) => l.landlordId === input.property.landlordId || l.agentUid === input.property.agentUid
    );

    const recordAllocations = (bk: BookingRecord, now: string) => {
      const allocs: CommissionAllocation[] = [
        {
          allocationId: `alloc_${Date.now()}_agt`,
          bookingReference: bk.bookingReference,
          beneficiaryType: 'agent',
          beneficiaryName: bk.agentName,
          percentageApplied: bk.breakdown.agentSharePct,
          amountKobo: bk.breakdown.agentEarningsKobo,
          payoutStatus: 'allocated',
          createdAt: now,
        },
        {
          allocationId: `alloc_${Date.now()}_sug`,
          bookingReference: bk.bookingReference,
          beneficiaryType: 'sug',
          beneficiaryName: 'ABSU SUG Accommodation Treasury',
          percentageApplied: bk.breakdown.sugSharePct,
          amountKobo: bk.breakdown.sugAllocationKobo,
          payoutStatus: 'allocated',
          createdAt: now,
        },
        {
          allocationId: `alloc_${Date.now()}_tech`,
          bookingReference: bk.bookingReference,
          beneficiaryType: 'tech_team',
          beneficiaryName: 'Technical Engineering & Operations Team',
          percentageApplied: bk.breakdown.platformSharePct,
          amountKobo: bk.breakdown.platformAgentShareKobo,
          payoutStatus: 'allocated',
          createdAt: now,
        },
        {
          allocationId: `alloc_${Date.now()}_inf`,
          bookingReference: bk.bookingReference,
          beneficiaryType: 'infrastructure',
          beneficiaryName: 'Inspection Fee Account',
          percentageApplied: 100,
          amountKobo: bk.breakdown.infrastructureFeeKobo,
          payoutStatus: 'allocated',
          createdAt: now,
        },
      ];
      setCommissionAllocations((prev) => [...allocs, ...prev]);
    };

    try {
      const initRes = await fetch('/api/payments/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId: input.property.propertyId,
          propertyTitle: input.property.title,
          propertyCoverUrl: input.property.coverImageUrl,
          locationArea: input.property.locationArea,
          roomId: selectedRoom?.roomId,
          roomNumber: selectedRoom?.roomNumber,
          reservationId: input.reservationId || activeReservation?.reservationId,
          studentUid: currentUser.uid,
          studentName: currentUser.fullName,
          studentPhone: currentUser.phone,
          studentEmail: currentUser.email,
          studentMatric: currentUser.matricNumber || 'ABSU/PENDING',
          agentUid: input.property.agentUid,
          agentName: input.property.agentName,
          agentPhone: agentObj?.phone || '',
          landlordId: input.property.landlordId,
          landlordName: landlordObj?.fullName || input.property.landlordName,
          landlordPhone: landlordObj?.phone || input.property.landlordPhone,
          landlordBankName: landlordObj?.bankName || '',
          landlordAccountName: landlordObj?.accountName || input.property.landlordName,
          landlordAccountNumber: landlordObj?.accountNumber || '',
          yearlyRentKobo: effectiveRentKobo,
          inspectionDate: input.inspectionDate,
          inspectionRequested: Boolean(input.inspectionRequested),
          agreedPolicy: input.agreedPolicy,
          acceptedPolicyVersionIds: input.acceptedPolicyVersionIds,
        }),
      });
      const initData = await initRes.json();
      if (!initRes.ok) {
        return { ok: false, error: initData.error || 'Initialization failed.' };
      }

      const verifyRes = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingReference: initData.booking.bookingReference,
          outcome: input.outcome,
          paystackReference: input.paystackReference,
        }),
      });
      const verifyData = await verifyRes.json();
      const rawVerifiedBooking: BookingRecord = {
        ...verifyData.booking,
        agentPhone: agentObj?.phone || '',
        agentPhotoUrl: agentObj?.profilePhotoUrl || '',
        propertyRoomType: selectedRoom?.roomType || input.property.category,
        landlordBankUnlocked:
          verifyData.booking?.landlordBankUnlocked ||
          (landlordObj
            ? {
                landlordId: landlordObj.landlordId,
                bankName: landlordObj.bankName,
                accountName: landlordObj.accountName,
                accountNumber: landlordObj.accountNumber,
                landlordName: landlordObj.fullName,
                expectedRentKobo: effectiveRentKobo,
                unlockedAt: new Date().toISOString(),
              }
            : undefined),
      };
      const verifiedBooking = sanitizeBookingForViewer(rawVerifiedBooking, currentUser.role);

      if (input.outcome === 'fail' || !verifyData.verified) {
        setPaymentEvents((prev) => [
          {
            eventId: `evt_${Date.now()}`,
            webhookId: `wh_fail_${verifiedBooking.bookingReference}`,
            bookingReference: verifiedBooking.bookingReference,
            eventType: 'charge.failed',
            amountKobo: verifiedBooking.breakdown.totalPayableKobo,
            signatureValid: true,
            duplicateIgnored: false,
            status: 'failed',
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
        appendAudit(
          'PAYMENT_FAILED',
          'payment',
          verifiedBooking.bookingReference,
          `Booking charge payment declined for ${verifiedBooking.propertyTitle}.`
        );
        return {
          ok: false,
          error: 'Payment declined. Failed payments do not unlock landlord bank details.',
        };
      }

      setBookings((prev) => [verifiedBooking, ...prev]);
      if (verifyData.transaction) {
        const txn = verifyData.transaction as TransactionRecord;
        setTransactions((prev) => [
          txn,
          ...prev.filter((t) => t.paystackReference !== txn.paystackReference),
        ]);
      }
      if (canViewCommissionSplit(currentUser.role)) {
        recordAllocations(rawVerifiedBooking, rawVerifiedBooking.paidAt || new Date().toISOString());
      }
      if (input.acceptedPolicyVersionIds && input.acceptedPolicyVersionIds.length > 0) {
        void recordPolicyAcceptances({
          policyVersionIds: input.acceptedPolicyVersionIds,
          acceptanceContext: 'booking_checkout',
          relatedEntityId: verifiedBooking.bookingReference,
        });
      }
      setPaymentEvents((prev) => [
        {
          eventId: `evt_${Date.now()}`,
          webhookId: `wh_ok_${verifiedBooking.bookingReference}`,
          bookingReference: verifiedBooking.bookingReference,
          eventType: 'charge.success',
          amountKobo: verifiedBooking.breakdown.totalPayableKobo,
          signatureValid: true,
          duplicateIgnored: false,
          status: 'processed',
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);

      pushNotification(
        currentUser.uid,
        'student',
        `Booking Charges Paid · Landlord Bank Unlocked (${verifiedBooking.bookingReference})`,
        `Paid ₦${(verifiedBooking.breakdown.totalPayableKobo / 100).toLocaleString()} online. Transfer ₦${(verifiedBooking.breakdown.yearlyRentKobo / 100).toLocaleString()} annual rent directly to ${verifiedBooking.landlordBankUnlocked?.accountName} (${verifiedBooking.landlordBankUnlocked?.bankName}) and submit your reference.`,
        {
          relatedBookingRef: verifiedBooking.bookingReference,
          relatedPropertyId: verifiedBooking.propertyId,
          category: 'booking',
        }
      );
      pushNotification(
        verifiedBooking.agentUid,
        'agent',
        `Room Booked Online — ${verifiedBooking.bookingReference}`,
        `${currentUser.fullName} reserved ${verifiedBooking.roomNumber || 'Room'} at ${verifiedBooking.propertyTitle} and completed online booking charges.`,
        {
          relatedBookingRef: verifiedBooking.bookingReference,
          relatedPropertyId: verifiedBooking.propertyId,
          category: 'booking',
        }
      );
      appendAudit(
        'PLATFORM_CHARGES_VERIFIED',
        'booking',
        verifiedBooking.bookingReference,
        `Verified ${settings.agentCommissionPct}% Agent Fee + Inspection Fee (${verifiedBooking.bookingReference}); unlocked landlord bank account.`
      );
      return { ok: true, booking: verifiedBooking };
    } catch (err: unknown) {
      if (!currentUser.isDemo && isSupabaseConfigured()) {
        const edgeRes = await invokeSupabaseEdgeFunction<{
          booking?: BookingRecord;
          transaction?: TransactionRecord;
          error?: string;
        }>('verify-payment', {
          reference: input.paystackReference || '',
          propertyId: input.property.propertyId,
          roomId: selectedRoom?.roomId,
          studentUid: currentUser.uid,
          agreedPolicy: input.agreedPolicy,
          acceptedPolicyVersionIds: input.acceptedPolicyVersionIds,
        });
        if (!edgeRes.ok || !edgeRes.data?.booking) {
          return {
            ok: false,
            error:
              edgeRes.error ||
              (err instanceof Error ? err.message : 'Server payment verification failed.'),
          };
        }
        const verifiedEdgeBk = sanitizeBookingForViewer(edgeRes.data.booking, currentUser.role);
        setBookings((prev) => [verifiedEdgeBk, ...prev]);
        if (edgeRes.data.transaction) {
          const txn = edgeRes.data.transaction;
          setTransactions((prev) => [
            txn,
            ...prev.filter((t) => t.paystackReference !== txn.paystackReference),
          ]);
        }
        if (input.acceptedPolicyVersionIds && input.acceptedPolicyVersionIds.length > 0) {
          void recordPolicyAcceptances({
            policyVersionIds: input.acceptedPolicyVersionIds,
            acceptanceContext: 'booking_checkout',
            relatedEntityId: verifiedEdgeBk.bookingReference,
          });
        }
        return { ok: true, booking: verifiedEdgeBk };
      }

      // Sandbox Demo-only static host fallback
      const breakdown = calculateDirectBookingBreakdown(effectiveRentKobo, settings);
      const ref = generateBookingReference(bookings.length + 1);
      if (input.outcome === 'fail') {
        return {
          ok: false,
          error: 'Payment declined. Failed payments do not unlock landlord bank details.',
        };
      }
      const now = new Date().toISOString();
      const splitAt = computeSplitAtIso(now, settings.holdDurationHours);
      const bk: BookingRecord = {
        bookingId: `bk_${Date.now()}`,
        bookingReference: ref,
        studentUid: currentUser.uid,
        studentName: currentUser.fullName,
        studentPhone: currentUser.phone,
        studentMatric: currentUser.matricNumber || 'ABSU/PENDING',
        agentUid: input.property.agentUid,
        agentName: input.property.agentName,
        agentPhone: agentObj?.phone || '',
        agentPhotoUrl: agentObj?.profilePhotoUrl || '',
        propertyId: input.property.propertyId,
        propertyTitle: input.property.title,
        propertyRoomType: selectedRoom?.roomType || input.property.category,
        roomId: selectedRoom?.roomId,
        roomNumber: selectedRoom?.roomNumber || 'Room Unit',
        reservationId: input.reservationId || activeReservation?.reservationId,
        reservationExpiresAt: computeReservationExpiryIso(now, settings.reservationWindowMinutes),
        propertyCoverUrl: input.property.coverImageUrl,
        locationArea: input.property.locationArea,
        breakdown,
        status: 'Awaiting Direct Rent Transfer',
        paymentStatus: 'Held',
        paymentHoldStatus: 'held',
        inspectionRequested: Boolean(input.inspectionRequested),
        inspectionStatus: input.inspectionRequested ? 'Pending Schedule' : 'Optional / Not Requested',
        inspectionDate: input.inspectionDate,
        landlordBankUnlocked: landlordObj
          ? {
              landlordId: landlordObj.landlordId,
              bankName: landlordObj.bankName,
              accountName: landlordObj.accountName,
              accountNumber: landlordObj.accountNumber,
              landlordName: landlordObj.fullName,
              expectedRentKobo: effectiveRentKobo,
              unlockedAt: now,
            }
          : undefined,
        paidAt: now,
        splitAt,
        paystackReference: input.paystackReference || ref,
        createdAt: now,
        updatedAt: now,
      };
      const sanitizedFallbackBk = sanitizeBookingForViewer(bk, currentUser.role);
      setBookings((prev) => [sanitizedFallbackBk, ...prev]);
      setTransactions((prev) => [
        {
          transactionId: `txn_${bk.bookingId}`,
          bookingId: bk.bookingId,
          bookingReference: bk.bookingReference,
          studentUid: bk.studentUid,
          propertyId: bk.propertyId,
          paystackReference: bk.paystackReference || bk.bookingReference,
          paymentChannel: 'paystack',
          amountKobo: bk.breakdown.totalPayableKobo,
          currency: 'NGN',
          status: 'held',
          verifiedByServer: true,
          paystackVerifiedAt: now,
          createdAt: now,
          updatedAt: now,
        },
        ...prev,
      ]);
      if (canViewCommissionSplit(currentUser.role)) {
        recordAllocations(bk, now);
      }
      if (input.acceptedPolicyVersionIds && input.acceptedPolicyVersionIds.length > 0) {
        void recordPolicyAcceptances({
          policyVersionIds: input.acceptedPolicyVersionIds,
          acceptanceContext: 'booking_checkout',
          relatedEntityId: bk.bookingReference,
        });
      }
      setPaymentEvents((prev) => [
        {
          eventId: `evt_${Date.now()}`,
          webhookId: `wh_ok_${bk.bookingReference}`,
          bookingReference: bk.bookingReference,
          eventType: 'charge.success',
          amountKobo: bk.breakdown.totalPayableKobo,
          signatureValid: true,
          duplicateIgnored: false,
          status: 'processed',
          createdAt: now,
        },
        ...prev,
      ]);
      pushNotification(
        currentUser.uid,
        'student',
        `Booking Charges Paid · Landlord Bank Unlocked (${bk.bookingReference})`,
        `Paid ₦${(bk.breakdown.totalPayableKobo / 100).toLocaleString()} online. Transfer Annual Rent directly to ${bk.landlordBankUnlocked?.accountName}.`,
        { relatedBookingRef: bk.bookingReference, relatedPropertyId: bk.propertyId, category: 'booking' }
      );
      appendAudit('PLATFORM_CHARGES_VERIFIED', 'booking', bk.bookingReference, `Verified ${bk.bookingReference}.`);
      return { ok: true, booking: sanitizedFallbackBk };
    }
  };

  // Student submits Direct Landlord Rent Transfer Proof -> freezes lock + creates single-use token
  const submitDirectRentPaymentReport = async (input: {
    bookingReference: string;
    amountTransferredNaira: number;
    transferReference: string;
    transferDate: string;
    depositorName: string;
    proofUrl?: string;
  }): Promise<{
    ok: boolean;
    confirmationToken?: string;
    tokenRecord?: LandlordConfirmationTokenRecord;
    error?: string;
  }> => {
    if (!input.transferReference.trim() || !input.transferDate || !input.depositorName.trim()) {
      return { ok: false, error: 'Transfer reference, date, and depositor name are mandatory.' };
    }
    const target = bookings.find((b) => b.bookingReference === input.bookingReference);
    if (!target) return { ok: false, error: 'Booking not found.' };

    const amountKobo = nairaToKobo(input.amountTransferredNaira || target.breakdown.yearlyRentKobo / 100);
    const now = new Date().toISOString();

    let tokenRecord: LandlordConfirmationTokenRecord | undefined;
    let token = '';

    try {
      const res = await fetch(
        `/api/bookings/${encodeURIComponent(input.bookingReference)}/report-rent-payment`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amountTransferredKobo: amountKobo,
            transferReference: input.transferReference.trim(),
            transferDate: input.transferDate,
            depositorName: input.depositorName.trim(),
            proofUrl: input.proofUrl?.trim(),
          }),
        }
      );
      const data = await res.json();
      if (res.ok && data?.tokenRecord) {
        tokenRecord = data.tokenRecord as LandlordConfirmationTokenRecord;
        token = data.confirmationToken as string;
      }
    } catch {
      // Static fallback below
    }

    if (!tokenRecord) {
      token = `lld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      const landlordObj = landlords.find((l) => l.landlordId === target.landlordBankUnlocked?.landlordId);
      tokenRecord = {
        token,
        bookingReference: target.bookingReference,
        propertyId: target.propertyId,
        propertyTitle: target.propertyTitle,
        roomId: target.roomId || 'unit',
        roomNumber: target.roomNumber || 'Room Unit',
        expectedRentKobo: target.breakdown.yearlyRentKobo,
        amountTransferredKobo: amountKobo,
        transferReference: input.transferReference.trim(),
        transferDate: input.transferDate,
        depositorName: input.depositorName.trim(),
        studentName: target.studentName,
        landlordName: target.landlordBankUnlocked?.landlordName || landlordObj?.fullName || 'Verified Landlord',
        landlordPhone: landlordObj?.phone || '',
        expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
        createdAt: now,
      };
    }

    const report = {
      reportId: `lpr_${Date.now().toString().slice(-6)}`,
      bookingReference: target.bookingReference,
      roomId: target.roomId || 'unit',
      studentUid: target.studentUid,
      landlordId: target.landlordBankUnlocked?.landlordId,
      expectedRentKobo: target.breakdown.yearlyRentKobo,
      amountTransferredKobo: amountKobo,
      transferReference: input.transferReference.trim(),
      transferDate: input.transferDate,
      depositorName: input.depositorName.trim(),
      proofUrl: input.proofUrl?.trim(),
      verificationStatus: 'pending_landlord_confirmation' as const,
      createdAt: now,
    };

    setConfirmationTokens((prev) => [tokenRecord!, ...prev]);
    setBookings((prev) =>
      prev.map((b) =>
        b.bookingReference === input.bookingReference
          ? {
              ...b,
              status: 'Rent Payment Verification',
              landlordPaymentReport: report,
              confirmationToken: token,
              updatedAt: now,
            }
          : b
      )
    );
    if (target.reservationId) {
      setReservations((prev) =>
        prev.map((r) =>
          r.reservationId === target.reservationId
            ? { ...r, status: 'payment_verification', lockPausedForVerification: true, updatedAt: now }
            : r
        )
      );
      setActiveReservation((curr) =>
        curr && curr.reservationId === target.reservationId
          ? { ...curr, status: 'payment_verification', lockPausedForVerification: true, updatedAt: now }
          : curr
      );
    }

    setNotificationLogs((prev) => [
      {
        logId: `nlog_${Date.now().toString().slice(-6)}`,
        recipientPhone: tokenRecord!.landlordPhone,
        recipientName: `${tokenRecord!.landlordName} (Landlord)`,
        channel: 'whatsapp',
        templateName: 'landlord_confirm_rent_token',
        relatedBookingRef: target.bookingReference,
        status: 'unconfigured',
        retryCount: 0,
        lastError: 'WhatsApp API key unconfigured; single-use verification link generated for share/preview.',
        createdAt: now,
        updatedAt: now,
      },
      ...prev,
    ]);

    pushNotification(
      target.studentUid,
      'student',
      `Rent Transfer Reported — ${target.bookingReference}`,
      `Direct transfer ref ${report.transferReference} recorded. Room lock paused pending ${tokenRecord.landlordName} confirmation.`,
      { relatedBookingRef: target.bookingReference, relatedPropertyId: target.propertyId, category: 'payment' }
    );
    pushNotification(
      'demo_tech_manager',
      'super_admin',
      `Direct Rent Verification Pending — ${target.bookingReference}`,
      `${target.studentName} reported ₦${(amountKobo / 100).toLocaleString()} transfer (${report.transferReference}) for ${target.roomNumber}.`,
      { relatedBookingRef: target.bookingReference, relatedPropertyId: target.propertyId, category: 'payment' }
    );
    appendAudit(
      'RENT_TRANSFER_REPORTED',
      'booking',
      target.bookingReference,
      `Student submitted direct rent transfer ${report.transferReference}; generated single-use landlord confirmation token.`
    );
    showToast('success', 'Direct rent payment proof submitted & landlord verification link generated.');
    return { ok: true, confirmationToken: token, tokenRecord };
  };

  // Single-Use Landlord Confirmation (zero login required)
  const confirmLandlordPaymentByToken = async (
    token: string,
    decision: 'confirmed' | 'disputed',
    note?: string
  ): Promise<{ ok: boolean; tokenRecord?: LandlordConfirmationTokenRecord; error?: string }> => {
    let serverTokenRecord: LandlordConfirmationTokenRecord | undefined;
    try {
      const res = await fetch(`/api/landlord-confirm/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, note }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data?.error || 'This confirmation link has already been used.' };
      }
      serverTokenRecord = data.tokenRecord as LandlordConfirmationTokenRecord;
    } catch {
      // Fallback to client validation
    }

    const localRecord = confirmationTokens.find((t) => t.token === token) || serverTokenRecord;
    if (!serverTokenRecord) {
      const check = validateSingleUseLandlordToken(localRecord);
      if (!check.valid || !localRecord) {
        return { ok: false, error: check.reason || 'Confirmation token is invalid or consumed.' };
      }
    }

    const now = new Date().toISOString();
    const updatedToken: LandlordConfirmationTokenRecord = {
      ...(localRecord || serverTokenRecord!),
      usedAt: serverTokenRecord?.usedAt || now,
      decision,
      decisionNote: note?.trim() || undefined,
    };

    setConfirmationTokens((prev) => {
      const exists = prev.some((t) => t.token === token);
      return exists
        ? prev.map((t) => (t.token === token ? updatedToken : t))
        : [updatedToken, ...prev];
    });

    setBookings((prev) =>
      prev.map((b) => {
        if (b.bookingReference !== updatedToken.bookingReference) return b;
        return {
          ...b,
          status: decision === 'confirmed' ? 'Confirmed' : 'Under SUG Review',
          confirmedAt: decision === 'confirmed' ? now : b.confirmedAt,
          landlordPaymentReport: b.landlordPaymentReport
            ? {
                ...b.landlordPaymentReport,
                verificationStatus: decision === 'confirmed' ? 'confirmed' : 'disputed',
                verifiedBy: `${updatedToken.landlordName} (Token)`,
                verifiedAt: now,
              }
            : undefined,
          updatedAt: now,
        };
      })
    );

    setProperties((prev) =>
      prev.map((p) => {
        if (p.propertyId !== updatedToken.propertyId) return p;
        const nextRooms = p.rooms.map((rm) =>
          rm.roomId === updatedToken.roomId
            ? {
                ...rm,
                status: (decision === 'confirmed' ? 'Occupied' : 'Available') as RoomStatus,
                updatedAt: now,
              }
            : rm
        );
        return syncPropertyRoomSummary(p, nextRooms);
      })
    );

    setReservations((prev) =>
      prev.map((r) =>
        r.roomId === updatedToken.roomId && r.status !== 'released'
          ? { ...r, status: decision === 'confirmed' ? 'confirmed' : 'released', updatedAt: now }
          : r
      )
    );

    appendAudit(
      decision === 'confirmed' ? 'LANDLORD_TOKEN_CONFIRMED' : 'LANDLORD_TOKEN_DISPUTED',
      'booking',
      updatedToken.bookingReference,
      `${updatedToken.landlordName} ${decision} rent transfer for ${updatedToken.roomNumber} via single-use link.`
    );
    return { ok: true, tokenRecord: updatedToken };
  };

  // Admin Fallback Confirmation for Direct Rent Transfers
  const adminVerifyDirectRentPayment = async (
    bookingReference: string,
    decision: 'confirmed' | 'disputed',
    note?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      return { ok: false, error: 'Only Super Admin can run fallback landlord payment confirmation.' };
    }
    const target = bookings.find((b) => b.bookingReference === bookingReference);
    if (!target) return { ok: false, error: 'Booking not found.' };

    try {
      await fetch(`/api/admin/landlord-confirm/${encodeURIComponent(bookingReference)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, note, adminName: currentUser.fullName }),
      });
    } catch {
      // Offline / static host fallback
    }

    const now = new Date().toISOString();
    setBookings((prev) =>
      prev.map((b) =>
        b.bookingReference === bookingReference
          ? {
              ...b,
              status: decision === 'confirmed' ? 'Confirmed' : 'Under SUG Review',
              confirmedAt: decision === 'confirmed' ? now : b.confirmedAt,
              landlordPaymentReport: b.landlordPaymentReport
                ? {
                    ...b.landlordPaymentReport,
                    verificationStatus: decision === 'confirmed' ? 'admin_verified' : 'disputed',
                    verifiedBy: `${currentUser.fullName} (Admin Fallback)`,
                    verifiedAt: now,
                  }
                : undefined,
              updatedAt: now,
            }
          : b
      )
    );

    if (target.roomId) {
      setProperties((prev) =>
        prev.map((p) => {
          if (p.propertyId !== target.propertyId) return p;
          const nextRooms = p.rooms.map((rm) =>
            rm.roomId === target.roomId
              ? {
                  ...rm,
                  status: (decision === 'confirmed' ? 'Occupied' : 'Available') as RoomStatus,
                  updatedAt: now,
                }
              : rm
          );
          return syncPropertyRoomSummary(p, nextRooms);
        })
      );
    }

    appendAudit(
      decision === 'confirmed' ? 'ADMIN_RENT_CONFIRMED' : 'ADMIN_RENT_FLAGGED',
      'booking',
      bookingReference,
      `Super Admin fallback verification marked ${bookingReference} as ${decision}.`
    );
    showToast(
      decision === 'confirmed' ? 'success' : 'info',
      decision === 'confirmed'
        ? 'Direct rent transfer verified; room marked Occupied.'
        : 'Transfer flagged for SUG & Admin dispute review.'
    );
    return { ok: true };
  };

  const submitInspectionContactInfo = async (input: {
    bookingId: string;
    fullName: string;
    phoneNumber: string;
    whatsappOrAltPhone: string;
    preferredDate: string;
    preferredTimeSlot: string;
    campusMeetupPoint?: string;
    notesForAgent?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const check = validateInspectionContact(input);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }

    const target = bookings.find((b) => b.bookingId === input.bookingId);
    if (!target) {
      return { ok: false, error: 'Booking record not found.' };
    }

    const now = new Date().toISOString();
    const contactPayload: InspectionContactDetails = {
      fullName: input.fullName.trim(),
      phoneNumber: input.phoneNumber.trim(),
      whatsappOrAltPhone: input.whatsappOrAltPhone.trim(),
      preferredTimeSlot: input.preferredTimeSlot.trim(),
      campusMeetupPoint: input.campusMeetupPoint?.trim() || 'Direct at Lodge Axis (Uturu)',
      notesForAgent: input.notesForAgent?.trim() || undefined,
      submittedAt: now,
    };

    try {
      await fetch('/api/bookings/inspection-contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingReference: target.bookingReference,
          preferredDate: input.preferredDate,
          ...contactPayload,
        }),
      });
    } catch {
      // Offline fallback
    }

    setBookings((prev) =>
      prev.map((b) =>
        b.bookingId === input.bookingId
          ? {
              ...b,
              inspectionRequested: true,
              inspectionDate: input.preferredDate || b.inspectionDate,
              inspectionTimeSlot: contactPayload.preferredTimeSlot,
              inspectionContact: contactPayload,
              inspectionStatus: 'Scheduled',
              updatedAt: now,
            }
          : b
      )
    );

    if (target.agentPhone) {
      await smsProvider.sendSms({
        toPhone: target.agentPhone,
        message: `ABSU LodgeSafe Alert: ${contactPayload.fullName} (${contactPayload.phoneNumber}) requested optional inspection for ${target.propertyTitle} on ${input.preferredDate} (${contactPayload.preferredTimeSlot}).`,
        reference: target.bookingReference,
      });
    }

    pushNotification(
      target.agentUid,
      'agent',
      `Optional Inspection Requested — ${target.bookingReference}`,
      `Student ${contactPayload.fullName} | Phone: ${contactPayload.phoneNumber} | Date: ${input.preferredDate} (${contactPayload.preferredTimeSlot}).`,
      {
        relatedBookingRef: target.bookingReference,
        relatedPropertyId: target.propertyId,
        category: 'inspection',
      }
    );
    appendAudit(
      'INSPECTION_SCHEDULED',
      'booking',
      target.bookingReference,
      `Student scheduled optional inspection on ${input.preferredDate} (${contactPayload.preferredTimeSlot}).`
    );
    showToast('success', 'Optional inspection schedule sent to your agent.');
    return { ok: true };
  };

  const confirmLodgeAndReleaseFunds = async (
    bookingId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || currentUser.role !== 'student') {
      return { ok: false, error: 'Only the booking student can finalize settlement release.' };
    }
    const target = bookings.find((b) => b.bookingId === bookingId);
    if (!target) return { ok: false, error: 'Booking not found.' };
    if (target.studentUid !== currentUser.uid) {
      return { ok: false, error: 'Students can only confirm their own bookings.' };
    }

    if (target.inspectionRequested) {
      const gate = isInspectionConfirmationEligible(target.inspectionDate, target.inspectionTimeSlot);
      if (!gate.eligible) {
        return {
          ok: false,
          error: `Confirmation unlocks on your scheduled inspection time (${gate.unlocksAtLabel}).`,
        };
      }
    }

    const check = canTransitionBooking(target.status, 'Confirmed', 'student');
    if (!check.allowed && target.status !== 'Confirmed') return { ok: false, error: check.reason };

    const now = new Date().toISOString();
    const authCode = `TRF-STL-${Date.now().toString().slice(-6)}`;

    setBookings((prev) =>
      prev.map((b) =>
        b.bookingId === bookingId
          ? {
              ...b,
              status: 'Settled',
              paymentStatus: 'Settled',
              paymentHoldStatus: 'settled',
              inspectionStatus: 'Completed',
              confirmedAt: b.confirmedAt || now,
              settlementAuthorizationCode: authCode,
              updatedAt: now,
            }
          : b
      )
    );
    setTransactions((prev) =>
      prev.map((t) =>
        t.bookingId === bookingId ? { ...t, status: 'settled', updatedAt: now } : t
      )
    );

    const newTransfers: SettlementTransferRecord[] = [
      {
        settlementId: `stl_${Date.now()}_agt`,
        bookingId: target.bookingId,
        bookingReference: target.bookingReference,
        recipientType: 'agent',
        recipientName: target.agentName,
        amountKobo: target.breakdown.agentEarningsKobo,
        transferCode: `${authCode}-AGT`,
        status: 'successful',
        retryCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        settlementId: `stl_${Date.now()}_sug`,
        bookingId: target.bookingId,
        bookingReference: target.bookingReference,
        recipientType: 'sug',
        recipientName: 'ABSU SUG Accommodation Treasury',
        amountKobo: target.breakdown.sugAllocationKobo,
        transferCode: `${authCode}-SUG`,
        status: 'successful',
        retryCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        settlementId: `stl_${Date.now()}_plt`,
        bookingId: target.bookingId,
        bookingReference: target.bookingReference,
        recipientType: 'platform',
        recipientName: 'Technical Team (25% Agent Fee Share)',
        amountKobo: target.breakdown.platformAgentShareKobo,
        transferCode: `${authCode}-TECH`,
        status: 'successful',
        retryCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        settlementId: `stl_${Date.now()}_inf`,
        bookingId: target.bookingId,
        bookingReference: target.bookingReference,
        recipientType: 'infrastructure',
        recipientName: 'Inspection Fee (100%)',
        amountKobo: target.breakdown.infrastructureFeeKobo,
        transferCode: `${authCode}-INF`,
        status: 'successful',
        retryCount: 0,
        createdAt: now,
        updatedAt: now,
      },
    ];
    setSettlements((prev) => [...newTransfers, ...prev]);

    setProperties((prev) =>
      prev.map((p) => {
        if (p.propertyId !== target.propertyId) return p;
        if (target.roomId) {
          const nextRooms = p.rooms.map((rm) =>
            rm.roomId === target.roomId ? { ...rm, status: 'Occupied' as RoomStatus, updatedAt: now } : rm
          );
          return syncPropertyRoomSummary(p, nextRooms);
        }
        const nextRooms = Math.max(0, p.availableRooms - 1);
        return {
          ...p,
          availableRooms: nextRooms,
          availabilityStatus: nextRooms === 0 ? 'Unavailable' : p.availabilityStatus,
          lodgeStatus: nextRooms === 0 ? 'Taken' : p.lodgeStatus,
        };
      })
    );

    appendAudit(
      'BOOKING_CONFIRMED_SETTLED',
      'booking',
      target.bookingReference,
      `Finalized booking (${authCode}); 40/35/25 Agent Fee + 100% Inspection Fee settled.`
    );
    showToast('success', 'Booking finalized and 40/35/25 Agent Fee + Inspection Fee splits settled.');
    return { ok: true };
  };

  const submitRefundDispute = (input: {
    bookingId: string;
    reason: DisputeReason;
    description: string;
    inspectionDate: string;
    evidenceFileName?: string;
  }): { ok: boolean; error?: string } => {
    if (!currentUser || currentUser.role !== 'student') {
      return { ok: false, error: 'Only the booking student can request a refund.' };
    }
    const target = bookings.find((b) => b.bookingId === input.bookingId);
    if (!target) return { ok: false, error: 'Booking not found.' };

    const check = canTransitionBooking(target.status, 'Dispute Requested', 'student');
    if (!check.allowed) return { ok: false, error: check.reason };

    const now = new Date().toISOString();
    const disputeId = `dsp_${Date.now().toString().slice(-6)}`;
    const refundId = `ref_${Date.now().toString().slice(-6)}`;

    const newDispute: DisputeCase = {
      disputeId,
      bookingId: target.bookingId,
      bookingReference: target.bookingReference,
      propertyTitle: target.propertyTitle,
      studentUid: target.studentUid,
      studentName: target.studentName,
      agentUid: target.agentUid,
      agentName: target.agentName,
      amountPaidKobo: target.breakdown.totalPayableKobo,
      reason: input.reason,
      description: input.description.trim(),
      evidenceFileName: input.evidenceFileName,
      inspectionDate: input.inspectionDate,
      status: 'Under SUG Review',
      history: [
        {
          timestamp: now,
          actor: `${currentUser.fullName} (Student)`,
          note: `Requested refund: ${input.reason}`,
        },
        {
          timestamp: now,
          actor: 'System Hold Lock',
          note: 'Payment locked as refund_pending; 48h auto-split disabled.',
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    const newRefund: RefundRecord = {
      refundId,
      bookingId: target.bookingId,
      bookingReference: target.bookingReference,
      studentUid: target.studentUid,
      amountKobo: target.breakdown.totalPayableKobo,
      reason: input.reason,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    setDisputes((prev) => [newDispute, ...prev]);
    setRefunds((prev) => [newRefund, ...prev]);
    setBookings((prev) =>
      prev.map((b) =>
        b.bookingId === target.bookingId
          ? {
              ...b,
              status: 'Under SUG Review',
              paymentStatus: 'Refund Pending',
              paymentHoldStatus: 'refund_pending',
              inspectionStatus: 'Disputed',
              updatedAt: now,
            }
          : b
      )
    );
    setTransactions((prev) =>
      prev.map((t) =>
        t.bookingId === target.bookingId ? { ...t, status: 'refund_pending', updatedAt: now } : t
      )
    );

    pushNotification(
      target.studentUid,
      'student',
      `Refund Request Locked — ${target.bookingReference}`,
      `Platform charges (₦${(target.breakdown.totalPayableKobo / 100).toLocaleString()}) are locked under Refund Pending.`,
      { relatedBookingRef: target.bookingReference, relatedPropertyId: target.propertyId, relatedDisputeId: disputeId, category: 'dispute' }
    );
    pushNotification(
      'demo_sug_president',
      'sug_admin',
      `Dispute Filed — ${target.bookingReference}`,
      `${target.studentName} reported "${input.reason}" on ${target.propertyTitle}.`,
      { relatedBookingRef: target.bookingReference, relatedPropertyId: target.propertyId, relatedDisputeId: disputeId, category: 'dispute' }
    );
    appendAudit(
      'REFUND_REQUESTED_HOLD_LOCKED',
      'refund',
      refundId,
      `Locked booking ${target.bookingReference} under refund_pending: ${input.reason}`
    );
    showToast('info', 'Complaint & refund lock submitted.');
    return { ok: true };
  };

  const resolveDisputeAsSug = (input: {
    disputeId: string;
    action: 'approve_refund' | 'reject_refund' | 'request_evidence' | 'escalate' | 'close';
    note: string;
  }): { ok: boolean; error?: string } => {
    if (!currentUser || (!isSugAdminRole(currentUser.role) && !isSuperAdminRole(currentUser.role))) {
      return { ok: false, error: 'Only SUG Admin or Super Admin can review complaints.' };
    }
    const dispute = disputes.find((d) => d.disputeId === input.disputeId);
    if (!dispute) return { ok: false, error: 'Dispute case not found.' };

    const now = new Date().toISOString();
    const statusMap: Record<typeof input.action, DisputeStatus> = {
      approve_refund: 'Refund Approved',
      reject_refund: 'Refund Rejected',
      request_evidence: 'Under SUG Review',
      escalate: 'Escalated',
      close: 'Closed',
    };
    const nextDisputeStatus = statusMap[input.action];

    setDisputes((prev) =>
      prev.map((d) =>
        d.disputeId === input.disputeId
          ? {
              ...d,
              status: nextDisputeStatus,
              resolutionNote: input.note,
              decidedBy: currentUser.fullName,
              history: [...d.history, { timestamp: now, actor: currentUser.fullName, note: `${nextDisputeStatus}: ${input.note}` }],
              updatedAt: now,
            }
          : d
      )
    );

    if (input.action === 'approve_refund') {
      setBookings((prev) =>
        prev.map((b) =>
          b.bookingId === dispute.bookingId ? { ...b, status: 'Refund Approved', updatedAt: now } : b
        )
      );
    } else if (input.action === 'reject_refund') {
      setBookings((prev) =>
        prev.map((b) =>
          b.bookingId === dispute.bookingId
            ? { ...b, status: 'Awaiting Direct Rent Transfer', paymentStatus: 'Held', paymentHoldStatus: 'held', updatedAt: now }
            : b
        )
      );
    }

    appendAudit(`DISPUTE_${input.action.toUpperCase()}`, 'dispute', dispute.disputeId, `${nextDisputeStatus} on ${dispute.bookingReference}.`);
    showToast('success', `Complaint updated: ${nextDisputeStatus}.`);
    return { ok: true };
  };

  const processApprovedRefund = (
    bookingId: string,
    simulatedOutcome: 'processed' | 'pending' | 'failed' = 'processed'
  ): { ok: boolean; error?: string } => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      return { ok: false, error: 'Only Super Admin can execute or retry Paystack refunds.' };
    }
    const target = bookings.find((b) => b.bookingId === bookingId);
    if (!target) return { ok: false, error: 'Booking not found.' };
    const now = new Date().toISOString();

    if (simulatedOutcome === 'failed') {
      setRefunds((prev) =>
        prev.map((r) =>
          r.bookingId === bookingId ? { ...r, status: 'failed', failureReason: 'Paystack API timeout — retry ready', updatedAt: now } : r
        )
      );
      showToast('error', `Refund failed for ${target.bookingReference}.`);
      return { ok: false, error: 'Paystack refund failed.' };
    }

    setBookings((prev) =>
      prev.map((b) =>
        b.bookingId === bookingId
          ? { ...b, status: 'Refunded', paymentStatus: 'Refunded', paymentHoldStatus: 'refunded', updatedAt: now }
          : b
      )
    );
    setTransactions((prev) =>
      prev.map((t) =>
        t.bookingId === bookingId ? { ...t, status: 'refunded', updatedAt: now } : t
      )
    );
    setRefunds((prev) =>
      prev.map((r) =>
        r.bookingId === bookingId
          ? { ...r, status: 'processed', paystackRefundRef: `PS_REF_${Date.now().toString().slice(-6)}`, failureReason: undefined, updatedAt: now }
          : r
      )
    );
    setCommissionAllocations((prev) =>
      prev.map((a) => (a.bookingReference === target.bookingReference ? { ...a, payoutStatus: 'reversed' } : a))
    );
    appendAudit('PAYSTACK_REFUND_PROCESSED', 'refund', target.bookingReference, `Refunded ${target.bookingReference}.`);
    showToast('success', `Refund processed for ${target.bookingReference}.`);
    return { ok: true };
  };

  const triggerProcessSplitsAsSuperAdmin = (): { processedCount: number; failedCount: number } => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      showToast('error', 'Only Super Admin can run the 48-hour settlement job.');
      return { processedCount: 0, failedCount: 0 };
    }
    const now = new Date();
    const nowIso = now.toISOString();
    const eligible = bookings.filter((b) => {
      if (b.paymentHoldStatus !== 'held' || !b.splitAt) return false;
      if (b.paymentStatus === 'Refund Pending' || b.status === 'Under SUG Review' || b.status === 'Refunded') return false;
      return new Date(b.splitAt).getTime() <= now.getTime();
    });

    if (eligible.length === 0) {
      showToast('info', 'No held bookings have passed their 48-hour release timestamp yet.');
      return { processedCount: 0, failedCount: 0 };
    }

    const newTransfers: SettlementTransferRecord[] = [];
    const eligibleIds = new Set(eligible.map((e) => e.bookingId));

    for (const bk of eligible) {
      const code = `TRF-48H-${bk.bookingReference.slice(-4)}`;
      newTransfers.push(
        {
          settlementId: `stl_${bk.bookingId}_agt`,
          bookingId: bk.bookingId,
          bookingReference: bk.bookingReference,
          recipientType: 'agent',
          recipientName: bk.agentName,
          amountKobo: bk.breakdown.agentEarningsKobo,
          transferCode: `${code}-AGT`,
          status: 'successful',
          retryCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          settlementId: `stl_${bk.bookingId}_sug`,
          bookingId: bk.bookingId,
          bookingReference: bk.bookingReference,
          recipientType: 'sug',
          recipientName: 'ABSU SUG Accommodation Treasury',
          amountKobo: bk.breakdown.sugAllocationKobo,
          transferCode: `${code}-SUG`,
          status: 'successful',
          retryCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          settlementId: `stl_${bk.bookingId}_plt`,
          bookingId: bk.bookingId,
          bookingReference: bk.bookingReference,
          recipientType: 'platform',
          recipientName: 'Technical Team (25% Agent Fee Share)',
          amountKobo: bk.breakdown.platformAgentShareKobo,
          transferCode: `${code}-TECH`,
          status: 'successful',
          retryCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          settlementId: `stl_${bk.bookingId}_inf`,
          bookingId: bk.bookingId,
          bookingReference: bk.bookingReference,
          recipientType: 'infrastructure',
          recipientName: 'Inspection Fee (100%)',
          amountKobo: bk.breakdown.infrastructureFeeKobo,
          transferCode: `${code}-INF`,
          status: 'successful',
          retryCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );
    }

    setBookings((prev) =>
      prev.map((b) =>
        eligibleIds.has(b.bookingId)
          ? {
              ...b,
              status: 'Settled',
              paymentStatus: 'Settled',
              paymentHoldStatus: 'settled',
              autoConfirmed: true,
              confirmedAt: b.confirmedAt || nowIso,
              settlementAuthorizationCode: `TRF-48H-${b.bookingReference.slice(-4)}`,
              updatedAt: nowIso,
            }
          : b
      )
    );
    setSettlements((prev) => [...newTransfers, ...prev]);
    setCommissionAllocations((prev) =>
      prev.map((a) =>
        eligible.some((e) => e.bookingReference === a.bookingReference)
          ? { ...a, payoutStatus: 'paid' }
          : a
      )
    );
    appendAudit('48H_SPLITS_EXECUTED', 'settlement', `batch_${Date.now()}`, `Settled ${eligible.length} booking(s).`);
    showToast('success', `Processed 48-hour splits for ${eligible.length} eligible booking(s).`);
    return { processedCount: eligible.length, failedCount: 0 };
  };

  const retrySettlementTransferAsSuperAdmin = (settlementId: string): { ok: boolean; error?: string } => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      return { ok: false, error: 'Only Super Admin can retry failed transfers.' };
    }
    const target = settlements.find((s) => s.settlementId === settlementId);
    if (!target) return { ok: false, error: 'Settlement record not found.' };
    if (target.retryCount >= 3) return { ok: false, error: 'Max 3 retries reached.' };
    const now = new Date().toISOString();
    setSettlements((prev) =>
      prev.map((s) =>
        s.settlementId === settlementId
          ? { ...s, status: 'successful', retryCount: s.retryCount + 1, failureReason: undefined, updatedAt: now }
          : s
      )
    );
    showToast('success', `Transfer retry succeeded for ${target.bookingReference}.`);
    return { ok: true };
  };

  const createLandlordRecord = (input: {
    fullName: string;
    phone: string;
    whatsappNumber?: string;
    bankName: string;
    accountNumber: string;
    accountName: string;
    consentDocUrl?: string;
  }): { ok: boolean; landlord?: LandlordRecord; error?: string } => {
    if (!currentUser || (currentUser.role !== 'agent' && !isSuperAdminRole(currentUser.role))) {
      return { ok: false, error: 'Only verified agents or Super Admin can register landlords.' };
    }
    const nubanCheck = validateNubanAccountNumber(input.accountNumber);
    if (!nubanCheck.valid) return { ok: false, error: nubanCheck.error };
    if (!input.fullName.trim() || !input.phone.trim() || !input.bankName.trim() || !input.accountName.trim()) {
      return { ok: false, error: 'All landlord profile and bank account fields are required.' };
    }
    const agentObj = agents.find((a) => a.ownerUid === currentUser.uid);
    const now = new Date().toISOString();
    const record: LandlordRecord = {
      landlordId: `lld_${Date.now().toString().slice(-6)}`,
      agentId: agentObj?.agentId || 'admin',
      agentUid: currentUser.uid,
      fullName: input.fullName.trim(),
      phone: input.phone.trim(),
      whatsappNumber: input.whatsappNumber?.trim() || input.phone.trim(),
      bankName: input.bankName.trim(),
      accountNumber: input.accountNumber.replace(/\s+/g, ''),
      accountName: input.accountName.trim(),
      verificationStatus: isSuperAdminRole(currentUser.role) ? 'Verified' : 'Verified',
      consentDocUrl: input.consentDocUrl?.trim() || 'Signed_Landlord_Consent.pdf',
      bankLocked: true,
      createdAt: now,
      updatedAt: now,
    };
    setLandlords((prev) => [record, ...prev]);
    appendAudit('LANDLORD_REGISTERED', 'landlord', record.landlordId, `Registered landlord ${record.fullName} (NUBAN locked).`);
    showToast('success', `Landlord ${record.fullName} registered (No login account required).`);
    return { ok: true, landlord: record };
  };

  const submitLandlordBankChangeRequest = (input: {
    landlordId: string;
    bankName: string;
    accountNumber: string;
    accountName: string;
    reason: string;
  }): { ok: boolean; error?: string } => {
    if (!currentUser) return { ok: false, error: 'Sign in required.' };
    const landlord = landlords.find((l) => l.landlordId === input.landlordId);
    if (!landlord) return { ok: false, error: 'Landlord record not found.' };
    const nuban = validateNubanAccountNumber(input.accountNumber);
    if (!nuban.valid) return { ok: false, error: nuban.error };
    if (!input.reason.trim()) return { ok: false, error: 'Please explain why the landlord bank account is changing.' };

    const agentObj = agents.find((a) => a.ownerUid === currentUser.uid);
    const req: LandlordBankChangeRequest = {
      requestId: `bcr_${Date.now().toString().slice(-6)}`,
      landlordId: landlord.landlordId,
      landlordName: landlord.fullName,
      requestedByAgentId: agentObj?.agentId || currentUser.uid,
      requestedByAgentName: currentUser.fullName,
      oldBank: {
        bankName: landlord.bankName,
        accountNumber: landlord.accountNumber,
        accountName: landlord.accountName,
      },
      newBank: {
        bankName: input.bankName.trim(),
        accountNumber: input.accountNumber.replace(/\s+/g, ''),
        accountName: input.accountName.trim(),
      },
      reason: input.reason.trim(),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    setBankChangeRequests((prev) => [req, ...prev]);
    pushNotification(
      'demo_tech_manager',
      'super_admin',
      `Landlord Bank Change Request — ${landlord.fullName}`,
      `${currentUser.fullName} requested updating ${landlord.fullName}'s locked bank details to ${req.newBank.bankName} (${req.newBank.accountNumber}).`
    );
    appendAudit('BANK_CHANGE_REQUESTED', 'landlord', landlord.landlordId, `Submitted bank change request ${req.requestId} for ${landlord.fullName}.`);
    showToast('info', 'Bank change request sent to Super Admin (direct overwrite blocked).');
    return { ok: true };
  };

  const reviewBankChangeRequestAsAdmin = async (
    requestId: string,
    decision: 'approved' | 'rejected'
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      return { ok: false, error: 'Only Super Admin can approve or reject landlord bank changes.' };
    }
    const target = bankChangeRequests.find((r) => r.requestId === requestId);
    if (!target) return { ok: false, error: 'Bank change request not found.' };
    try {
      await fetch(`/api/admin/bank-changes/${encodeURIComponent(requestId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, adminName: currentUser.fullName }),
      });
    } catch {
      // Static host fallback
    }
    const now = new Date().toISOString();
    setBankChangeRequests((prev) =>
      prev.map((r) =>
        r.requestId === requestId
          ? { ...r, status: decision, reviewedBy: currentUser.fullName, reviewedAt: now }
          : r
      )
    );
    if (decision === 'approved') {
      setLandlords((prev) =>
        prev.map((l) =>
          l.landlordId === target.landlordId
            ? {
                ...l,
                bankName: target.newBank.bankName,
                accountNumber: target.newBank.accountNumber,
                accountName: target.newBank.accountName,
                updatedAt: now,
              }
            : l
        )
      );
    }
    appendAudit(
      decision === 'approved' ? 'BANK_CHANGE_APPROVED' : 'BANK_CHANGE_REJECTED',
      'landlord',
      target.landlordId,
      `Super Admin ${decision} bank change ${requestId} for ${target.landlordName}.`
    );
    showToast('success', `Landlord bank change ${decision}.`);
    return { ok: true };
  };

  const retryNotificationLogAsAdmin = async (logId: string): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      return { ok: false, error: 'Only Super Admin can retry failed notification deliveries.' };
    }
    try {
      await fetch(`/api/admin/notifications/${encodeURIComponent(logId)}/retry`, {
        method: 'POST',
      });
    } catch {
      // Offline fallback
    }
    const now = new Date().toISOString();
    setNotificationLogs((prev) =>
      prev.map((n) =>
        n.logId === logId ? { ...n, retryCount: n.retryCount + 1, updatedAt: now } : n
      )
    );
    showToast('info', 'Retry logged (configure WHATSAPP_API_TOKEN for live WhatsApp delivery).');
    return { ok: true };
  };

  const normalizeCanonicalCategory = (rawType: string): string => {
    const lower = rawType.trim().toLowerCase();
    if (lower.includes('single')) return 'Single Room';
    if (lower.includes('2') || lower.includes('two')) return 'Two-Bedroom';
    if (lower.includes('shared') || lower.includes('face') || lower.includes('hostel')) {
      return 'Shared Hostel';
    }
    if (lower.includes('apartment') || lower.includes('flat') || lower.includes('3')) {
      return 'Apartment';
    }
    return 'Self-Contain';
  };

  const resolveApprovedAgentProfile = async (
    supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
    authUid: string
  ): Promise<
    | { ok: true; agentId: string; fullName: string; applicationStatus: string }
    | { ok: false; error: string }
  > => {
    const { data: agentRow, error: agentErr } = await supabase
      .from('agents')
      .select('*')
      .eq('user_id', authUid)
      .limit(1)
      .maybeSingle();

    if (agentErr) {
      return {
        ok: false,
        error: `Could not verify your agent profile from agents table: ${agentErr.message}`,
      };
    }

    if (!agentRow || !(agentRow as Record<string, unknown>).id) {
      return {
        ok: false,
        error:
          'No matching agent profile was found in the agents table for your account. Complete agent onboarding before creating a lodge.',
      };
    }

    const row = agentRow as Record<string, unknown>;
    const rawStatus = String(row.application_status ?? row.status ?? '')
      .trim()
      .toLowerCase();

    if (rawStatus !== 'approved') {
      return {
        ok: false,
        error: `Your agent profile status is "${rawStatus || 'pending'}". Only approved agents can create or submit lodges.`,
      };
    }

    return {
      ok: true,
      agentId: String(row.id),
      fullName: String(row.full_name || currentUser?.fullName || 'ABSU Agent'),
      applicationStatus: rawStatus,
    };
  };

  const upsertPropertyRowResilient = async (
    supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
    propertyUuid: string,
    insertPayloadInput: Record<string, unknown>,
    updatePayloadInput: Record<string, unknown>,
    expectedAgentId?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const { data: existingRow, error: lookupErr } = await supabase
      .from('properties')
      .select('id, agent_id, verification_status')
      .eq('id', propertyUuid)
      .maybeSingle();

    if (lookupErr) {
      return {
        ok: false,
        error: `Failed checking existing property record (${propertyUuid}): ${lookupErr.message}`,
      };
    }

    let rowExists = Boolean(existingRow);
    if (existingRow) {
      const existingAgentId = String((existingRow as Record<string, unknown>).agent_id || '');
      if (
        currentUser?.role === 'agent' &&
        expectedAgentId &&
        existingAgentId &&
        existingAgentId !== expectedAgentId
      ) {
        return { ok: false, error: 'You cannot modify another agent’s lodge listing.' };
      }
    }

    const insertPayload: Record<string, unknown> = { ...insertPayloadInput };
    const updatePayload: Record<string, unknown> = { ...updatePayloadInput };
    const maxAttempts = Math.max(12, Object.keys(insertPayload).length + 2);

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const query = rowExists
        ? supabase.from('properties').update(updatePayload).eq('id', propertyUuid).select('id').single()
        : supabase.from('properties').insert(insertPayload).select('id').single();

      const { error } = await query;
      if (!error) return { ok: true };

      const msg = error.message || '';
      const missingCol = extractMissingColumnFromPgError(msg);
      if (missingCol && (missingCol in insertPayload || missingCol in updatePayload)) {
        delete insertPayload[missingCol];
        delete updatePayload[missingCol];
        continue;
      }

      if (error.code === '23505' && !rowExists) {
        rowExists = true;
        continue;
      }

      return { ok: false, error: msg || 'Failed saving lodge record to Supabase.' };
    }

    return { ok: false, error: 'Could not persist lodge record after column alignment retries.' };
  };

  const upsertPropertyMediaRowSafe = async (
    supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
    rawMediaPayload: Record<string, unknown>
  ): Promise<{ ok: boolean; error?: string }> => {
    const propertyId = String(rawMediaPayload.property_id || '');
    const storagePath = String(rawMediaPayload.storage_path || '');
    if (!propertyId || !storagePath) {
      return { ok: false, error: 'property_id and storage_path are required for property_media.' };
    }

    const { data: existingMedia, error: lookupErr } = await supabase
      .from('property_media')
      .select('id')
      .eq('property_id', propertyId)
      .eq('storage_path', storagePath)
      .limit(1)
      .maybeSingle();

    if (lookupErr) {
      return { ok: false, error: lookupErr.message };
    }

    const payload: Record<string, unknown> = { ...rawMediaPayload };
    let existingMediaId = existingMedia?.id
      ? String((existingMedia as Record<string, unknown>).id)
      : '';
    const maxAttempts = Math.max(10, Object.keys(payload).length + 2);

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const { error } = existingMediaId
        ? await supabase
            .from('property_media')
            .update(payload)
            .eq('id', existingMediaId)
        : await supabase.from('property_media').insert(payload);

      if (!error) return { ok: true };

      const missingCol = extractMissingColumnFromPgError(error.message);
      if (missingCol && missingCol in payload) {
        delete payload[missingCol];
        continue;
      }

      if (error.code === '23505' && !existingMediaId) {
        const retryLookup = await supabase
          .from('property_media')
          .select('id')
          .eq('property_id', propertyId)
          .eq('storage_path', storagePath)
          .limit(1)
          .maybeSingle();
        if (retryLookup.data?.id) {
          existingMediaId = String(retryLookup.data.id);
          continue;
        }
      }

      return { ok: false, error: error.message || 'Unable to persist property_media record.' };
    }

    return { ok: false, error: 'Unable to save property_media record after retries.' };
  };

  const ensureAgentDraftProperty = async (input: {
    propertyId: string;
    title?: string;
    accommodationType?: string;
    locationArea?: PropertyListing['locationArea'];
    preciseAddress?: string;
    yearlyRentNaira?: number;
    availableRooms?: number;
    description?: string;
    amenities?: string[];
    landlordName?: string;
    landlordPhone?: string;
    caretakerName?: string;
    caretakerPhone?: string;
  }): Promise<{ ok: boolean; propertyId?: string; error?: string }> => {
    if (!currentUser || (currentUser.role !== 'agent' && !isAnyAdminRole(currentUser.role))) {
      return { ok: false, error: 'Only registered agents can prepare a draft lodge for media upload.' };
    }
    if (!isValidUuid(input.propertyId)) {
      return {
        ok: false,
        error: `Draft lodge ID "${input.propertyId}" is not a valid UUID. Reset the form and try again.`,
      };
    }
    if (currentUser.isDemo) {
      return { ok: true, propertyId: input.propertyId };
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      return { ok: false, error: 'Supabase client is not configured.' };
    }

    const {
      data: { session },
      error: sessionErr,
    } = await supabase.auth.getSession();
    if (sessionErr || !session?.user?.id) {
      return { ok: false, error: 'Your login session has expired. Sign in again to upload media.' };
    }

    const authUid = session.user.id;
    let resolvedAgentId = '';
    let resolvedAgentName = currentUser.fullName || 'ABSU Agent';

    if (currentUser.role === 'agent') {
      const agentRes = await resolveApprovedAgentProfile(supabase, authUid);
      if (!agentRes.ok) {
        return { ok: false, error: agentRes.error };
      }
      resolvedAgentId = agentRes.agentId;
      resolvedAgentName = agentRes.fullName;
    } else {
      const existingLocal = properties.find((p) => p.propertyId === input.propertyId);
      resolvedAgentId = existingLocal?.agentId || '';
    }

    const { data: remoteRow, error: remoteErr } = await supabase
      .from('properties')
      .select('id, agent_id')
      .eq('id', input.propertyId)
      .maybeSingle();

    if (remoteErr) {
      return {
        ok: false,
        error: `Could not verify property draft row: ${remoteErr.message}`,
      };
    }

    if (remoteRow) {
      const rowAgentId = String((remoteRow as Record<string, unknown>).agent_id || '');
      if (
        currentUser.role === 'agent' &&
        resolvedAgentId &&
        rowAgentId &&
        rowAgentId !== resolvedAgentId
      ) {
        return { ok: false, error: 'You cannot upload media to another agent’s lodge.' };
      }
      return { ok: true, propertyId: input.propertyId };
    }

    if (!isValidUuid(resolvedAgentId)) {
      return {
        ok: false,
        error:
          'A valid agent profile UUID (agents.id) is required before creating a lodge in properties.',
      };
    }

    const lodgeTypeText = (input.accommodationType || '').trim() || 'Self Contain';
    const safeRentNaira = Math.max(10000, Number(input.yearlyRentNaira) || 150000);
    const yearlyRentKobo = nairaToKobo(safeRentNaira);
    const breakdown = calculateDirectBookingBreakdown(yearlyRentKobo, settings);
    const now = new Date().toISOString();
    const resolvedArea = resolveValidAreaLabel(input.locationArea || 'Uturu');
    const draftFields = {
      name: input.title?.trim() || 'Untitled Draft Lodge',
      description: input.description?.trim() || 'Draft lodge listing in progress.',
      accommodationType: lodgeTypeText,
      area: resolvedArea,
      address: input.preciseAddress?.trim() || 'Uturu (Draft Address Pending)',
      yearlyRentKobo,
      agentCommissionKobo: breakdown.agentCommissionKobo,
      availableRooms: Math.max(1, Number(input.availableRooms) || 1),
      amenities: input.amenities && input.amenities.length > 0 ? input.amenities : ['Borehole Water'],
      availabilityStatus: 'available' as const,
      verificationStatus: 'draft' as const,
      mapLat: null,
      mapLng: null,
      entranceVerified: false,
      coverImageUrl: null,
      videoTourUrl: null,
      electricityInfo: null,
      waterInfo: null,
      securityInfo: null,
      landlordName: input.landlordName?.trim() || null,
      landlordPhone: input.landlordPhone?.trim() || null,
      caretakerName: input.caretakerName?.trim() || null,
      caretakerPhone: input.caretakerPhone?.trim() || null,
      landlordAuthorizationDoc: null,
      roadMedia: [],
    };

    const insertPayload = buildLivePropertyInsertPayload({
      id: input.propertyId,
      agentId: resolvedAgentId,
      ...draftFields,
    });
    const updatePayload = buildLivePropertyUpdatePayload(draftFields);

    const upsertRes = await upsertPropertyRowResilient(
      supabase,
      input.propertyId,
      insertPayload,
      updatePayload,
      resolvedAgentId
    );
    if (!upsertRes.ok) {
      return { ok: false, error: upsertRes.error };
    }

    // Re-confirm persisted ownership before Storage RLS check runs
    const confirmRes = await supabase
      .from('properties')
      .select('id, agent_id')
      .eq('id', input.propertyId)
      .maybeSingle();
    if (confirmRes.error || !confirmRes.data) {
      return {
        ok: false,
        error: confirmRes.error?.message || 'Draft lodge UUID could not be confirmed in Supabase.',
      };
    }

    setProperties((prev) => {
      if (prev.some((p) => p.propertyId === input.propertyId)) return prev;
      const draftLodge: PropertyListing = {
        propertyId: input.propertyId,
        agentUid: authUid,
        agentId: resolvedAgentId,
        agentName: resolvedAgentName,
        title: draftFields.name,
        category: lodgeTypeText,
        accommodationType: lodgeTypeText,
        locationArea: resolvedArea,
        preciseAddress: draftFields.address,
        coordinates: { lat: 0, lng: 0 },
        entranceVerified: false,
        mapsVerificationStatus: 'Pending Pin Audit',
        yearlyRentKobo,
        agentCommissionKobo: breakdown.agentCommissionKobo,
        inspectionFeeKobo: settings.inspectionFeeKobo,
        availableRooms: draftFields.availableRooms,
        rooms: [],
        availabilityStatus: 'Available',
        lodgeStatus: 'Draft',
        verificationStatus: 'Pending Verification',
        featured: false,
        coverImageUrl: '',
        media: [],
        roadMedia: [],
        description: draftFields.description,
        amenities: draftFields.amenities,
        landlordName: draftFields.landlordName || '',
        landlordPhone: draftFields.landlordPhone || '',
        caretakerName: draftFields.caretakerName || '',
        caretakerPhone: draftFields.caretakerPhone || '',
        lastConfirmedAt: now,
        createdAt: now,
      };
      return [draftLodge, ...prev];
    });

    return { ok: true, propertyId: input.propertyId };
  };

  const saveDraftPropertyMediaItem = async (input: {
    propertyId: string;
    mediaId: string;
    type: 'image' | 'video';
    category: MediaCategory;
    storageBucket: StorageBucketName;
    storagePath: string;
    signedUrl?: string;
    fileName: string;
    mimeType?: string;
    sizeBytes: number;
    displayOrder: number;
  }): Promise<{ ok: boolean; error?: string }> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser || currentUser.isDemo) {
      return { ok: true };
    }
    try {
      const storageRefUrl = `storage://${input.storageBucket}/${input.storagePath}`;
      const isEntranceCover = input.type === 'image' && input.category === 'exterior';

      if (isEntranceCover) {
        await supabase
          .from('property_media')
          .update({ is_cover: false })
          .eq('property_id', input.propertyId)
          .eq('media_type', 'image');
      }

      const mediaRowPayload = buildPropertyMediaRowPayload({
        propertyId: input.propertyId,
        uploadedBy: currentUser.uid,
        mediaType: input.type,
        mediaCategory: input.category,
        storageBucket: input.storageBucket,
        storagePath: input.storagePath,
        fileName: input.fileName,
        mimeType: input.mimeType || null,
        sizeBytes: input.sizeBytes,
        caption: input.fileName,
        displayOrder: input.displayOrder,
        isCover: isEntranceCover,
        isPrivate: false,
      });

      const mediaSave = await upsertPropertyMediaRowSafe(supabase, mediaRowPayload);
      if (!mediaSave.ok) {
        return { ok: false, error: mediaSave.error };
      }

      if (isEntranceCover) {
        await supabase
          .from('properties')
          .update({ cover_image_url: storageRefUrl })
          .eq('id', input.propertyId);
      } else if (input.type === 'video') {
        await supabase
          .from('properties')
          .update({ video_tour_url: storageRefUrl })
          .eq('id', input.propertyId);
      }

      const renderUrl = input.signedUrl || storageRefUrl;
      setProperties((prev) =>
        prev.map((p) => {
          if (p.propertyId !== input.propertyId) return p;
          const nextMediaItem: PropertyMediaItem = {
            id: input.mediaId,
            type: input.type,
            category: input.category,
            url: renderUrl,
            storageBucket: input.storageBucket,
            storagePath: input.storagePath,
            mimeType: input.mimeType,
            uploadedBy: currentUser.uid,
            isPrivate: false,
            isCover: isEntranceCover,
            displayOrder: input.displayOrder,
            caption: input.fileName,
            fileName: input.fileName,
            sizeBytes: input.sizeBytes,
          };
          const filtered = p.media.filter((m) => m.storagePath !== input.storagePath);
          return {
            ...p,
            coverImageUrl: isEntranceCover ? renderUrl : p.coverImageUrl,
            videoTourUrl: input.type === 'video' ? renderUrl : p.videoTourUrl,
            media: [...filtered, nextMediaItem],
          };
        })
      );

      return { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save media metadata.',
      };
    }
  };

  const deleteDraftPropertyMediaItem = async (input: {
    propertyId: string;
    storageBucket: StorageBucketName;
    storagePath?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!input.storagePath) return { ok: true };
    const supabase = getSupabaseClient();
    if (supabase && currentUser && !currentUser.isDemo) {
      await supabase
        .from('property_media')
        .delete()
        .eq('property_id', input.propertyId)
        .eq('storage_path', input.storagePath);
    }
    setProperties((prev) =>
      prev.map((p) =>
        p.propertyId === input.propertyId
          ? {
              ...p,
              media: p.media.filter((m) => m.storagePath !== input.storagePath),
            }
          : p
      )
    );
    return deleteStorageObject(input.storageBucket, input.storagePath);
  };

  const persistPropertyMediaAndDocsToSupabase = async (
    property: PropertyListing
  ): Promise<{ ok: boolean; error?: string }> => {
    const supabase = getSupabaseClient();
    if (!supabase || !currentUser || currentUser.isDemo) {
      return { ok: true };
    }

    try {
      let resolvedAgentId = isValidUuid(property.agentId) ? property.agentId : '';
      if (currentUser.role === 'agent') {
        const agentRes = await resolveApprovedAgentProfile(supabase, currentUser.uid);
        if (!agentRes.ok) {
          return { ok: false, error: agentRes.error };
        }
        resolvedAgentId = agentRes.agentId;
      } else if (!resolvedAgentId) {
        return { ok: false, error: 'Missing valid agents.id for this property.' };
      }

      const lodgeTypeText = (property.accommodationType || property.category || 'Self Contain').trim();
      const firstEntranceImg =
        property.media.find((m) => m.type === 'image' && m.category === 'exterior') ||
        property.media.find((m) => m.type === 'image');
      const firstRoomVideo = property.media.find((m) => m.type === 'video');

      const canonicalCoverUrl = firstEntranceImg?.storageBucket && firstEntranceImg?.storagePath
        ? `storage://${firstEntranceImg.storageBucket}/${firstEntranceImg.storagePath}`
        : property.coverImageUrl && !property.coverImageUrl.startsWith('blob:')
        ? property.coverImageUrl
        : null;

      const canonicalVideoUrl = firstRoomVideo?.storageBucket && firstRoomVideo?.storagePath
        ? `storage://${firstRoomVideo.storageBucket}/${firstRoomVideo.storagePath}`
        : property.videoTourUrl && !property.videoTourUrl.startsWith('blob:')
        ? property.videoTourUrl
        : null;

      const dbVerificationStatus = resolveDbVerificationStatusForWrite({
        saveAsDraft: property.lodgeStatus === 'Draft',
        existingLodgeStatus: property.lodgeStatus,
        existingVerificationStatus: property.verificationStatus,
      });

      const sharedFields = {
        landlordId: isValidUuid(property.landlordId) ? property.landlordId : null,
        name: property.title,
        description: property.description,
        accommodationType: lodgeTypeText,
        area: resolveValidAreaLabel(property.locationArea),
        address: property.preciseAddress,
        yearlyRentKobo: property.yearlyRentKobo,
        agentCommissionKobo: property.agentCommissionKobo,
        availableRooms: property.availableRooms,
        amenities: property.amenities,
        availabilityStatus: resolveDbAvailabilityStatusForWrite(property.availabilityStatus),
        verificationStatus: dbVerificationStatus,
        mapLat: isValidCoordinate(property.coordinates) ? property.coordinates.lat : null,
        mapLng: isValidCoordinate(property.coordinates) ? property.coordinates.lng : null,
        entranceVerified: Boolean(property.entranceVerified),
        coverImageUrl: canonicalCoverUrl,
        videoTourUrl: canonicalVideoUrl,
        electricityInfo: property.electricityInfo || null,
        waterInfo: property.waterInfo || null,
        securityInfo: property.securityInfo || null,
        landlordName: property.landlordName || null,
        landlordPhone: property.landlordPhone || null,
        caretakerName: property.caretakerName || null,
        caretakerPhone: property.caretakerPhone || null,
        landlordAuthorizationDoc:
          property.landlordAuthorizationDoc && property.landlordAuthorizationDoc !== 'Not Required'
            ? property.landlordAuthorizationDoc
            : null,
        roadMedia: [],
      };

      const insertPayload = buildLivePropertyInsertPayload({
        id: property.propertyId,
        agentId: resolvedAgentId,
        ...sharedFields,
      });
      const updatePayload = buildLivePropertyUpdatePayload(sharedFields);

      const upsertRes = await upsertPropertyRowResilient(
        supabase,
        property.propertyId,
        insertPayload,
        updatePayload,
        resolvedAgentId
      );
      if (!upsertRes.ok) {
        return { ok: false, error: upsertRes.error };
      }

      if (property.rooms.length > 0) {
        await supabase.from('rooms').upsert(
          property.rooms.map((rm) => ({
            id: rm.roomId,
            property_id: property.propertyId,
            room_number: rm.roomNumber,
            room_type: rm.roomType,
            floor_label: rm.floorLabel,
            yearly_rent_kobo: rm.yearlyRentKobo,
            status: rm.status,
            amenities: rm.amenities,
            updated_at: rm.updatedAt,
          })),
          { onConflict: 'id' }
        );
      }

      const persistedMedia = property.media.filter((m) => m.storagePath);
      const keepPaths = new Set(persistedMedia.map((m) => m.storagePath!));

      // Remove stale property_media rows on edit if agent removed or replaced photos/videos
      const { data: existingMediaRows } = await supabase
        .from('property_media')
        .select('storage_path')
        .eq('property_id', property.propertyId);
      if (Array.isArray(existingMediaRows)) {
        const toRemove = existingMediaRows
          .map((r) => String((r as Record<string, unknown>).storage_path || ''))
          .filter((p) => p && !keepPaths.has(p));
        if (toRemove.length > 0) {
          await supabase
            .from('property_media')
            .delete()
            .eq('property_id', property.propertyId)
            .in('storage_path', toRemove);
        }
      }

      for (let idx = 0; idx < persistedMedia.length; idx += 1) {
        const m = persistedMedia[idx];
        const resolvedBucket =
          m.storageBucket ||
          (m.category === 'road'
            ? STORAGE_BUCKETS.ROAD_MEDIA
            : m.type === 'video'
            ? STORAGE_BUCKETS.LODGE_VIDEOS
            : m.category === 'exterior'
            ? STORAGE_BUCKETS.LODGE_IMAGES
            : STORAGE_BUCKETS.ROOM_IMAGES);
        const mediaRowPayload = buildPropertyMediaRowPayload({
          propertyId: property.propertyId,
          roomId: m.roomId || null,
          roomNumber: m.roomNumber || null,
          uploadedBy: currentUser.uid,
          mediaType: m.type,
          mediaCategory: m.category || 'room',
          storageBucket: resolvedBucket,
          storagePath: m.storagePath!,
          fileName: m.fileName,
          mimeType: m.mimeType || null,
          sizeBytes: m.sizeBytes,
          caption: m.caption,
          displayOrder: m.displayOrder ?? idx,
          isCover: m.type === 'image' && m.category === 'exterior',
          isPrivate: false,
        });
        const mediaSave = await upsertPropertyMediaRowSafe(supabase, mediaRowPayload);
        if (!mediaSave.ok) {
          return { ok: false, error: mediaSave.error };
        }
      }

      const persistedDocs = (property.propertyDocuments || []).filter((d) => d.storagePath);
      if (persistedDocs.length > 0) {
        await supabase.from('property_documents').upsert(
          persistedDocs.map((d) => ({
            property_id: property.propertyId,
            agent_uid: currentUser.uid,
            document_type: d.documentType,
            storage_bucket: STORAGE_BUCKETS.PROPERTY_DOCUMENTS,
            storage_path: d.storagePath,
            file_name: d.fileName,
            mime_type: d.mimeType || null,
            file_size_bytes: d.fileSizeBytes,
            is_private: true,
            verification_status: d.verificationStatus || 'pending',
          })),
          { onConflict: 'storage_path' }
        );
      }
      return { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save lodge media metadata to Supabase.',
      };
    }
  };

  const getPrivateDocumentSignedUrl = async (
    storagePath: string
  ): Promise<{ signedUrl?: string; error?: string }> => {
    if (!currentUser || (currentUser.role !== 'agent' && !isAnyAdminRole(currentUser.role))) {
      return { error: 'Unauthorized: property documents are strictly private to agents and admins.' };
    }
    return createPrivateDocumentSignedUrl(storagePath, 120);
  };

  const submitNewLodge = async (input: {
    propertyId?: string;
    title: string;
    category: PropertyListing['category'];
    accommodationType?: string;
    locationArea: PropertyListing['locationArea'];
    preciseAddress: string;
    coordinates?: { lat: number; lng: number };
    entranceConfirmed?: boolean;
    landlordId?: string;
    yearlyRentNaira: number;
    agentCommissionNaira?: number;
    availableRooms: number;
    description: string;
    amenities: string[];
    electricityInfo?: string;
    waterInfo?: string;
    securityInfo?: string;
    landlordName: string;
    landlordPhone: string;
    caretakerName: string;
    caretakerPhone: string;
    landlordAuthorizationDoc?: string;
    saveAsDraft?: boolean;
    agreedListingPolicies?: boolean;
    acceptedPolicyVersionIds?: string[];
    mediaNames: {
      id?: string;
      type: 'image' | 'video';
      category?: MediaCategory;
      name: string;
      previewUrl?: string;
      storageBucket?: StorageBucketName;
      storagePath?: string;
      mimeType?: string;
      roomId?: string;
      roomNumber?: string;
      sizeBytes: number;
    }[];
    propertyDocuments?: {
      id?: string;
      documentType: PropertyDocumentType;
      storagePath: string;
      fileName: string;
      mimeType?: string;
      fileSizeBytes: number;
    }[];
  }): Promise<{ ok: boolean; propertyId?: string; error?: string }> => {
    if (!currentUser || currentUser.role !== 'agent') {
      return { ok: false, error: 'Only registered agents can submit lodges.' };
    }
    let agentProfile = agents.find((a) => a.ownerUid === currentUser.uid);
    if (!currentUser.isDemo) {
      const supabaseClient = getSupabaseClient();
      if (supabaseClient) {
        const liveAgent = await resolveApprovedAgentProfile(supabaseClient, currentUser.uid);
        if (!liveAgent.ok) {
          return { ok: false, error: liveAgent.error };
        }
        agentProfile = {
          ...(agentProfile || {
            agentId: liveAgent.agentId,
            ownerUid: currentUser.uid,
            fullName: liveAgent.fullName,
            phone: currentUser.phone || '',
            email: currentUser.email,
            absuId: liveAgent.agentId,
            operatingArea: 'Uturu',
            idDocumentName: 'Verified ID',
            profilePhotoUrl: '',
            bankName: '',
            accountNumber: '',
            accountName: '',
            emergencyContact: '',
            experienceYears: 1,
            status: 'Approved',
            rating: 0,
            completedInspections: 0,
            complaintsCount: 0,
            createdAt: new Date().toISOString(),
          }),
          agentId: liveAgent.agentId,
          fullName: liveAgent.fullName,
          status: 'Approved',
        };
      }
    }
    if (!agentProfile || agentProfile.status !== 'Approved') {
      return { ok: false, error: 'Unapproved or suspended agents cannot publish listings.' };
    }
    const lodgeTypeCheck = validateLodgeTypeText(input.accommodationType || input.category || '');
    if (!input.saveAsDraft && !lodgeTypeCheck.valid) {
      return { ok: false, error: lodgeTypeCheck.error };
    }
    const resolvedLodgeType = lodgeTypeCheck.normalized || 'Self Contain';

    const safetyCheck = detectSuspiciousListingDescription(input.description);
    if (safetyCheck.flagged && !input.saveAsDraft) {
      return {
        ok: false,
        error: `Blocked by Student Rent Protection: ${safetyCheck.reason}. Do not include payment links or bank account numbers.`,
      };
    }
    const locationCheck = validateAgentLodgeLocation({
      preciseAddress: input.preciseAddress,
      coordinates: input.coordinates,
      pinConfirmed: Boolean(input.entranceConfirmed),
      gateOrigin: { lat: settings.absuMainGateLat, lng: settings.absuMainGateLng },
    });
    if (!input.saveAsDraft && !locationCheck.valid) {
      return { ok: false, error: locationCheck.error };
    }
    const mediaCheck = validateLodgeMediaRequirements(input.mediaNames);
    if (!input.saveAsDraft && !mediaCheck.valid) {
      return { ok: false, error: mediaCheck.error };
    }
    if (!input.saveAsDraft && input.agreedListingPolicies === false) {
      return {
        ok: false,
        error: 'Please confirm compliance with the mandatory Agent Listing & Approval Policies before submitting.',
      };
    }
    if (
      !input.saveAsDraft &&
      (!input.landlordName.trim() ||
        !input.landlordPhone.trim() ||
        !input.caretakerName.trim() ||
        !input.caretakerPhone.trim())
    ) {
      return { ok: false, error: 'Landlord & Caretaker contact details are mandatory.' };
    }

    const safeRentNaira = Math.max(10000, Number(input.yearlyRentNaira) || 150000);
    const yearlyRentKobo = nairaToKobo(safeRentNaira);
    const breakdown = calculateDirectBookingBreakdown(yearlyRentKobo, settings);
    const now = new Date().toISOString();
    const propertyId = isValidUuid(input.propertyId)
      ? input.propertyId!.trim()
      : generatePropertyDraftUuid();
    const imageItems = input.mediaNames.filter((m) => m.type === 'image');
    const entranceItem =
      imageItems.find((m) => m.category === 'exterior') || imageItems[0];
    const videoItem =
      input.mediaNames.find((m) => m.type === 'video' && m.category !== 'road') ||
      input.mediaNames.find((m) => m.type === 'video');
    const hasCoords = isValidCoordinate(input.coordinates) && isWithinUturuArea(input.coordinates);
    const coords = hasCoords ? input.coordinates! : { lat: 0, lng: 0 };
    const pinVerified = Boolean(input.entranceConfirmed && hasCoords);

    const mediaMapped: PropertyMediaItem[] = input.mediaNames.map((m, idx) => {
      const cat = m.category || 'room';
      const resolvedKind = resolveUploadKindFromMedia(m.type, cat);
      const fallbackBucket: StorageBucketName =
        resolvedKind === 'lodge_photo'
          ? STORAGE_BUCKETS.LODGE_IMAGES
          : resolvedKind === 'room_photo'
          ? STORAGE_BUCKETS.ROOM_IMAGES
          : resolvedKind === 'room_video' || resolvedKind === 'walkthrough_video'
          ? STORAGE_BUCKETS.LODGE_VIDEOS
          : STORAGE_BUCKETS.ROAD_MEDIA;
      const bucket = m.storageBucket || fallbackBucket;
      return {
        id: m.id || `med_${Date.now()}_${idx}`,
        type: m.type,
        category: cat,
        url:
          m.previewUrl ||
          (m.storagePath ? `storage://${bucket}/${m.storagePath}` : ''),
        storageBucket: bucket,
        storagePath: m.storagePath,
        mimeType: m.mimeType,
        roomId: m.roomId,
        roomNumber: m.roomNumber,
        uploadedBy: currentUser.uid,
        isPrivate: false,
        displayOrder: idx,
        caption: m.roomNumber ? `${m.roomNumber} · ${m.name}` : m.name,
        fileName: m.name,
        sizeBytes: m.sizeBytes,
      };
    });

    const docsMapped: PropertyDocumentItem[] = (input.propertyDocuments || []).map((d, idx) => ({
      id: d.id || `pdoc_${Date.now()}_${idx}`,
      propertyId,
      agentUid: currentUser.uid,
      documentType: d.documentType,
      storageBucket: 'property-documents',
      storagePath: d.storagePath,
      fileName: d.fileName,
      mimeType: d.mimeType,
      fileSizeBytes: d.fileSizeBytes,
      isPrivate: true,
      verificationStatus: 'pending',
      createdAt: now,
    }));

    const countRooms = Math.max(1, Math.min(20, input.availableRooms || 1));
    const generatedRooms: RoomUnit[] = Array.from({ length: countRooms }).map((_, idx) => {
      const rmId = `${propertyId}_r${idx + 1}`;
      const rmNumber = `Room ${101 + idx}`;
      return {
        roomId: rmId,
        propertyId,
        roomNumber: rmNumber,
        roomType: resolvedLodgeType,
        floorLabel: idx < 2 ? 'Ground Floor' : 'First Floor',
        yearlyRentKobo,
        status: 'Available',
        media: mediaMapped.filter(
          (m) => m.roomId === rmId || m.roomNumber === rmNumber
        ),
        amenities: input.amenities.slice(0, 4),
        updatedAt: now,
      };
    });

    const newLodge: PropertyListing = {
      propertyId,
      landlordId: input.landlordId,
      agentUid: currentUser.uid,
      agentId: agentProfile.agentId,
      agentName: agentProfile.fullName,
      title: input.title.trim() || 'Untitled Draft Lodge',
      category: resolvedLodgeType,
      accommodationType: resolvedLodgeType,
      locationArea: input.locationArea,
      preciseAddress: input.preciseAddress.trim() || 'Uturu (Draft Address Pending)',
      coordinates: coords,
      entranceVerified: pinVerified,
      startingLandmark: settings.absuMainGateLabel,
      mapsVerificationStatus: pinVerified ? 'Verified Pin' : 'Pending Pin Audit',
      yearlyRentKobo,
      agentCommissionKobo: breakdown.agentCommissionKobo,
      inspectionFeeKobo: settings.inspectionFeeKobo,
      availableRooms: generatedRooms.length,
      rooms: generatedRooms,
      availabilityStatus: 'Available',
      lodgeStatus: input.saveAsDraft ? 'Draft' : 'Pending',
      verificationStatus: 'Pending Verification',
      flaggedSuspiciousReason: safetyCheck.flagged ? safetyCheck.reason : undefined,
      landlordVerified: Boolean(input.landlordId),
      featured: false,
      coverImageUrl:
        entranceItem?.previewUrl ||
        (entranceItem?.storagePath
          ? `storage://${entranceItem.storageBucket || STORAGE_BUCKETS.LODGE_IMAGES}/${entranceItem.storagePath}`
          : ''),
      media: mediaMapped,
      roadMedia: mediaMapped.filter((m) => m.category === 'road'),
      propertyDocuments: docsMapped,
      videoTourUrl:
        videoItem?.previewUrl ||
        (videoItem?.storagePath
          ? `storage://${videoItem.storageBucket || STORAGE_BUCKETS.LODGE_VIDEOS}/${videoItem.storagePath}`
          : undefined),
      description: input.description.trim() || 'Draft lodge listing in progress.',
      amenities: input.amenities,
      electricityInfo: input.electricityInfo?.trim() || 'Prepaid meter installed.',
      waterInfo: input.waterInfo?.trim() || 'Borehole water supply.',
      securityInfo: input.securityInfo?.trim() || 'Gated compound.',
      landlordName: input.landlordName.trim() || 'Draft Landlord Pending',
      landlordPhone: input.landlordPhone.trim() || 'Pending',
      caretakerName: input.caretakerName.trim() || 'Draft Caretaker Pending',
      caretakerPhone: input.caretakerPhone.trim() || 'Pending',
      landlordAuthorizationDoc:
        docsMapped[0]?.fileName || input.landlordAuthorizationDoc?.trim() || 'Not Required',
      lastConfirmedAt: now,
      createdAt: now,
    };

    const syncRes = await persistPropertyMediaAndDocsToSupabase(newLodge);
    if (!syncRes.ok) {
      return { ok: false, error: syncRes.error };
    }

    setProperties((prev) => [
      newLodge,
      ...prev.filter((p) => p.propertyId !== propertyId),
    ]);

    if (!input.saveAsDraft) {
      if (input.acceptedPolicyVersionIds && input.acceptedPolicyVersionIds.length > 0) {
        void recordPolicyAcceptances({
          policyVersionIds: input.acceptedPolicyVersionIds,
          acceptanceContext: 'lodge_submission',
          relatedEntityId: propertyId,
        });
      }
      pushNotification(
        'demo_sug_president',
        'sug_admin',
        `New Lodge Pending SUG Approval — ${newLodge.title}`,
        `${agentProfile.fullName} submitted ${newLodge.title} (${newLodge.locationArea}) with ${generatedRooms.length} room units for approval.`,
        { relatedPropertyId: propertyId, category: 'verification' }
      );
    }
    appendAudit(
      input.saveAsDraft ? 'PROPERTY_DRAFT_SAVED' : 'PROPERTY_SUBMITTED',
      'property',
      propertyId,
      `${agentProfile.fullName} ${input.saveAsDraft ? 'saved draft' : 'submitted'} ${newLodge.title} (${generatedRooms.length} rooms).`
    );
    showToast(
      'success',
      input.saveAsDraft ? 'Lodge saved as Draft.' : 'Lodge submitted! Pending SUG Admin approval.'
    );
    return { ok: true, propertyId };
  };

  const updateLodge = async (
    propertyId: string,
    input: {
      title: string;
      category: PropertyListing['category'];
      accommodationType?: string;
      locationArea: PropertyListing['locationArea'];
      preciseAddress: string;
      coordinates?: { lat: number; lng: number };
      entranceConfirmed?: boolean;
      landlordId?: string;
      yearlyRentNaira: number;
      availableRooms: number;
      description: string;
      amenities: string[];
      electricityInfo?: string;
      waterInfo?: string;
      securityInfo?: string;
      landlordName: string;
      landlordPhone: string;
      caretakerName: string;
      caretakerPhone: string;
      landlordAuthorizationDoc?: string;
      saveAsDraft?: boolean;
      mediaNames: {
        id?: string;
        type: 'image' | 'video';
        category?: MediaCategory;
        name: string;
        previewUrl?: string;
        storageBucket?: StorageBucketName;
        storagePath?: string;
        mimeType?: string;
        roomId?: string;
        roomNumber?: string;
        sizeBytes: number;
      }[];
      propertyDocuments?: {
        id?: string;
        documentType: PropertyDocumentType;
        storagePath: string;
        fileName: string;
        mimeType?: string;
        fileSizeBytes: number;
      }[];
    }
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || (currentUser.role !== 'agent' && !isAnyAdminRole(currentUser.role))) {
      return { ok: false, error: 'Unauthorized: only the assigned agent or admin can edit a lodge.' };
    }
    const existing = properties.find((p) => p.propertyId === propertyId);
    if (!existing) {
      return { ok: false, error: 'Lodge not found.' };
    }
    const myAgentInState = agents.find((a) => a.ownerUid === currentUser.uid);
    if (currentUser.role === 'agent') {
      const ownsByUid = Boolean(existing.agentUid && existing.agentUid === currentUser.uid);
      const ownsByAgentId = Boolean(myAgentInState?.agentId && existing.agentId === myAgentInState.agentId);
      if (!ownsByUid && !ownsByAgentId && currentUser.isDemo) {
        return { ok: false, error: 'You cannot edit another agent’s lodge listing or media.' };
      }
      if (!ownsByUid && !ownsByAgentId && !currentUser.isDemo) {
        const supabaseClient = getSupabaseClient();
        if (supabaseClient) {
          const liveAgent = await resolveApprovedAgentProfile(supabaseClient, currentUser.uid);
          if (!liveAgent.ok || (existing.agentId && existing.agentId !== liveAgent.agentId)) {
            return { ok: false, error: 'You cannot edit another agent’s lodge listing or media.' };
          }
        }
      }
    }

    const lodgeTypeCheck = validateLodgeTypeText(
      input.accommodationType || input.category || existing.accommodationType || existing.category || ''
    );
    if (!input.saveAsDraft && !lodgeTypeCheck.valid) {
      return { ok: false, error: lodgeTypeCheck.error };
    }
    const resolvedLodgeType =
      lodgeTypeCheck.normalized || existing.accommodationType || existing.category || 'Self Contain';

    const safetyCheck = detectSuspiciousListingDescription(input.description);
    if (safetyCheck.flagged && !input.saveAsDraft) {
      return {
        ok: false,
        error: `Blocked by Student Rent Protection: ${safetyCheck.reason}. Do not include payment links or bank account numbers.`,
      };
    }
    const effectiveCoords = isValidCoordinate(input.coordinates)
      ? input.coordinates
      : existing.coordinates;
    const effectivePinConfirmed = Boolean(
      input.entranceConfirmed ?? existing.entranceVerified
    );
    const locationCheck = validateAgentLodgeLocation({
      preciseAddress: input.preciseAddress,
      coordinates: effectiveCoords,
      pinConfirmed: effectivePinConfirmed,
      gateOrigin: { lat: settings.absuMainGateLat, lng: settings.absuMainGateLng },
    });
    if (!input.saveAsDraft && !locationCheck.valid) {
      return { ok: false, error: locationCheck.error };
    }
    const mediaCheck = validateLodgeMediaRequirements(input.mediaNames);
    if (!input.saveAsDraft && !mediaCheck.valid) {
      return { ok: false, error: mediaCheck.error };
    }
    if (
      !input.saveAsDraft &&
      (!input.landlordName.trim() ||
        !input.landlordPhone.trim() ||
        !input.caretakerName.trim() ||
        !input.caretakerPhone.trim())
    ) {
      return { ok: false, error: 'Landlord & Caretaker contact details are mandatory.' };
    }

    const now = new Date().toISOString();
    const safeRentNaira = Math.max(10000, Number(input.yearlyRentNaira) || Math.round(existing.yearlyRentKobo / 100));
    const yearlyRentKobo = nairaToKobo(safeRentNaira);
    const breakdown = calculateDirectBookingBreakdown(yearlyRentKobo, settings);
    const imageItems = input.mediaNames.filter((m) => m.type === 'image');
    const entranceItem = imageItems.find((m) => m.category === 'exterior') || imageItems[0];
    const videoItem =
      input.mediaNames.find((m) => m.type === 'video' && m.category !== 'road') ||
      input.mediaNames.find((m) => m.type === 'video');

    const mediaMapped: PropertyMediaItem[] = input.mediaNames.map((m, idx) => {
      const cat = m.category || 'room';
      const resolvedKind = resolveUploadKindFromMedia(m.type, cat);
      const fallbackBucket: StorageBucketName =
        resolvedKind === 'lodge_photo'
          ? STORAGE_BUCKETS.LODGE_IMAGES
          : resolvedKind === 'room_photo'
          ? STORAGE_BUCKETS.ROOM_IMAGES
          : resolvedKind === 'room_video' || resolvedKind === 'walkthrough_video'
          ? STORAGE_BUCKETS.LODGE_VIDEOS
          : STORAGE_BUCKETS.ROAD_MEDIA;
      const bucket = m.storageBucket || fallbackBucket;
      return {
        id: m.id || `med_${Date.now()}_${idx}`,
        type: m.type,
        category: cat,
        url:
          m.previewUrl ||
          (m.storagePath ? `storage://${bucket}/${m.storagePath}` : existing.coverImageUrl),
        storageBucket: bucket,
        storagePath: m.storagePath,
        mimeType: m.mimeType,
        roomId: m.roomId,
        roomNumber: m.roomNumber,
        uploadedBy: currentUser.uid,
        isPrivate: false,
        displayOrder: idx,
        caption: m.roomNumber ? `${m.roomNumber} · ${m.name}` : m.name,
        fileName: m.name,
        sizeBytes: m.sizeBytes,
      };
    });

    // Clean up removed storage objects on live Supabase when edited
    const nextPathSet = new Set(mediaMapped.map((m) => m.storagePath).filter(Boolean));
    for (const prevItem of existing.media) {
      if (prevItem.storagePath && prevItem.storageBucket && !nextPathSet.has(prevItem.storagePath)) {
        void deleteStorageObject(prevItem.storageBucket, prevItem.storagePath);
      }
    }

    const docsMapped: PropertyDocumentItem[] =
      input.propertyDocuments && input.propertyDocuments.length > 0
        ? input.propertyDocuments.map((d, idx) => ({
            id: d.id || `pdoc_${Date.now()}_${idx}`,
            propertyId,
            agentUid: currentUser.uid,
            documentType: d.documentType,
            storageBucket: 'property-documents',
            storagePath: d.storagePath,
            fileName: d.fileName,
            mimeType: d.mimeType,
            fileSizeBytes: d.fileSizeBytes,
            isPrivate: true,
            verificationStatus: 'pending',
            createdAt: now,
          }))
        : existing.propertyDocuments || [];

    const updatedRooms = existing.rooms.map((rm) => ({
      ...rm,
      roomType: resolvedLodgeType,
      media: mediaMapped.filter((m) => m.roomId === rm.roomId || m.roomNumber === rm.roomNumber),
      updatedAt: now,
    }));

    const nextLodgeStatus: LodgeStatus = input.saveAsDraft
      ? 'Draft'
      : existing.lodgeStatus === 'Draft' || existing.lodgeStatus === 'Rejected'
      ? 'Pending'
      : existing.lodgeStatus;

    const nextVerificationStatus =
      nextLodgeStatus === 'Draft' || nextLodgeStatus === 'Pending'
        ? 'Pending Verification'
        : existing.verificationStatus;

    const updatedProperty: PropertyListing = {
      ...existing,
      landlordId: input.landlordId ?? existing.landlordId,
      title: input.title.trim() || existing.title,
      category: resolvedLodgeType,
      accommodationType: resolvedLodgeType,
      locationArea: input.locationArea,
      preciseAddress: input.preciseAddress.trim() || existing.preciseAddress,
      coordinates: isValidCoordinate(effectiveCoords) ? effectiveCoords : { lat: 0, lng: 0 },
      entranceVerified: Boolean(
        effectivePinConfirmed &&
          isValidCoordinate(effectiveCoords) &&
          isWithinUturuArea(effectiveCoords)
      ),
      mapsVerificationStatus:
        effectivePinConfirmed &&
        isValidCoordinate(effectiveCoords) &&
        isWithinUturuArea(effectiveCoords)
          ? 'Verified Pin'
          : 'Pending Pin Audit',
      yearlyRentKobo,
      agentCommissionKobo: breakdown.agentCommissionKobo,
      rooms: updatedRooms,
      availableRooms:
        updatedRooms.length > 0
          ? updatedRooms.filter((r) => r.status === 'Available').length
          : Math.max(0, input.availableRooms),
      lodgeStatus: nextLodgeStatus,
      verificationStatus: nextVerificationStatus,
      coverImageUrl:
        entranceItem?.previewUrl ||
        (entranceItem?.storagePath
          ? `storage://${entranceItem.storageBucket || STORAGE_BUCKETS.LODGE_IMAGES}/${entranceItem.storagePath}`
          : existing.coverImageUrl),
      media: mediaMapped,
      roadMedia: mediaMapped.filter((m) => m.category === 'road'),
      propertyDocuments: docsMapped,
      videoTourUrl:
        videoItem?.previewUrl ||
        (videoItem?.storagePath
          ? `storage://${videoItem.storageBucket || STORAGE_BUCKETS.LODGE_VIDEOS}/${videoItem.storagePath}`
          : existing.videoTourUrl),
      description: input.description.trim() || existing.description,
      amenities: input.amenities,
      electricityInfo: input.electricityInfo?.trim() || existing.electricityInfo,
      waterInfo: input.waterInfo?.trim() || existing.waterInfo,
      securityInfo: input.securityInfo?.trim() || existing.securityInfo,
      landlordName: input.landlordName.trim() || existing.landlordName,
      landlordPhone: input.landlordPhone.trim() || existing.landlordPhone,
      caretakerName: input.caretakerName.trim() || existing.caretakerName,
      caretakerPhone: input.caretakerPhone.trim() || existing.caretakerPhone,
      landlordAuthorizationDoc:
        docsMapped[0]?.fileName ||
        input.landlordAuthorizationDoc?.trim() ||
        existing.landlordAuthorizationDoc ||
        'Not Required',
      lastConfirmedAt: now,
    };

    const syncRes = await persistPropertyMediaAndDocsToSupabase(updatedProperty);
    if (!syncRes.ok) {
      return { ok: false, error: syncRes.error };
    }

    setProperties((prev) =>
      prev.map((p) => (p.propertyId === propertyId ? updatedProperty : p))
    );
    appendAudit(
      input.saveAsDraft ? 'PROPERTY_DRAFT_SAVED' : 'PROPERTY_UPDATED',
      'property',
      propertyId,
      `${currentUser.fullName} ${input.saveAsDraft ? 'saved draft' : 'updated'} ${updatedProperty.title} media, rooms, and details.`
    );
    showToast(
      'success',
      input.saveAsDraft
        ? `${updatedProperty.title} saved as Draft.`
        : existing.lodgeStatus === 'Draft'
        ? `${updatedProperty.title} submitted for SUG Admin approval.`
        : `${updatedProperty.title} updated successfully.`
    );
    return { ok: true };
  };

  const addOrUpdateRoomUnit = (
    propertyId: string,
    roomInput: {
      roomId?: string;
      roomNumber: string;
      roomType: PropertyCategory;
      floorLabel: string;
      yearlyRentNaira: number;
      status: RoomStatus;
    }
  ): { ok: boolean; error?: string } => {
    if (!roomInput.roomNumber.trim() || roomInput.yearlyRentNaira <= 0) {
      return { ok: false, error: 'Room number and valid annual rent are required.' };
    }
    const now = new Date().toISOString();
    const rentKobo = nairaToKobo(roomInput.yearlyRentNaira);

    setProperties((prev) =>
      prev.map((p) => {
        if (p.propertyId !== propertyId) return p;
        const exists = roomInput.roomId && p.rooms.some((r) => r.roomId === roomInput.roomId);
        const nextRooms: RoomUnit[] = exists
          ? p.rooms.map((r) =>
              r.roomId === roomInput.roomId
                ? {
                    ...r,
                    roomNumber: roomInput.roomNumber.trim(),
                    roomType: roomInput.roomType,
                    floorLabel: roomInput.floorLabel.trim() || 'Ground Floor',
                    yearlyRentKobo: rentKobo,
                    status: roomInput.status,
                    updatedAt: now,
                  }
                : r
            )
          : [
              ...p.rooms,
              {
                roomId: `room_${Date.now().toString().slice(-6)}`,
                propertyId,
                roomNumber: roomInput.roomNumber.trim(),
                roomType: roomInput.roomType,
                floorLabel: roomInput.floorLabel.trim() || 'Ground Floor',
                yearlyRentKobo: rentKobo,
                status: roomInput.status,
                media: [],
                amenities: p.amenities.slice(0, 3),
                updatedAt: now,
              },
            ];
        return syncPropertyRoomSummary(p, nextRooms);
      })
    );
    appendAudit('ROOM_UNIT_UPDATED', 'room', propertyId, `Updated room ${roomInput.roomNumber} (${roomInput.status}).`);
    showToast('success', `Room unit ${roomInput.roomNumber} saved.`);
    return { ok: true };
  };

  const updateLodgeLocationPin = (propertyId: string, lat: number, lng: number) => {
    setProperties((prev) =>
      prev.map((p) =>
        p.propertyId === propertyId
          ? {
              ...p,
              coordinates: { lat, lng },
              entranceVerified: true,
              mapsVerificationStatus: 'Verified Pin',
              lastVerifiedAt: new Date().toISOString(),
            }
          : p
      )
    );
    appendAudit('LODGE_PIN_UPDATED', 'property', propertyId, `Updated GPS entrance pin (${lat.toFixed(5)}, ${lng.toFixed(5)}).`);
    showToast('success', 'Lodge GPS entrance pin updated.');
  };

  const toggleLodgeAvailability = (propertyId: string, nextStatus?: LodgeStatus) => {
    const targetProp = properties.find((p) => p.propertyId === propertyId);
    const nextAvail: 'Available' | 'Unavailable' = nextStatus
      ? nextStatus === 'Taken' || nextStatus === 'Booked'
        ? 'Unavailable'
        : 'Available'
      : targetProp?.availabilityStatus === 'Available'
      ? 'Unavailable'
      : 'Available';

    setProperties((prev) =>
      prev.map((p) => {
        if (p.propertyId !== propertyId) return p;
        return {
          ...p,
          availabilityStatus: nextAvail,
          lodgeStatus: nextStatus || (nextAvail === 'Available' ? 'Approved' : 'Taken'),
          lastConfirmedAt: new Date().toISOString(),
        };
      })
    );
    const supabase = getSupabaseClient();
    if (supabase && currentUser && !currentUser.isDemo && isValidUuid(propertyId)) {
      const patch: Record<string, unknown> = {
        availability_status: resolveDbAvailabilityStatusForWrite(nextAvail),
      };
      if (nextStatus === 'Pending') {
        patch.verification_status = 'pending';
      }
      void supabase.from('properties').update(patch).eq('id', propertyId);
    }
    appendAudit('AVAILABILITY_TOGGLED', 'property', propertyId, `Updated availability for lodge ${propertyId}.`);
    showToast('info', 'Lodge availability updated.');
  };

  const reviewLodgeAsSug = (
    propertyId: string,
    decision: 'Approved' | 'Rejected' | 'Suspended' | 'Removed',
    options?: { rejectionReason?: string; title?: string; availableRooms?: number }
  ): { ok: boolean; error?: string } => {
    if (!currentUser || (!isSugAdminRole(currentUser.role) && !isSuperAdminRole(currentUser.role))) {
      return { ok: false, error: 'Unauthorized.' };
    }
    if (decision === 'Rejected' && !options?.rejectionReason?.trim()) {
      return { ok: false, error: 'A rejection reason is mandatory.' };
    }
    if (decision === 'Removed') {
      if (!isSuperAdminRole(currentUser.role)) {
        return { ok: false, error: 'Only Super Admin can delete a lodge listing.' };
      }
      setProperties((prev) => prev.filter((p) => p.propertyId !== propertyId));
      appendAudit('PROPERTY_DELETED', 'property', propertyId, `Super Admin removed lodge ${propertyId}.`);
      showToast('info', 'Lodge permanently removed by Super Admin.');
      return { ok: true };
    }

    const nextVerif =
      decision === 'Approved' ? 'SUG Verified' : decision === 'Rejected' ? 'Rejected' : 'Suspended';
    const nextLodgeStatus: LodgeStatus =
      decision === 'Approved' ? 'Approved' : decision === 'Rejected' ? 'Rejected' : 'Pending';

    setProperties((prev) =>
      prev.map((p) =>
        p.propertyId === propertyId
          ? {
              ...p,
              title: options?.title ?? p.title,
              availableRooms: options?.availableRooms ?? p.availableRooms,
              lodgeStatus: nextLodgeStatus,
              verificationStatus: nextVerif,
              landlordVerified: decision === 'Approved' ? true : p.landlordVerified,
              mapsVerificationStatus: decision === 'Approved' ? 'Verified Pin' : p.mapsVerificationStatus,
              rejectionReason: decision === 'Rejected' ? options?.rejectionReason?.trim() : undefined,
              lastConfirmedAt: new Date().toISOString(),
            }
          : p
      )
    );

    const target = properties.find((p) => p.propertyId === propertyId);
    if (target) {
      pushNotification(
        target.agentUid,
        'agent',
        `Lodge ${decision}: ${target.title}`,
        decision === 'Rejected'
          ? `Rejected by SUG Admin. Reason: ${options?.rejectionReason}`
          : `SUG Admin set lodge status to ${decision}.`,
        { relatedPropertyId: propertyId, category: 'verification' }
      );
    }
    appendAudit(`PROPERTY_${decision.toUpperCase()}`, 'property', propertyId, `Set lodge ${propertyId} to ${decision}.`);
    showToast('success', `Lodge marked as ${decision}.`);
    return { ok: true };
  };

  const deleteLodgeAsSuperAdmin = (propertyId: string) => reviewLodgeAsSug(propertyId, 'Removed');

  const reviewAgentAsSuperAdmin = async (
    agentId: string,
    status: AgentStatus,
    reason?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      return { ok: false, error: 'Only Technician / Super Admin can approve, suspend, or ban agents.' };
    }
    if (!currentUser.isDemo) {
      const decisionMap: Record<AgentStatus, 'approved' | 'rejected' | 'suspended' | 'banned'> = {
        Approved: 'approved',
        'Pending Approval': 'rejected',
        Rejected: 'rejected',
        Suspended: 'suspended',
        Banned: 'banned',
      };
      const fnRes = await invokeSupabaseEdgeFunction<{ agent?: Record<string, unknown> }>(
        'manage-agent-approval',
        {
          agent_id: agentId,
          decision: decisionMap[status],
          reason: reason?.trim() || undefined,
        }
      );
      if (!fnRes.ok) {
        showToast('error', fnRes.error || 'Could not update agent status.');
        return { ok: false, error: fnRes.error || 'Could not update agent status.' };
      }
      void fetchAgentInvitationsAsAdmin();
    }
    setAgents((prev) => prev.map((a) => (a.agentId === agentId ? { ...a, status } : a)));
    appendAudit('AGENT_STATUS_UPDATED', 'agent', agentId, `Technician / Super Admin changed agent ${agentId} to ${status}.`);
    showToast('success', `Agent status updated to ${status}.`);
    return { ok: true };
  };

  const createSugAdminAsSuperAdmin = (input: {
    fullName: string;
    email: string;
    phone: string;
    officeTitle: string;
  }): { ok: boolean; error?: string } => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      return { ok: false, error: 'Only Super Admin can create SUG Admin accounts.' };
    }
    const newSug: SugAdminAccount = {
      uid: `sug_adm_${Date.now().toString().slice(-5)}`,
      fullName: input.fullName.trim(),
      email: input.email.trim(),
      phone: input.phone.trim(),
      officeTitle: input.officeTitle.trim() || 'SUG Accommodation Admin',
      active: true,
      createdAt: new Date().toISOString(),
    };
    setSugAdmins((prev) => [newSug, ...prev]);
    appendAudit('SUG_ADMIN_CREATED', 'user', newSug.uid, `Created SUG Admin account for ${newSug.fullName}.`);
    showToast('success', `Created SUG Admin account for ${newSug.fullName}.`);
    return { ok: true };
  };

  const toggleSugAdminStatusAsSuperAdmin = (uid: string) => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) return;
    setSugAdmins((prev) => prev.map((s) => (s.uid === uid ? { ...s, active: !s.active } : s)));
    appendAudit('SUG_ADMIN_STATUS_TOGGLED', 'user', uid, `Toggled active access for SUG Admin ${uid}.`);
    showToast('info', 'SUG Admin access updated.');
  };

  const markNotificationRead = (notificationId: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.notificationId === notificationId ? { ...n, read: true } : n))
    );
  };

  const markAllNotificationsRead = () => {
    if (!currentUser) return;
    setNotifications((prev) =>
      prev.map((n) => (n.recipientUid === currentUser.uid ? { ...n, read: true } : n))
    );
  };

  const submitPropertyReview = (input: {
    propertyId: string;
    bookingReference: string;
    rating: number;
    comment: string;
  }): { ok: boolean; error?: string } => {
    if (!currentUser || currentUser.role !== 'student') {
      return { ok: false, error: 'Only students with confirmed bookings can post verified reviews.' };
    }
    const eligible = bookings.find(
      (b) =>
        b.propertyId === input.propertyId &&
        b.studentUid === currentUser.uid &&
        (b.status === 'Settled' || b.status === 'Confirmed')
    );
    if (!eligible) {
      return {
        ok: false,
        error: 'Verified reviews are restricted to students with a confirmed booking for this lodge.',
      };
    }

    const review: PropertyReview = {
      reviewId: `rev_${Date.now()}`,
      propertyId: input.propertyId,
      bookingReference: eligible.bookingReference,
      studentName: currentUser.fullName,
      rating: input.rating,
      comment: input.comment.trim(),
      createdAt: new Date().toISOString(),
    };
    setReviews((prev) => [review, ...prev]);
    showToast('success', 'Verified student review published.');
    return { ok: true };
  };

  const reportPropertyOrAgent = (input: {
    targetType: 'property' | 'agent';
    targetId: string;
    targetName: string;
    reason: string;
  }) => {
    pushNotification(
      'demo_sug_president',
      'sug_admin',
      `Suspicious ${input.targetType === 'agent' ? 'Agent' : 'Property'} Report`,
      `${input.targetName} (${input.targetId}) reported: ${input.reason}`
    );
    pushNotification(
      'demo_tech_manager',
      'super_admin',
      `Security Report — ${input.targetName}`,
      `${input.targetName} reported: ${input.reason}`
    );
    appendAudit('SUSPICIOUS_ACTIVITY_REPORTED', input.targetType, input.targetId, `Reported ${input.targetName}: ${input.reason}`);
    showToast('info', 'Report sent to SUG Admin & Super Admin.');
  };

  const simulateWebhookCheck = (duplicate: boolean) => {
    const sampleRef = bookings[0]?.bookingReference || 'ABSU-LS-20261129-0001';
    const webhookId = duplicate ? 'wh_test_20261129_001' : `wh_test_${Date.now()}`;
    const result = processIdempotentWebhook(paymentEvents, {
      webhookId,
      bookingReference: sampleRef,
      eventType: 'charge.success',
      amountKobo: 1800000,
      signatureHeader: 'test_sig',
      expectedSignature: 'test_sig',
    });
    setPaymentEvents((prev) => [result.logEntry, ...prev]);
    appendAudit(
      duplicate ? 'WEBHOOK_DUPLICATE_BLOCKED' : 'WEBHOOK_PROCESSED',
      'payment',
      sampleRef,
      duplicate ? `Ignored duplicate webhook ${webhookId}.` : `Processed signed webhook ${webhookId}.`
    );
    showToast('info', duplicate ? 'Duplicate webhook ignored.' : 'Signed webhook processed.');
  };

  const createBackupSnapshot = () => {
    const snap: BackupSnapshot = {
      backupId: `bkp_${Date.now().toString().slice(-6)}`,
      label: `Manual Snapshot — ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
      tablesCount: 28,
      recordsCount: agents.length + properties.length + bookings.length + landlords.length + 510,
      sizeKb: 2210,
      status: 'Verified',
      createdAt: new Date().toISOString(),
    };
    setBackups((prev) => [snap, ...prev]);
    appendAudit('BACKUP_CREATED', 'system', snap.backupId, `Created backup snapshot ${snap.backupId}.`);
    showToast('success', 'Database backup snapshot created.');
  };

  const publishAnnouncement = (title: string, body: string) => {
    const ann: SugAnnouncement = {
      announcementId: `ann_${Date.now()}`,
      title: title.trim(),
      body: body.trim(),
      publishedBy: currentUser?.fullName || 'ABSU SUG Admin',
      createdAt: new Date().toISOString(),
    };
    setAnnouncements((prev) => [ann, ...prev]);
    appendAudit('ANNOUNCEMENT_PUBLISHED', 'system', ann.announcementId, `Published SUG notice: ${ann.title}`);
    showToast('success', 'Announcement published to marketplace.');
  };

  const updateUserRoleAsTech = (uid: string, role: UserRole) => {
    if (currentUser?.uid === uid) {
      setCurrentUser((prev) => (prev ? { ...prev, role } : prev));
    }
    appendAudit('ROLE_ASSIGNMENT_UPDATED', 'user', uid, `Updated role for ${uid} (${role}).`);
    showToast('info', `Role audit verified for ${uid}.`);
  };

  // --- AI CUSTOMER CARE & HUMAN SUPPORT SYSTEM ---
  const buildSupportHeaders = async (
    actorOverride?: UserProfile | null,
    guestOverride?: { guestName?: string; guestEmail?: string }
  ): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const actor = actorOverride ?? currentUserRef.current;
    if (actor?.isDemo) {
      headers['x-absu-demo-uid'] = actor.uid;
      headers['x-absu-demo-role'] = actor.role;
      headers['x-absu-demo-name'] = actor.fullName;
      headers['x-absu-demo-email'] = actor.email;
      return headers;
    }
    if (actor && !actor.isDemo && supabaseConfigured) {
      const supabase = getSupabaseClient();
      if (supabase) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.access_token) {
          headers.Authorization = `Bearer ${session.access_token}`;
        }
      }
      return headers;
    }
    if (guestOverride?.guestName) {
      headers['x-absu-guest-name'] = guestOverride.guestName;
    }
    if (guestOverride?.guestEmail) {
      headers['x-absu-guest-email'] = guestOverride.guestEmail;
    }
    return headers;
  };

  const mergeTicketAndMessages = (
    rawTicket: Record<string, any> | SupportTicket,
    rawMessages: (Record<string, any> | SupportMessage)[] = [],
    viewerOverride?: UserProfile | null
  ): { ticket: SupportTicket; messages: SupportMessage[] } => {
    const ticket = mapSupportTicketRow(rawTicket as Record<string, any>);
    const viewer = viewerOverride ?? currentUserRef.current;
    const mappedMsgs = rawMessages.map((m) => mapSupportMessageRow(m as Record<string, any>));
    const safeMsgs = viewer
      ? filterVisibleTicketMessages(mappedMsgs, ticket, viewer.role, viewer.uid)
      : mappedMsgs.filter((m) => !m.isInternal);

    setSupportTickets((prev) => [ticket, ...prev.filter((t) => t.ticketId !== ticket.ticketId)]);
    if (safeMsgs.length > 0) {
      setSupportMessagesByTicket((prev) => {
        const existing = prev[ticket.ticketId] || [];
        const byId = new Map<string, SupportMessage>();
        for (const item of existing) byId.set(item.messageId, item);
        for (const item of safeMsgs) byId.set(item.messageId, item);
        const merged = Array.from(byId.values()).sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt)
        );
        return {
          ...prev,
          [ticket.ticketId]: viewer
            ? filterVisibleTicketMessages(merged, ticket, viewer.role, viewer.uid)
            : merged.filter((m) => !m.isInternal),
        };
      });
    }
    return { ticket, messages: safeMsgs };
  };

  const notifyLocalSupportCreated = (ticket: SupportTicket) => {
    if (ticket.userId) {
      pushNotification(
        ticket.userId,
        ticket.userRole === 'guest' ? 'student' : (ticket.userRole as UserRole),
        `Support Ticket Created — ${ticket.ticketNumber}`,
        `Your request "${ticket.subject}" has been logged with Customer Care.`,
        { category: 'support', relatedTicketId: ticket.ticketId }
      );
    }
    pushNotification(
      'demo_tech_manager',
      'super_admin',
      `New Support Ticket ${ticket.ticketNumber}`,
      `${ticket.userName} (${ticket.userRole}) submitted: ${ticket.subject}`,
      { category: 'support', relatedTicketId: ticket.ticketId }
    );
    if (ticket.assignedQueue === 'sug_support') {
      pushNotification(
        'demo_sug_president',
        'sug_admin',
        `New SUG Support Ticket ${ticket.ticketNumber}`,
        `${ticket.userName} submitted: ${ticket.subject}`,
        { category: 'support', relatedTicketId: ticket.ticketId }
      );
    }
  };

  const refreshSupportTickets = async (): Promise<void> => {
    const actor = currentUserRef.current;
    if (!actor) {
      setSupportTickets([]);
      setSupportMessagesByTicket({});
      return;
    }

    setIsLoadingSupportTickets(true);
    try {
      if (!actor.isDemo && supabaseConfigured) {
        const edgeRes = await invokeSupabaseEdgeFunction<{
          tickets?: Record<string, any>[];
          messages?: Record<string, any>[];
        }>('support-tickets', { action: 'list' });
        if (edgeRes.ok && edgeRes.data) {
          const tickets = (edgeRes.data.tickets || []).map(mapSupportTicketRow);
          const grouped: Record<string, SupportMessage[]> = {};
          const byId = new Map(tickets.map((t) => [t.ticketId, t]));
          for (const rawMsg of edgeRes.data.messages || []) {
            const msg = mapSupportMessageRow(rawMsg);
            const parent = byId.get(msg.ticketId);
            if (!parent) continue;
            if (msg.isInternal && !canViewerManageTicket(parent, actor.role)) continue;
            grouped[msg.ticketId] = grouped[msg.ticketId] || [];
            grouped[msg.ticketId].push(msg);
          }
          setSupportTickets(tickets);
          setSupportMessagesByTicket(grouped);
          setIsLoadingSupportTickets(false);
          return;
        }
        if (edgeRes.status && edgeRes.status !== 404) {
          setIsLoadingSupportTickets(false);
          return;
        }
      }

      const headers = await buildSupportHeaders(actor);
      const res = await fetch('/api/support/tickets', { method: 'GET', headers });
      if (!res.ok) {
        setIsLoadingSupportTickets(false);
        return;
      }
      const data = (await res.json()) as {
        tickets?: Record<string, any>[];
        messagesByTicket?: Record<string, Record<string, any>[]>;
      };
      const tickets = (data.tickets || []).map(mapSupportTicketRow);
      const nextMsgs: Record<string, SupportMessage[]> = {};
      for (const t of tickets) {
        const rawList = data.messagesByTicket?.[t.ticketId] || [];
        const mapped = rawList.map(mapSupportMessageRow);
        nextMsgs[t.ticketId] = filterVisibleTicketMessages(mapped, t, actor.role, actor.uid);
      }
      setSupportTickets(tickets);
      setSupportMessagesByTicket(nextMsgs);
    } catch {
      // Preserve UI state when offline
    } finally {
      setIsLoadingSupportTickets(false);
    }
  };

  useEffect(() => {
    void fetch('/api/support/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.aiConfigured === 'boolean') {
          setSupportAiConfigured(data.aiConfigured);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (currentUser) {
      void refreshSupportTickets();
    } else {
      setSupportTickets([]);
      setSupportMessagesByTicket({});
    }
  }, [currentUser?.uid, currentUser?.role]);

  const sendSupportChatMessage = async (input: {
    message: string;
    history: { role: 'user' | 'assistant'; content: string }[];
    sessionKey: string;
    guestName?: string;
    guestEmail?: string;
  }) => {
    const actor = currentUserRef.current;
    const unreadNotifCount = actor
      ? notifications.filter(
          (n) => !n.read && (n.recipientUid === actor.uid || n.recipientRole === actor.role)
        ).length
      : 0;
    const scoped = sanitizeUserContextForAi({
      currentUser: actor,
      bookings,
      disputes,
      transactions,
      properties,
      unreadNotificationsCount: unreadNotifCount,
    });

    if (actor && !actor.isDemo && supabaseConfigured) {
      const edgeRes = await invokeSupabaseEdgeFunction<{
        reply?: string;
        escalated?: boolean;
        ticket?: Record<string, any>;
        ticketNumber?: string;
        error?: string;
        aiConfigured?: boolean;
      }>('support-chat', {
        message: input.message,
        history: input.history,
        sessionKey: input.sessionKey,
        scopedContext: scoped.summaryText,
        guestName: input.guestName,
        guestEmail: input.guestEmail,
      });

      if (edgeRes.ok && edgeRes.data?.reply) {
        let mappedTicket: SupportTicket | undefined;
        if (edgeRes.data.ticket) {
          const merged = mergeTicketAndMessages(edgeRes.data.ticket, [], actor);
          mappedTicket = merged.ticket;
          void refreshSupportTickets();
          appendAudit(
            'SUPPORT_TICKET_ESCALATED',
            'support_ticket',
            mappedTicket.ticketNumber,
            `AI escalated support ticket ${mappedTicket.ticketNumber}: ${mappedTicket.subject}`
          );
        }
        return {
          ok: true,
          reply: edgeRes.data.reply,
          escalated: Boolean(edgeRes.data.escalated),
          ticket: mappedTicket,
          ticketNumber: edgeRes.data.ticketNumber || mappedTicket?.ticketNumber,
          aiConfigured: true,
        };
      }

      if (edgeRes.status === 503) {
        setSupportAiConfigured(false);
        return {
          ok: false,
          aiConfigured: false,
          error:
            edgeRes.error ||
            'AI Customer Care requires GEMINI_API_KEY configured on the server. Please use Speak to Support to send your request to our human team.',
        };
      }

      if (edgeRes.status && edgeRes.status !== 404) {
        return {
          ok: false,
          error: edgeRes.error || 'Unable to reach AI Customer Care.',
        };
      }
    }

    try {
      const headers = await buildSupportHeaders(actor, {
        guestName: input.guestName,
        guestEmail: input.guestEmail,
      });
      const res = await fetch('/api/support/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: input.message,
          history: input.history,
          sessionKey: input.sessionKey,
          scopedContext: scoped.summaryText,
          guestName: input.guestName,
          guestEmail: input.guestEmail,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 503) {
          setSupportAiConfigured(false);
        }
        return {
          ok: false,
          aiConfigured: data?.aiConfigured,
          error:
            data?.error ||
            'ABSU LodgeSafe AI Assistant is currently unavailable. Please use Speak to Support.',
        };
      }

      setSupportAiConfigured(true);
      let mappedTicket: SupportTicket | undefined;
      if (data.ticket) {
        const merged = mergeTicketAndMessages(data.ticket, data.messages || [], actor);
        mappedTicket = merged.ticket;
        notifyLocalSupportCreated(mappedTicket);
        appendAudit(
          'SUPPORT_TICKET_ESCALATED',
          'support_ticket',
          mappedTicket.ticketNumber,
          `AI escalated ticket ${mappedTicket.ticketNumber} (${mappedTicket.assignedQueue}).`
        );
      }

      return {
        ok: true,
        reply: String(data.reply || ''),
        escalated: Boolean(data.escalated),
        ticket: mappedTicket,
        ticketNumber: data.ticketNumber || mappedTicket?.ticketNumber,
        aiConfigured: true,
      };
    } catch {
      return {
        ok: false,
        error:
          'Unable to reach the Customer Care server right now. Please try again or use Speak to Support.',
      };
    }
  };

  const createHumanSupportTicket = async (input: {
    subject: string;
    question: string;
    category: SupportCategory;
    aiConversationSummary?: string;
    relatedBookingRef?: string;
    relatedPropertyId?: string;
    guestName?: string;
    guestEmail?: string;
  }) => {
    const actor = currentUserRef.current;

    if (actor && !actor.isDemo && supabaseConfigured) {
      const edgeRes = await invokeSupabaseEdgeFunction<{
        ok?: boolean;
        ticket?: Record<string, any>;
        confirmationMessage?: string;
        error?: string;
      }>('support-tickets', {
        action: 'create',
        subject: input.subject,
        question: input.question,
        category: input.category,
        aiConversationSummary: input.aiConversationSummary,
        relatedBookingRef: input.relatedBookingRef,
        relatedPropertyId: input.relatedPropertyId,
      });

      if (edgeRes.ok && edgeRes.data?.ticket) {
        const merged = mergeTicketAndMessages(edgeRes.data.ticket, [], actor);
        const confirmationMessage =
          edgeRes.data.confirmationMessage ||
          formatTicketEscalationMessage(merged.ticket.ticketNumber);
        appendAudit(
          'SUPPORT_TICKET_CREATED',
          'support_ticket',
          merged.ticket.ticketNumber,
          `Created support ticket ${merged.ticket.ticketNumber}: ${merged.ticket.subject}`
        );
        void refreshSupportTickets();
        showToast('success', `Support ticket ${merged.ticket.ticketNumber} created.`);
        return { ok: true, ticket: merged.ticket, confirmationMessage };
      }

      if (edgeRes.status && edgeRes.status !== 404) {
        return {
          ok: false,
          error: edgeRes.error || 'Could not submit your support request.',
        };
      }
    }

    try {
      const headers = await buildSupportHeaders(actor, {
        guestName: input.guestName,
        guestEmail: input.guestEmail,
      });
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ticket) {
        return {
          ok: false,
          error: data?.error || 'Could not create your support ticket. Please try again.',
        };
      }
      const merged = mergeTicketAndMessages(data.ticket, data.messages || [], actor);
      notifyLocalSupportCreated(merged.ticket);
      appendAudit(
        'SUPPORT_TICKET_CREATED',
        'support_ticket',
        merged.ticket.ticketNumber,
        `Created support ticket ${merged.ticket.ticketNumber} (${merged.ticket.assignedQueue}).`
      );
      showToast('success', `Support ticket ${merged.ticket.ticketNumber} created.`);
      return {
        ok: true,
        ticket: merged.ticket,
        confirmationMessage:
          data.confirmationMessage || formatTicketEscalationMessage(merged.ticket.ticketNumber),
      };
    } catch {
      return {
        ok: false,
        error: 'Network error while submitting your support ticket. Your ticket was not saved.',
      };
    }
  };

  const replyToSupportTicket = async (input: {
    ticketId: string;
    message: string;
    isInternal?: boolean;
    nextStatus?: SupportStatus;
  }): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentUserRef.current;
    if (!actor) {
      return { ok: false, error: 'Please sign in to reply to a support ticket.' };
    }
    const targetTicket = supportTickets.find((t) => t.ticketId === input.ticketId);
    const isStaffAction =
      Boolean(input.isInternal) ||
      (targetTicket ? canViewerManageTicket(targetTicket, actor.role) : false);

    if (!actor.isDemo && supabaseConfigured) {
      const fnName = isStaffAction ? 'support-ticket-manage' : 'support-tickets';
      const payload = isStaffAction
        ? {
            action: input.isInternal ? 'internal_note' : 'reply',
            ticketId: input.ticketId,
            message: input.message,
            isInternal: Boolean(input.isInternal),
            nextStatus: input.nextStatus,
          }
        : {
            action: 'reply',
            ticketId: input.ticketId,
            message: input.message,
          };

      const edgeRes = await invokeSupabaseEdgeFunction<{
        ok?: boolean;
        ticket?: Record<string, any>;
        message?: Record<string, any>;
        error?: string;
      }>(fnName, payload);

      if (edgeRes.ok) {
        if (edgeRes.data?.ticket && edgeRes.data?.message) {
          mergeTicketAndMessages(edgeRes.data.ticket, [edgeRes.data.message], actor);
        } else {
          void refreshSupportTickets();
        }
        appendAudit(
          input.isInternal ? 'SUPPORT_INTERNAL_NOTE_ADDED' : 'SUPPORT_REPLY_POSTED',
          'support_ticket',
          targetTicket?.ticketNumber || input.ticketId,
          `${actor.fullName} posted ${input.isInternal ? 'an internal note' : 'a reply'}.`
        );
        showToast('success', input.isInternal ? 'Internal staff note saved.' : 'Reply sent.');
        return { ok: true };
      }

      if (edgeRes.status && edgeRes.status !== 404) {
        return { ok: false, error: edgeRes.error || 'Could not send reply.' };
      }
    }

    try {
      const headers = await buildSupportHeaders(actor);
      const res = await fetch(
        `/api/support/tickets/${encodeURIComponent(input.ticketId)}/reply`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            message: input.message,
            isInternal: Boolean(input.isInternal),
            nextStatus: input.nextStatus,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ticket || !data?.message) {
        return { ok: false, error: data?.error || 'Could not send reply.' };
      }
      const merged = mergeTicketAndMessages(data.ticket, [data.message], actor);
      if (isStaffAction && !input.isInternal && merged.ticket.userId) {
        pushNotification(
          merged.ticket.userId,
          merged.ticket.userRole === 'guest'
            ? 'student'
            : (merged.ticket.userRole as UserRole),
          `Support Reply — ${merged.ticket.ticketNumber}`,
          `${actor.fullName} replied to "${merged.ticket.subject}".`,
          { category: 'support', relatedTicketId: merged.ticket.ticketId }
        );
      }
      appendAudit(
        input.isInternal ? 'SUPPORT_INTERNAL_NOTE_ADDED' : 'SUPPORT_REPLY_POSTED',
        'support_ticket',
        merged.ticket.ticketNumber,
        `${actor.fullName} posted ${input.isInternal ? 'an internal note' : 'a reply'}.`
      );
      showToast('success', input.isInternal ? 'Internal staff note saved.' : 'Reply sent.');
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error sending support reply.' };
    }
  };

  const manageSupportTicketAsStaff = async (input: {
    ticketId: string;
    status?: SupportStatus;
    priority?: SupportPriority;
    assignedQueue?: SupportQueue;
    assignToSelf?: boolean;
    unassign?: boolean;
    markStaffRead?: boolean;
  }): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentUserRef.current;
    if (!actor) return { ok: false, error: 'Authentication required.' };

    if (!actor.isDemo && supabaseConfigured) {
      const edgeRes = await invokeSupabaseEdgeFunction<{
        ok?: boolean;
        ticket?: Record<string, any>;
        error?: string;
      }>('support-ticket-manage', {
        action: input.markStaffRead ? 'mark_staff_read' : 'update_meta',
        ticketId: input.ticketId,
        status: input.status,
        priority: input.priority,
        assignedQueue: input.assignedQueue,
        assignToSelf: input.assignToSelf,
        unassign: input.unassign,
      });

      if (edgeRes.ok) {
        if (edgeRes.data?.ticket) {
          mergeTicketAndMessages(edgeRes.data.ticket, [], actor);
        } else if (input.markStaffRead) {
          setSupportTickets((prev) =>
            prev.map((t) => (t.ticketId === input.ticketId ? { ...t, unreadByStaff: false } : t))
          );
        }
        if (!input.markStaffRead) {
          appendAudit(
            'SUPPORT_TICKET_UPDATED',
            'support_ticket',
            input.ticketId,
            `Updated ticket workflow (${input.status || input.priority || input.assignedQueue || 'assignment'}).`
          );
          showToast('success', 'Support ticket updated.');
        }
        return { ok: true };
      }

      if (edgeRes.status && edgeRes.status !== 404) {
        return { ok: false, error: edgeRes.error || 'Could not update support ticket.' };
      }
    }

    try {
      const headers = await buildSupportHeaders(actor);
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(input.ticketId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ticket) {
        return { ok: false, error: data?.error || 'Could not update ticket.' };
      }
      const merged = mergeTicketAndMessages(data.ticket, [], actor);
      if (input.status && merged.ticket.userId) {
        pushNotification(
          merged.ticket.userId,
          merged.ticket.userRole === 'guest'
            ? 'student'
            : (merged.ticket.userRole as UserRole),
          `Ticket ${merged.ticket.ticketNumber} — ${input.status}`,
          `Your support request "${merged.ticket.subject}" is now ${input.status}.`,
          { category: 'support', relatedTicketId: merged.ticket.ticketId }
        );
      }
      if (!input.markStaffRead) {
        appendAudit(
          'SUPPORT_TICKET_UPDATED',
          'support_ticket',
          merged.ticket.ticketNumber,
          `Updated ticket ${merged.ticket.ticketNumber} (${input.status || input.priority || input.assignedQueue || 'assignment'}).`
        );
        showToast('success', `Ticket ${merged.ticket.ticketNumber} updated.`);
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error updating support ticket.' };
    }
  };

  const markSupportTicketRead = async (ticketId: string): Promise<void> => {
    const actor = currentUserRef.current;
    setSupportTickets((prev) =>
      prev.map((t) => (t.ticketId === ticketId ? { ...t, unreadByUser: false } : t))
    );
    if (!actor) return;

    if (!actor.isDemo && supabaseConfigured) {
      const edgeRes = await invokeSupabaseEdgeFunction('support-tickets', {
        action: 'mark_read',
        ticketId,
      });
      if (edgeRes.ok || (edgeRes.status && edgeRes.status !== 404)) return;
    }

    try {
      const headers = await buildSupportHeaders(actor);
      await fetch(`/api/support/tickets/${encodeURIComponent(ticketId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ markUserRead: true }),
      });
    } catch {
      // Non-fatal
    }
  };

  return (
    <MarketplaceContext.Provider
      value={{
        activePage,
        setActivePage,
        studentSection,
        setStudentSection,
        agentSection,
        setAgentSection,
        agentSectionResetTick,
        sugSection,
        setSugSection,
        techSection,
        setTechSection,
        navigateToDashboardSection,
        homeScrollRequest,
        clearHomeScrollRequest,
        navigateToHomeSection,
        selectedPropertyId,
        openPropertyDetails,
        currentUser,
        authReady,
        authError,
        clearAuthError,
        isLoadingData,
        dataError,
        retryDataSync,
        supabaseConfigured,
        supabaseConnected,
        realtimeConnected,
        authModalOpen,
        setAuthModalOpen,
        checkoutProperty,
        setCheckoutProperty,
        checkoutRoom,
        setCheckoutRoom,
        activeReservation,
        activeAuthFlow,
        authCallbackState,
        authLinkError,
        authDiagnostics,
        clearAuthFlow,
        retryAuthCallbackVerification,
        completeOnboardingSuccessRedirect,
        requestExpiredInviteResend,
        pendingVerificationEmail,
        setPendingVerificationEmail,
        profileSyncWarning,
        retryStudentProfileSync,
        signInWithGoogle,
        signInWithSupabaseEmail,
        requestPasswordReset,
        completeAgentInviteOnboarding,
        completeAdminInviteOnboarding,
        completePasswordRecovery,
        switchDemoRole,
        registerStudentAccount,
        resendStudentVerificationEmail,
        agentInvitations,
        isLoadingAgentInvitations,
        fetchAgentInvitationsAsAdmin,
        inviteAgentAsAdmin,
        manageAgentInvitationAsAdmin,
        adminInvitations,
        bootstrappedAdmins,
        isLoadingAdminDirectory,
        fetchAdminDirectoryAsTech,
        inviteSugAdminAsTech,
        inviteTechAdminAsTech,
        manageAdminAccessAsTech,
        managedAccounts,
        accountDeletionHistory,
        isLoadingManagedAccounts,
        managedAccountsError,
        fetchManagedAccountsAsTech,
        permanentlyDeleteAccountAsTech,
        logoutUser,
        settings,
        updatePlatformSettings,
        agents,
        sugAdmins,
        landlords,
        bankChangeRequests,
        beneficiaryAccounts,
        commissionAllocations,
        confirmationTokens,
        reservations,
        properties,
        bookings,
        transactions,
        disputes,
        settlements,
        refunds,
        paymentEvents,
        notifications,
        notificationLogs,
        reviews,
        auditLogs,
        backups,
        announcements,
        appErrorLogs,
        toast,
        showToast,
        reserveRoomForStudent,
        releaseRoomReservation,
        initializeAndVerifyBooking,
        submitDirectRentPaymentReport,
        confirmLandlordPaymentByToken,
        adminVerifyDirectRentPayment,
        submitInspectionContactInfo,
        confirmLodgeAndReleaseFunds,
        submitRefundDispute,
        resolveDisputeAsSug,
        processApprovedRefund,
        triggerProcessSplitsAsSuperAdmin,
        retrySettlementTransferAsSuperAdmin,
        createLandlordRecord,
        submitLandlordBankChangeRequest,
        reviewBankChangeRequestAsAdmin,
        retryNotificationLogAsAdmin,
        ensureAgentDraftProperty,
        saveDraftPropertyMediaItem,
        deleteDraftPropertyMediaItem,
        submitNewLodge,
        updateLodge,
        getPrivateDocumentSignedUrl,
        addOrUpdateRoomUnit,
        updateLodgeLocationPin,
        toggleLodgeAvailability,
        reviewLodgeAsSug,
        deleteLodgeAsSuperAdmin,
        reviewAgentAsSuperAdmin,
        createSugAdminAsSuperAdmin,
        toggleSugAdminStatusAsSuperAdmin,
        markNotificationRead,
        markAllNotificationsRead,
        submitPropertyReview,
        reportPropertyOrAgent,
        simulateWebhookCheck,
        createBackupSnapshot,
        publishAnnouncement,
        updateUserRoleAsTech,
        supportTickets,
        supportMessagesByTicket,
        isLoadingSupportTickets,
        supportAiConfigured,
        supportWidgetOpen,
        setSupportWidgetOpen,
        refreshSupportTickets,
        sendSupportChatMessage,
        createHumanSupportTicket,
        replyToSupportTicket,
        manageSupportTicketAsStaff,
        markSupportTicketRead,
        policies,
        policyFocusSlug,
        setPolicyFocusSlug,
        openPoliciesPage,
        myPolicyAcceptances,
        policyAuditLogs,
        policyAcceptanceStats: policies.map((p) => {
          const pubId = p.publishedVersion?.versionId || null;
          const totalAcceptances = policyAcceptancesAll.filter(
            (a) => a.policyId === p.document.policyId
          ).length;
          const currentVersionAcceptances = pubId
            ? policyAcceptancesAll.filter((a) => a.policyVersionId === pubId).length
            : 0;
          const distinctEarlierUsers = new Set(
            policyAcceptancesAll
              .filter((a) => a.policyId === p.document.policyId && a.policyVersionId !== pubId && a.userId)
              .map((a) => a.userId)
          );
          const distinctCurrentUsers = new Set(
            policyAcceptancesAll
              .filter((a) => a.policyVersionId === pubId && a.userId)
              .map((a) => a.userId)
          );
          let pendingReacceptanceUsersEstimate = 0;
          if (p.publishedVersion?.requiresReacceptance) {
            distinctEarlierUsers.forEach((uid) => {
              if (!distinctCurrentUsers.has(uid)) pendingReacceptanceUsersEstimate += 1;
            });
          }
          return {
            policyId: p.document.policyId,
            policySlug: p.document.slug,
            policyTitle: p.document.title,
            publishedVersionId: pubId,
            publishedVersionNumber: p.publishedVersion?.versionNumber || null,
            totalAcceptances,
            currentVersionAcceptances,
            pendingReacceptanceUsersEstimate,
          };
        }),
        pendingReacceptancePolicies: getPendingReacceptancePolicies(
          policies,
          myPolicyAcceptances,
          currentUser?.uid,
          currentUser?.role
        ),
        isLoadingPolicies,
        refreshPolicies,
        recordPolicyAcceptances,
        managePolicyAsAdmin: async (payload) => {
          if (!currentUser || !isAnyAdminRole(currentUser.role)) {
            return { ok: false, error: 'Only authorized administrators can manage policies.' };
          }

          if (!currentUser.isDemo && isSupabaseConfigured()) {
            const res = await invokeSupabaseEdgeFunction<{ ok: boolean; error?: string }>(
              'manage-policies',
              payload
            );
            if (!res.ok || !res.data?.ok) {
              return { ok: false, error: res.error || res.data?.error || 'Policy operation failed.' };
            }
            await refreshPoliciesInternal(currentUser);
            return { ok: true };
          }

          // Sandbox preview implementation preserving identical immutability and RBAC rules
          const now = new Date().toISOString();
          const today = now.slice(0, 10);

          if (payload.action === 'create_policy') {
            if (!isSuperAdminRole(currentUser.role) && currentUser.role !== 'sug_president') {
              return { ok: false, error: 'Only Technical Admin or SUG President may create policies.' };
            }
            const title = String(payload.title || '').trim();
            const slug = String(payload.slug || '').trim().toLowerCase();
            const summary = String(payload.summary || '').trim();
            const sections = payload.sections || [];
            const audienceRoles = payload.audienceRoles || ['public'];
            const containsInternalSplit = Boolean(payload.containsInternalSplit);
            const isInternalGovernance = Boolean(payload.isInternalGovernance);
            if (!title || !slug || !summary) {
              return { ok: false, error: 'Title, slug, and summary are required.' };
            }
            const check = validatePolicyVersionContent({
              document: { audienceRoles, containsInternalSplit, isInternalGovernance },
              sections,
            });
            if (!check.valid) return { ok: false, error: check.error };

            const policyId = `pol_${Date.now().toString().slice(-6)}`;
            const versionNumber = payload.versionNumber || '1.0.0';
            const versionId = `ver_${policyId}_${versionNumber.replace(/\./g, '_')}`;
            const newDoc: PolicyDocumentRecord = {
              policyId,
              slug,
              documentNumber: policies.length + 1,
              title,
              category: payload.category || 'legal_general',
              summary,
              audienceRoles,
              governanceOwner: isSuperAdminRole(currentUser.role)
                ? payload.governanceOwner || 'tech_admin'
                : 'sug_admin',
              isInternalGovernance,
              containsInternalSplit,
              isMandatorySignup: Boolean(payload.isMandatorySignup),
              isMandatoryOnboarding: Boolean(payload.isMandatoryOnboarding),
              isMandatoryBooking: Boolean(payload.isMandatoryBooking),
              isMandatoryListing: Boolean(payload.isMandatoryListing),
              hasPendingDecisions: Boolean(payload.hasPendingDecisions),
              pendingDecisionNotes: payload.pendingDecisionNotes,
              displayOrder: policies.length + 1,
              isActive: true,
              createdAt: now,
              updatedAt: now,
            };
            const newDraft: PolicyVersionRecord = {
              versionId,
              policyId,
              versionNumber,
              status: 'draft',
              effectiveDate: payload.effectiveDate || today,
              lastUpdated: today,
              changeSummary: payload.changeSummary || 'Initial draft created.',
              requiresReacceptance: Boolean(payload.requiresReacceptance),
              sections,
              createdByUid: currentUser.uid,
              createdByName: currentUser.fullName,
              createdAt: now,
            };
            setPolicies((prev) => [
              ...prev,
              { document: newDoc, versions: [newDraft], publishedVersion: null, draftVersion: newDraft },
            ]);
            setPolicyAuditLogs((prev) => [
              {
                auditId: `pa_${Date.now()}`,
                policyId,
                policySlug: slug,
                versionId,
                versionNumber,
                actorId: currentUser.uid,
                actorName: currentUser.fullName,
                actorRole: currentUser.role,
                action: 'policy_created',
                details: `Created draft "${title}" v${versionNumber}.`,
                createdAt: now,
              },
              ...prev,
            ]);
            return { ok: true };
          }

          const targetEntry = policies.find((p) => p.document.policyId === payload.policyId);
          if (!targetEntry && payload.action !== 'update_draft' && payload.action !== 'publish' && payload.action !== 'retire') {
            return { ok: false, error: 'Policy not found.' };
          }

          if (payload.action === 'create_version' && targetEntry) {
            const perm = canManagePolicyDocument(currentUser.role, targetEntry.document);
            if (!perm.canEdit) return { ok: false, error: perm.reason };
            if (targetEntry.draftVersion) {
              return { ok: false, error: 'A draft already exists for this policy.' };
            }
            const verNum = String(payload.versionNumber || '').trim();
            const sections = payload.sections || targetEntry.publishedVersion?.sections || [];
            const check = validatePolicyVersionContent({
              document: targetEntry.document,
              sections,
            });
            if (!check.valid) return { ok: false, error: check.error };
            const verId = `ver_${targetEntry.document.policyId}_${verNum.replace(/\./g, '_')}`;
            const draft: PolicyVersionRecord = {
              versionId: verId,
              policyId: targetEntry.document.policyId,
              versionNumber: verNum,
              status: 'draft',
              effectiveDate: payload.effectiveDate || today,
              lastUpdated: today,
              changeSummary: payload.changeSummary || `Draft v${verNum} created.`,
              requiresReacceptance: Boolean(payload.requiresReacceptance),
              sections,
              createdByUid: currentUser.uid,
              createdByName: currentUser.fullName,
              createdAt: now,
            };
            setPolicies((prev) =>
              prev.map((p) =>
                p.document.policyId === targetEntry.document.policyId
                  ? { ...p, versions: [draft, ...p.versions], draftVersion: draft }
                  : p
              )
            );
            setPolicyAuditLogs((prev) => [
              {
                auditId: `pa_${Date.now()}`,
                policyId: targetEntry.document.policyId,
                policySlug: targetEntry.document.slug,
                versionId: verId,
                versionNumber: verNum,
                actorId: currentUser.uid,
                actorName: currentUser.fullName,
                actorRole: currentUser.role,
                action: 'version_created',
                details: `Created draft v${verNum} for "${targetEntry.document.title}".`,
                createdAt: now,
              },
              ...prev,
            ]);
            return { ok: true };
          }

          if (payload.action === 'update_draft') {
            const entry = policies.find((p) => p.draftVersion?.versionId === payload.versionId);
            if (!entry || !entry.draftVersion) {
              return { ok: false, error: 'Only an active draft version can be edited.' };
            }
            const perm = canManagePolicyDocument(currentUser.role, entry.document);
            if (!perm.canEdit) return { ok: false, error: perm.reason };
            const sections = payload.sections || entry.draftVersion.sections;
            const check = validatePolicyVersionContent({ document: entry.document, sections });
            if (!check.valid) return { ok: false, error: check.error };
            const updatedDraft: PolicyVersionRecord = {
              ...entry.draftVersion,
              sections,
              effectiveDate: payload.effectiveDate || entry.draftVersion.effectiveDate,
              lastUpdated: today,
              changeSummary: payload.changeSummary ?? entry.draftVersion.changeSummary,
              requiresReacceptance:
                typeof payload.requiresReacceptance === 'boolean'
                  ? payload.requiresReacceptance
                  : entry.draftVersion.requiresReacceptance,
            };
            setPolicies((prev) =>
              prev.map((p) =>
                p.document.policyId === entry.document.policyId
                  ? {
                      ...p,
                      document: {
                        ...p.document,
                        hasPendingDecisions:
                          typeof payload.hasPendingDecisions === 'boolean'
                            ? payload.hasPendingDecisions
                            : p.document.hasPendingDecisions,
                        pendingDecisionNotes:
                          payload.pendingDecisionNotes !== undefined
                            ? payload.pendingDecisionNotes
                            : p.document.pendingDecisionNotes,
                        updatedAt: now,
                      },
                      draftVersion: updatedDraft,
                      versions: p.versions.map((v) =>
                        v.versionId === updatedDraft.versionId ? updatedDraft : v
                      ),
                    }
                  : p
              )
            );
            setPolicyAuditLogs((prev) => [
              {
                auditId: `pa_${Date.now()}`,
                policyId: entry.document.policyId,
                policySlug: entry.document.slug,
                versionId: updatedDraft.versionId,
                versionNumber: updatedDraft.versionNumber,
                actorId: currentUser.uid,
                actorName: currentUser.fullName,
                actorRole: currentUser.role,
                action: 'draft_saved',
                details: `Saved draft edits on "${entry.document.title}" v${updatedDraft.versionNumber}.`,
                createdAt: now,
              },
              ...prev,
            ]);
            return { ok: true };
          }

          if (payload.action === 'publish') {
            if (!payload.confirmed) {
              return { ok: false, error: 'Explicit publish confirmation is required.' };
            }
            const entry = policies.find((p) => p.draftVersion?.versionId === payload.versionId);
            if (!entry || !entry.draftVersion) {
              return { ok: false, error: 'Draft version not found for publishing.' };
            }
            const perm = canManagePolicyDocument(currentUser.role, entry.document);
            if (!perm.canPublish) return { ok: false, error: perm.reason };
            const check = validatePolicyVersionContent({
              document: entry.document,
              sections: entry.draftVersion.sections,
            });
            if (!check.valid) return { ok: false, error: check.error };

            const publishedVer: PolicyVersionRecord = {
              ...entry.draftVersion,
              status: 'published',
              effectiveDate: payload.effectiveDate || entry.draftVersion.effectiveDate,
              lastUpdated: today,
              requiresReacceptance:
                typeof payload.requiresReacceptance === 'boolean'
                  ? payload.requiresReacceptance
                  : entry.draftVersion.requiresReacceptance,
              publishedByUid: currentUser.uid,
              publishedByName: currentUser.fullName,
              publishedAt: now,
            };
            setPolicies((prev) =>
              prev.map((p) => {
                if (p.document.policyId !== entry.document.policyId) return p;
                const nextVersions = p.versions.map((v) => {
                  if (v.versionId === publishedVer.versionId) return publishedVer;
                  if (v.status === 'published') return { ...v, status: 'retired' as const, retiredAt: now };
                  return v;
                });
                return {
                  ...p,
                  document: { ...p.document, updatedAt: now },
                  versions: nextVersions,
                  publishedVersion: publishedVer,
                  draftVersion: null,
                };
              })
            );
            setPolicyAuditLogs((prev) => [
              {
                auditId: `pa_${Date.now()}`,
                policyId: entry.document.policyId,
                policySlug: entry.document.slug,
                versionId: publishedVer.versionId,
                versionNumber: publishedVer.versionNumber,
                actorId: currentUser.uid,
                actorName: currentUser.fullName,
                actorRole: currentUser.role,
                action: 'version_published',
                details: `Published "${entry.document.title}" v${publishedVer.versionNumber}.`,
                createdAt: now,
              },
              ...prev,
            ]);
            return { ok: true };
          }

          if (payload.action === 'retire') {
            const entry = policies.find((p) => p.publishedVersion?.versionId === payload.versionId);
            if (!entry || !entry.publishedVersion) {
              return { ok: false, error: 'Active published version not found.' };
            }
            const retiredVersion = entry.publishedVersion;
            const perm = canManagePolicyDocument(currentUser.role, entry.document);
            if (!perm.canPublish) return { ok: false, error: perm.reason };
            setPolicies((prev) =>
              prev.map((p) => {
                if (p.document.policyId !== entry.document.policyId) return p;
                const nextVersions = p.versions.map((v) =>
                  v.versionId === payload.versionId
                    ? { ...v, status: 'retired' as const, retiredAt: now }
                    : v
                );
                return { ...p, versions: nextVersions, publishedVersion: null };
              })
            );
            setPolicyAuditLogs((prev) => [
              {
                auditId: `pa_${Date.now()}`,
                policyId: entry.document.policyId,
                policySlug: entry.document.slug,
                versionId: retiredVersion.versionId,
                versionNumber: retiredVersion.versionNumber,
                actorId: currentUser.uid,
                actorName: currentUser.fullName,
                actorRole: currentUser.role,
                action: 'version_retired',
                details: `Retired "${entry.document.title}" v${retiredVersion.versionNumber}.`,
                createdAt: now,
              },
              ...prev,
            ]);
            return { ok: true };
          }

          return { ok: false, error: 'Unsupported policy action.' };
        },
      }}
    >
      {children}
    </MarketplaceContext.Provider>
  );
}

export function useMarketplace() {
  const ctx = useContext(MarketplaceContext);
  if (!ctx) throw new Error('useMarketplace must be used within MarketplaceProvider');
  return ctx;
}
