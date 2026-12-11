export type UserRole =
  | 'student'
  | 'agent'
  | 'sug_admin'
  | 'sug_president'
  | 'super_admin'
  | 'tech_manager'
  | 'tech_admin';

export function isSuperAdminRole(role?: string | null): boolean {
  return role === 'super_admin' || role === 'tech_manager' || role === 'tech_admin';
}

export function isSugAdminRole(role?: string | null): boolean {
  return role === 'sug_admin' || role === 'sug_president';
}

export function isAnyAdminRole(role?: string | null): boolean {
  return isSuperAdminRole(role) || isSugAdminRole(role);
}

export function normalizeRole(role?: string | null): UserRole {
  if (role === 'tech_manager' || role === 'tech_admin' || role === 'super_admin') {
    return 'super_admin';
  }
  if (role === 'sug_admin' || role === 'sug_president') {
    return role;
  }
  if (role === 'agent') return 'agent';
  return 'student';
}

export type LocationArea =
  | 'Uturu'
  | 'School Gate'
  | 'ABSU Gate'
  | 'Okigwe Road'
  | 'Back Gate'
  | 'Inside School'
  | 'Uturu Main Town'
  | 'Eke-Okigwe Axis';

export const PRESET_PROPERTY_CATEGORIES = [
  'Self Contain',
  'Single Room',
  '2 Bedroom',
  '3 Bedroom',
  'Face Me I Face You',
  'Self-Contain',
  'Two-Bedroom',
  'Apartment',
  'Shared Hostel',
] as const;

export type PropertyCategory = (typeof PRESET_PROPERTY_CATEGORIES)[number] | (string & {});

export const ALLOWED_AGENT_FEES_NAIRA = [5000, 10000, 15000, 20000, 30000, 40000] as const;
export type AllowedAgentFeeNaira = (typeof ALLOWED_AGENT_FEES_NAIRA)[number];

export type AvailabilityStatus = 'Available' | 'Unavailable';

export type RoomStatus = 'Available' | 'Reserved' | 'Occupied' | 'Maintenance';

export type LodgeStatus =
  | 'Draft'
  | 'Pending'
  | 'Approved'
  | 'Rejected'
  | 'Booked'
  | 'Taken';

export type VerificationStatus =
  | 'Pending Verification'
  | 'SUG Verified'
  | 'Rejected'
  | 'Suspended';

export type AgentStatus =
  | 'Pending Approval'
  | 'Approved'
  | 'Rejected'
  | 'Suspended'
  | 'Banned';

export type BookingStatus =
  | 'Room Reserved'
  | 'Pending Payment'
  | 'Payment Failed'
  | 'Platform Charges Paid'
  | 'Awaiting Direct Rent Transfer'
  | 'Rent Payment Verification'
  | 'Payment Successful'
  | 'Awaiting Inspection'
  | 'Inspection Scheduled'
  | 'Dispute Requested'
  | 'Under SUG Review'
  | 'Refund Approved'
  | 'Refund Processing'
  | 'Refunded'
  | 'Confirmed'
  | 'Settlement Processing'
  | 'Settled'
  | 'Expired'
  | 'Cancelled';

export type PaymentHoldStatus =
  | 'unpaid'
  | 'held'
  | 'refund_pending'
  | 'refunded'
  | 'settlement_processing'
  | 'settled'
  | 'failed';

export type TransferStatus =
  | 'pending'
  | 'processing'
  | 'successful'
  | 'failed'
  | 'reversed';

export type InspectionTimeSlot =
  | 'Morning: 9am–12pm'
  | 'Afternoon: 12pm–4pm'
  | 'Evening: 4pm–6pm';

export type DisputeReason =
  | 'Agent did not show up'
  | 'Lodge is fake'
  | 'Caretaker does not know agent'
  | 'Lodge already taken'
  | 'Agent asked for extra money'
  | 'Lodge does not exist.'
  | 'Agent showed a different property.'
  | 'Landlord authorization could not be verified.'
  | 'Property differs from advertised photographs.'
  | 'Property is not as described.'
  | 'Landlord changed the agreed price.'
  | 'Property is unavailable.'
  | 'Other.';

export type DisputeStatus =
  | 'Dispute Requested'
  | 'Under SUG Review'
  | 'Refund Approved'
  | 'Refund Rejected'
  | 'Escalated'
  | 'Closed';

export type MediaCategory = 'exterior' | 'room' | 'bathroom' | 'kitchen' | 'road';

export type StorageBucketName =
  | 'lodge-images'
  | 'room-images'
  | 'lodge-videos'
  | 'road-media'
  | 'property-documents';

export type PropertyDocumentType =
  | 'landlord_authorization'
  | 'property_ownership_proof'
  | 'agent_verification_doc'
  | 'tenancy_agreement';

export interface PlatformSettings {
  agentCommissionPct: number; // Default 10% of annual rent
  inspectionFeeKobo: number; // Admin-configurable inspection fee (default ₦0)
  infrastructureFeeKobo: number; // Admin-configurable platform infrastructure fee (default ₦3,000 = 300000 kobo)
  reservationWindowMinutes: number; // Default 30 minutes atomic lock
  agentSharePct: number; // 40% of agent commission
  sugSharePct: number; // 35% of agent commission
  platformSharePct: number; // 25% of agent commission (Technical Team)
  holdDurationHours: number; // 48 hours settlement hold window
  maxCommissionPctOfRent: number;
  paymentMode: 'test_disabled' | 'paystack_test' | 'paystack_live';
  paystackPartnerApproved: boolean;
  absuMainGateLat: number; // Admin-configurable ABSU Main Gate starting latitude
  absuMainGateLng: number; // Admin-configurable ABSU Main Gate starting longitude
  absuMainGateLabel: string; // Starting landmark label
  absuMainGatePlaceId?: string; // Optional verified Google Maps Place ID for ABSU Main Entrance
  updatedAt: string;
}

export interface FinancialBreakdown {
  yearlyRentKobo: number; // Paid DIRECT to verified landlord bank account
  agentCommissionKobo: number; // 10% of yearly rent
  inspectionFeeKobo: number; // Admin-configurable optional inspection fee (default ₦0)
  infrastructureFeeKobo: number; // ₦3,000 (300000 kobo) Platform Infrastructure Fee
  totalBookingFeeKobo: number; // agentCommissionKobo + inspectionFeeKobo + infrastructureFeeKobo
  totalPayableKobo: number; // Total Platform Charges payable online (= totalBookingFeeKobo)
  agentSharePct: number; // 40
  sugSharePct: number; // 35
  platformSharePct: number; // 25 (Tech Team)
  agentEarningsKobo: number; // 40% of agentCommissionKobo
  sugAllocationKobo: number; // 35% of agentCommissionKobo
  platformAgentShareKobo: number; // 25% of agentCommissionKobo (Technical Team)
  platformInspectionFeeKobo: number; // infrastructureFeeKobo + inspectionFeeKobo
  platformTotalKobo: number; // platformAgentShareKobo + platformInspectionFeeKobo
  processingFeeEstimateKobo: number;
}

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  whatsappNumber?: string;
  role: UserRole;
  officeTitle?: string;
  isActive?: boolean;
  matricNumber?: string;
  department?: string;
  faculty?: string;
  isDemo?: boolean;
  createdAt: string;
}

export interface AgentProfile {
  agentId: string;
  ownerUid: string;
  fullName: string;
  phone: string;
  whatsappNumber?: string;
  email: string;
  absuId: string;
  ninLast4?: string;
  ninProtectedRef?: string;
  operatingArea: LocationArea;
  idDocumentName: string;
  idDocumentUrl?: string;
  profilePhotoUrl: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  paystackRecipientCode?: string;
  emergencyContact: string;
  experienceYears: number;
  status: AgentStatus;
  rating: number;
  completedInspections: number;
  complaintsCount: number;
  createdAt: string;
}

export type AgentInvitationStatus =
  | 'pending'
  | 'accepted'
  | 'expired'
  | 'suspended'
  | 'revoked';

export interface AgentInvitationRecord {
  invitationId: string;
  fullName: string;
  email: string;
  whatsappNumber: string;
  referenceNumber?: string;
  status: AgentInvitationStatus;
  invitedByUid: string;
  invitedByName: string;
  invitedByRole: UserRole;
  agentUserId?: string;
  invitedAt: string;
  lastSentAt: string;
  expiresAt: string;
  acceptedAt?: string;
  suspendedAt?: string;
  revokedAt?: string;
  resentCount: number;
  notes?: string;
}

export type AuthFlowType =
  | 'agent-invite'
  | 'admin-invite'
  | 'recovery'
  | 'student-verify'
  | 'link-error';

export type AdminInvitationRole = 'sug_admin' | 'sug_president' | 'tech_admin';

export type AdminInvitationStatus =
  | 'pending'
  | 'accepted'
  | 'expired'
  | 'suspended'
  | 'revoked';

export interface AdminInvitationRecord {
  invitationId: string;
  fullName: string;
  email: string;
  whatsappNumber: string;
  officeTitle: string;
  targetRole: AdminInvitationRole;
  status: AdminInvitationStatus;
  accountActive: boolean;
  invitedByUid: string;
  invitedByName: string;
  invitedByRole: UserRole;
  targetUserId?: string;
  invitedAt: string;
  lastSentAt: string;
  expiresAt: string;
  acceptedAt?: string;
  disabledAt?: string;
  revokedAt?: string;
  resentCount: number;
  notes?: string;
}

export interface BootstrappedAdminAccount {
  userId: string;
  fullName: string;
  email: string;
  whatsappNumber?: string;
  officeTitle: string;
  role: UserRole;
  accountActive: boolean;
  disabledAt?: string;
  updatedAt: string;
  source: 'bootstrap';
}

export interface LandlordRecord {
  landlordId: string;
  agentId: string;
  agentUid: string;
  fullName: string;
  phone: string;
  whatsappNumber?: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  verificationStatus: 'Pending Verification' | 'Verified' | 'Rejected' | 'Suspended';
  consentDocUrl: string;
  bankLocked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LandlordBankChangeRequest {
  requestId: string;
  landlordId: string;
  landlordName: string;
  requestedByAgentId: string;
  requestedByAgentName: string;
  oldBank: { bankName: string; accountNumber: string; accountName: string };
  newBank: { bankName: string; accountNumber: string; accountName: string };
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface PropertyMediaItem {
  id: string;
  type: 'image' | 'video';
  category?: MediaCategory;
  url: string;
  storageBucket?: StorageBucketName;
  storagePath?: string;
  mimeType?: string;
  roomId?: string;
  roomNumber?: string;
  uploadedBy?: string;
  isPrivate?: boolean;
  isCover?: boolean;
  displayOrder?: number;
  caption: string;
  fileName: string;
  sizeBytes: number;
}

export interface PropertyDocumentItem {
  id: string;
  propertyId: string;
  agentUid: string;
  documentType: PropertyDocumentType;
  storageBucket: 'property-documents';
  storagePath: string;
  fileName: string;
  mimeType?: string;
  fileSizeBytes: number;
  isPrivate: true;
  verificationStatus?: 'pending' | 'verified' | 'rejected';
  createdAt: string;
}

export interface RoomUnit {
  roomId: string;
  propertyId: string;
  roomNumber: string;
  roomType: PropertyCategory;
  floorLabel: string;
  yearlyRentKobo: number;
  status: RoomStatus;
  media: PropertyMediaItem[];
  amenities: string[];
  updatedAt: string;
}

export interface RoomReservation {
  reservationId: string;
  roomId: string;
  propertyId: string;
  studentUid: string;
  status: 'active' | 'payment_verification' | 'confirmed' | 'expired' | 'released';
  expiresAt: string;
  lockPausedForVerification: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PropertyReview {
  reviewId: string;
  propertyId: string;
  bookingReference: string;
  studentName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface PropertyListing {
  propertyId: string;
  landlordId?: string;
  agentUid: string;
  agentId: string;
  agentName: string;
  title: string;
  category: PropertyCategory;
  accommodationType?: string;
  locationArea: LocationArea;
  preciseAddress: string;
  coordinates: { lat: number; lng: number };
  entranceVerified?: boolean;
  startingLandmark?: string;
  distanceFromGateKm?: number;
  estimatedWalkMins?: number;
  estimatedDriveMins?: number;
  mapsVerificationStatus?: 'Verified Pin' | 'Pending Pin Audit';
  lastVerifiedAt?: string;
  yearlyRentKobo: number;
  agentCommissionKobo: number;
  inspectionFeeKobo: number;
  availableRooms: number;
  rooms: RoomUnit[];
  availabilityStatus: AvailabilityStatus;
  lodgeStatus: LodgeStatus;
  verificationStatus: VerificationStatus;
  rejectionReason?: string;
  flaggedSuspiciousReason?: string;
  landlordVerified?: boolean;
  featured: boolean;
  coverImageUrl: string;
  media: PropertyMediaItem[];
  roadMedia: PropertyMediaItem[];
  propertyDocuments?: PropertyDocumentItem[];
  videoTourUrl?: string;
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
  lastConfirmedAt: string;
  createdAt: string;
}

export interface InspectionContactDetails {
  fullName: string;
  phoneNumber: string;
  whatsappOrAltPhone: string;
  preferredTimeSlot: InspectionTimeSlot | string;
  campusMeetupPoint: string;
  notesForAgent?: string;
  submittedAt: string;
}

export interface LandlordPaymentReport {
  reportId: string;
  bookingReference: string;
  roomId: string;
  studentUid: string;
  landlordId?: string;
  expectedRentKobo: number;
  amountTransferredKobo: number;
  transferReference: string;
  transferDate: string;
  depositorName: string;
  proofUrl?: string;
  verificationStatus: 'pending_landlord_confirmation' | 'confirmed' | 'disputed' | 'admin_verified';
  verifiedBy?: string;
  verifiedAt?: string;
  createdAt: string;
}

export interface LandlordConfirmationTokenRecord {
  token: string;
  bookingReference: string;
  propertyId: string;
  propertyTitle: string;
  roomId: string;
  roomNumber: string;
  expectedRentKobo: number;
  amountTransferredKobo: number;
  transferReference: string;
  transferDate: string;
  depositorName: string;
  studentName: string;
  landlordName: string;
  landlordPhone: string;
  expiresAt: string;
  usedAt?: string;
  decision?: 'confirmed' | 'disputed';
  decisionNote?: string;
  createdAt: string;
}

export interface BookingRecord {
  bookingId: string;
  bookingReference: string;
  studentUid: string;
  studentName: string;
  studentPhone?: string;
  studentMatric: string;
  agentUid: string;
  agentName: string;
  agentPhone?: string;
  agentPhotoUrl?: string;
  propertyId: string;
  propertyTitle: string;
  propertyRoomType?: string;
  roomId?: string;
  roomNumber?: string;
  reservationId?: string;
  reservationExpiresAt?: string;
  propertyCoverUrl: string;
  locationArea: LocationArea;
  breakdown: FinancialBreakdown;
  status: BookingStatus;
  paymentStatus: 'Unpaid' | 'Held' | 'Test Paid' | 'Failed' | 'Refund Pending' | 'Refunded' | 'Settled';
  paymentHoldStatus: PaymentHoldStatus;
  inspectionRequested?: boolean;
  inspectionStatus: 'Optional / Not Requested' | 'Pending Schedule' | 'Scheduled' | 'Completed' | 'Disputed';
  inspectionDate: string;
  inspectionTimeSlot?: InspectionTimeSlot | string;
  inspectionContact?: InspectionContactDetails;
  landlordBankUnlocked?: {
    landlordId?: string;
    bankName: string;
    accountName: string;
    accountNumber: string;
    landlordName: string;
    expectedRentKobo: number;
    unlockedAt: string;
  };
  landlordPaymentReport?: LandlordPaymentReport;
  confirmationToken?: string;
  paidAt?: string;
  splitAt?: string;
  confirmedAt?: string;
  autoConfirmed?: boolean;
  settlementAuthorizationCode?: string;
  paystackReference?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BeneficiaryAccount {
  id: string;
  beneficiaryType: 'agent' | 'sug' | 'tech_team' | 'infrastructure';
  accountLabel: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  paystackRecipientCode?: string;
  active: boolean;
  updatedAt: string;
}

export interface CommissionAllocation {
  allocationId: string;
  bookingReference: string;
  beneficiaryType: 'agent' | 'sug' | 'tech_team' | 'infrastructure';
  beneficiaryName: string;
  percentageApplied: number;
  amountKobo: number;
  payoutStatus: 'allocated' | 'processing' | 'paid' | 'failed' | 'reversed';
  createdAt: string;
}

export interface SettlementTransferRecord {
  settlementId: string;
  bookingId: string;
  bookingReference: string;
  recipientType: 'agent' | 'sug' | 'platform' | 'infrastructure';
  recipientName: string;
  amountKobo: number;
  transferCode?: string;
  status: TransferStatus;
  retryCount: number;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RefundRecord {
  refundId: string;
  bookingId: string;
  bookingReference: string;
  studentUid: string;
  amountKobo: number;
  reason: DisputeReason;
  paystackRefundRef?: string;
  status: 'pending' | 'processing' | 'processed' | 'failed';
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionRecord {
  transactionId: string;
  bookingId: string;
  bookingReference: string;
  studentUid: string;
  propertyId: string;
  paystackReference: string;
  paymentChannel: 'paystack' | 'paystack_test';
  amountKobo: number;
  currency: 'NGN';
  status: 'pending' | 'verified' | 'held' | 'settled' | 'refund_pending' | 'refunded' | 'failed';
  verifiedByServer: boolean;
  paystackVerifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentEventLog {
  eventId: string;
  webhookId: string;
  bookingReference: string;
  eventType:
    | 'charge.success'
    | 'charge.failed'
    | 'refund.processed'
    | 'refund.pending'
    | 'refund.failed'
    | 'transfer.success'
    | 'transfer.failed'
    | 'transfer.reversed'
    | 'transfer.settled';
  amountKobo: number;
  signatureValid: boolean;
  duplicateIgnored: boolean;
  status: 'processed' | 'ignored_duplicate' | 'rejected_signature' | 'failed';
  createdAt: string;
}

export interface DisputeCase {
  disputeId: string;
  bookingId: string;
  bookingReference: string;
  propertyTitle: string;
  studentUid: string;
  studentName: string;
  agentUid: string;
  agentName: string;
  amountPaidKobo: number;
  reason: DisputeReason;
  description: string;
  evidenceFileName?: string;
  inspectionDate: string;
  status: DisputeStatus;
  resolutionNote?: string;
  decidedBy?: string;
  history: { timestamp: string; actor: string; note: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface NotificationItem {
  notificationId: string;
  recipientUid: string;
  recipientRole: UserRole;
  title: string;
  message: string;
  channel: 'in_app' | 'email' | 'whatsapp' | 'sms';
  read: boolean;
  createdAt: string;
  relatedBookingRef?: string;
  relatedPropertyId?: string;
  relatedDisputeId?: string;
  category?: 'booking' | 'inspection' | 'dispute' | 'verification' | 'payment' | 'support' | 'system';
}

export interface NotificationDeliveryLog {
  logId: string;
  recipientPhone: string;
  recipientName: string;
  channel: 'whatsapp' | 'sms' | 'in_app' | 'email';
  templateName: string;
  relatedBookingRef?: string;
  status: 'queued' | 'sent' | 'failed' | 'unconfigured';
  retryCount: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  logId: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetType:
    | 'property'
    | 'room'
    | 'landlord'
    | 'agent'
    | 'booking'
    | 'dispute'
    | 'settings'
    | 'system'
    | 'payment'
    | 'user'
    | 'settlement'
    | 'refund'
    | 'support_ticket'
    | 'policy';
  targetId: string;
  summary: string;
  createdAt: string;
}

export interface BackupSnapshot {
  backupId: string;
  label: string;
  tablesCount: number;
  recordsCount: number;
  sizeKb: number;
  status: 'Verified' | 'Completed';
  createdAt: string;
}

export interface SugAnnouncement {
  announcementId: string;
  title: string;
  body: string;
  publishedBy: string;
  createdAt: string;
}

export type SupportCategory =
  | 'Booking & Reservations'
  | 'Payments & Verification'
  | 'Refunds & Disputes'
  | 'Lodge Listings & Rooms'
  | 'Agent Onboarding & KYC'
  | 'SUG Governance & Approvals'
  | 'Account & Login Access'
  | 'Landlord Bank & Rent Transfer'
  | 'Media & Storage Uploads'
  | 'Technical Bug / Error'
  | 'General Inquiry';

export type SupportPriority = 'Critical' | 'High' | 'Normal' | 'Low';

export type SupportStatus = 'New' | 'In Progress' | 'Awaiting User' | 'Resolved' | 'Closed';

export type SupportQueue = 'tech_support' | 'sug_support' | 'agent_operations';

export type SupportMessageSenderType = 'user' | 'ai' | 'tech_admin' | 'sug_admin' | 'system';

export interface SupportTicket {
  ticketId: string;
  ticketNumber: string;
  userId?: string | null;
  userName: string;
  userEmail: string;
  userRole: UserRole | 'guest';
  subject: string;
  originalQuestion: string;
  aiConversationSummary: string;
  category: SupportCategory;
  priority: SupportPriority;
  status: SupportStatus;
  assignedQueue: SupportQueue;
  assignedAdminId?: string | null;
  assignedAdminName?: string | null;
  unreadByUser: boolean;
  unreadByStaff: boolean;
  relatedBookingRef?: string;
  relatedPropertyId?: string;
  escalationReason?: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
}

export interface SupportMessage {
  messageId: string;
  ticketId: string;
  senderId?: string | null;
  senderName: string;
  senderRole: UserRole | 'guest' | 'ai' | 'system';
  senderType: SupportMessageSenderType;
  body: string;
  isInternal: boolean;
  createdAt: string;
}

export interface SupportChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  escalated?: boolean;
  ticketNumber?: string;
  ticketId?: string;
  createdAt: string;
  quickPrompts?: string[];
}

export type DeletableAccountRole = 'student' | 'agent' | 'sug_admin' | 'sug_president';

export type ManagedAccountCategory =
  | 'student'
  | 'agent'
  | 'sug_admin'
  | 'sug_president'
  | 'tech_protected';

export interface ManagedAccountSummary {
  userId: string;
  fullName: string;
  email: string;
  whatsappNumber?: string;
  officeTitle?: string;
  primaryRole: UserRole;
  allRoles: UserRole[];
  category: ManagedAccountCategory;
  accountStatus: 'active' | 'pending_invite' | 'disabled' | 'suspended' | 'banned';
  isActive: boolean;
  isSelf: boolean;
  hasProtectedTechRole: boolean;
  deletable: boolean;
  protectionReason?: string;
  registeredAt: string;
  lastSignInAt?: string;
}

export type AccountDeletionOutcome = 'succeeded' | 'failed' | 'rejected';

export interface AccountDeletionAuditRecord {
  auditId: string;
  targetUserId: string;
  targetRole: string;
  targetRolesSnapshot: string[];
  targetNameSnapshot: string;
  targetEmailSnapshot: string;
  targetEmailMasked: string;
  registeredAtSnapshot?: string;
  deletedByUserId?: string;
  deletedByName: string;
  deletedByEmail?: string;
  deletedByRole: string;
  reason: string;
  outcome: AccountDeletionOutcome;
  errorMessage?: string;
  storageObjectsPreserved: number;
  recordsPreservedSummary: Record<string, number>;
  createdAt: string;
}

