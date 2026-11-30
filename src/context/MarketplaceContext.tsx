import React, { createContext, useContext, useEffect, useState } from 'react';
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
  detectSuspiciousListingDescription,
  generateBookingReference,
  isInspectionConfirmationEligible,
  processIdempotentWebhook,
  validateInspectionContact,
  validateLodgeMediaRequirements,
  validateNubanAccountNumber,
  validateSingleUseLandlordToken,
} from '../domain/validation';
import {
  AgentProfile,
  AgentStatus,
  AuditLogEntry,
  BackupSnapshot,
  BeneficiaryAccount,
  BookingRecord,
  CommissionAllocation,
  DisputeCase,
  DisputeReason,
  DisputeStatus,
  InspectionContactDetails,
  isSugAdminRole,
  isSuperAdminRole,
  LandlordBankChangeRequest,
  LandlordConfirmationTokenRecord,
  LandlordRecord,
  LocationArea,
  LodgeStatus,
  MediaCategory,
  NotificationDeliveryLog,
  NotificationItem,
  PaymentEventLog,
  PlatformSettings,
  PropertyCategory,
  PropertyListing,
  PropertyReview,
  RefundRecord,
  RoomReservation,
  RoomStatus,
  RoomUnit,
  SettlementTransferRecord,
  SugAnnouncement,
  UserProfile,
  UserRole,
} from '../domain/types';
import {
  DEMO_USERS,
  IMAGES,
  SEED_AGENTS,
  SEED_ANNOUNCEMENTS,
  SEED_AUDIT_LOGS,
  SEED_BACKUPS,
  SEED_BANK_CHANGE_REQUESTS,
  SEED_BENEFICIARY_ACCOUNTS,
  SEED_BOOKINGS,
  SEED_COMMISSION_ALLOCATIONS,
  SEED_CONFIRMATION_TOKENS,
  SEED_DISPUTES,
  SEED_LANDLORDS,
  SEED_NOTIFICATION_LOGS,
  SEED_NOTIFICATIONS,
  SEED_PAYMENT_EVENTS,
  SEED_PROPERTIES,
  SEED_REFUNDS,
  SEED_RESERVATIONS,
  SEED_REVIEWS,
  SEED_SETTLEMENTS,
  SEED_SUG_ADMINS,
  SugAdminAccount,
} from '../data/seedData';
import {
  fetchServerControlledUserRole,
  getSupabaseClient,
  isSupabaseConfigured,
  subscribeMarketplaceRealtime,
  testSupabaseConnection,
} from '../lib/supabase';
import { UnconfiguredSmsProvider } from '../lib/sms';

export type ActivePage =
  | 'home'
  | 'lodge-details'
  | 'student-dashboard'
  | 'agent-dashboard'
  | 'sug-dashboard'
  | 'tech-dashboard'
  | 'policies';

interface ToastMessage {
  id: string;
  tone: 'success' | 'error' | 'info';
  text: string;
}

interface MarketplaceContextValue {
  activePage: ActivePage;
  setActivePage: (page: ActivePage) => void;
  selectedPropertyId: string | null;
  openPropertyDetails: (propertyId: string) => void;
  currentUser: UserProfile | null;
  authReady: boolean;
  isLoadingData: boolean;
  dataError: string | null;
  retryDataSync: () => Promise<void>;
  firebaseConnected: boolean;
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
  signInWithGoogle: () => Promise<void>;
  signInWithSupabaseEmail: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signInStudentWithPhonePassword: (phone: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  switchDemoRole: (
    role: 'student' | 'agent' | 'sug_admin' | 'super_admin' | 'sug_president' | 'tech_manager'
  ) => void;
  registerStudentAccount: (input: {
    fullName: string;
    email?: string;
    phone: string;
    whatsappNumber: string;
    matricNumber?: string;
    department?: string;
    faculty?: string;
  }) => void;
  registerAgentAccount: (input: {
    fullName: string;
    phone: string;
    whatsappNumber: string;
    email: string;
    absuId?: string;
    ninNumber: string;
    operatingArea: LocationArea;
    idDocumentName: string;
    idDocumentUrl?: string;
    profilePhotoUrl?: string;
    bankName: string;
    accountNumber: string;
    accountName: string;
    emergencyContact: string;
    experienceYears: number;
  }) => void;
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
  submitNewLodge: (input: {
    title: string;
    category: PropertyListing['category'];
    locationArea: PropertyListing['locationArea'];
    preciseAddress: string;
    coordinates?: { lat: number; lng: number };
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
    landlordAuthorizationDoc: string;
    saveAsDraft?: boolean;
    mediaNames: {
      type: 'image' | 'video';
      category?: MediaCategory;
      name: string;
      previewUrl?: string;
      cloudinaryPublicId?: string;
      sizeBytes: number;
    }[];
  }) => { ok: boolean; error?: string };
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
  reviewAgentAsSuperAdmin: (agentId: string, status: AgentStatus) => { ok: boolean; error?: string };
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

export function MarketplaceProvider({ children }: { children: React.ReactNode }) {
  const [activePage, setActivePage] = useState<ActivePage>('home');
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(
    SEED_PROPERTIES[0].propertyId
  );
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [supabaseConfigured] = useState(() => isSupabaseConfigured());
  const [supabaseConnected, setSupabaseConnected] = useState(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [checkoutProperty, setCheckoutProperty] = useState<PropertyListing | null>(null);
  const [checkoutRoom, setCheckoutRoom] = useState<RoomUnit | null>(null);
  const [activeReservation, setActiveReservation] = useState<RoomReservation | null>(null);

  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [agents, setAgents] = useState<AgentProfile[]>(SEED_AGENTS);
  const [sugAdmins, setSugAdmins] = useState<SugAdminAccount[]>(SEED_SUG_ADMINS);
  const [landlords, setLandlords] = useState<LandlordRecord[]>(SEED_LANDLORDS);
  const [bankChangeRequests, setBankChangeRequests] = useState<LandlordBankChangeRequest[]>(
    SEED_BANK_CHANGE_REQUESTS
  );
  const [beneficiaryAccounts] = useState<BeneficiaryAccount[]>(SEED_BENEFICIARY_ACCOUNTS);
  const [commissionAllocations, setCommissionAllocations] = useState<CommissionAllocation[]>(
    SEED_COMMISSION_ALLOCATIONS
  );
  const [confirmationTokens, setConfirmationTokens] = useState<LandlordConfirmationTokenRecord[]>(
    SEED_CONFIRMATION_TOKENS
  );
  const [reservations, setReservations] = useState<RoomReservation[]>(SEED_RESERVATIONS);
  const [properties, setProperties] = useState<PropertyListing[]>(SEED_PROPERTIES);
  const [bookings, setBookings] = useState<BookingRecord[]>(SEED_BOOKINGS);
  const [disputes, setDisputes] = useState<DisputeCase[]>(SEED_DISPUTES);
  const [settlements, setSettlements] = useState<SettlementTransferRecord[]>(SEED_SETTLEMENTS);
  const [refunds, setRefunds] = useState<RefundRecord[]>(SEED_REFUNDS);
  const [paymentEvents, setPaymentEvents] = useState<PaymentEventLog[]>(SEED_PAYMENT_EVENTS);
  const [notifications, setNotifications] = useState<NotificationItem[]>(SEED_NOTIFICATIONS);
  const [notificationLogs, setNotificationLogs] =
    useState<NotificationDeliveryLog[]>(SEED_NOTIFICATION_LOGS);
  const [reviews, setReviews] = useState<PropertyReview[]>(SEED_REVIEWS);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(SEED_AUDIT_LOGS);
  const [backups, setBackups] = useState<BackupSnapshot[]>(SEED_BACKUPS);
  const [announcements, setAnnouncements] = useState<SugAnnouncement[]>(SEED_ANNOUNCEMENTS);
  const [appErrorLogs] = useState([
    {
      id: 'err_01',
      level: 'INFO',
      message:
        'Direct Booking engine active on Supabase project jjidjcnyknoavmefrrpi (10% Commission 40/35/25 + ₦3,000 Platform Infrastructure Fee).',
      timestamp: '2026-11-30T04:10:00.000Z',
    },
  ]);

  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = (tone: ToastMessage['tone'], text: string) => {
    const id = `toast_${Date.now()}`;
    setToast({ id, tone, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4500);
  };

  const retryDataSync = async () => {
    setIsLoadingData(true);
    setDataError(null);
    const res = await testSupabaseConnection();
    setSupabaseConnected(res.connected);
    if (!res.connected && supabaseConfigured) {
      setDataError(res.error || 'Unable to reach Supabase backend.');
    }
    setIsLoadingData(false);
  };

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setAuthReady(true);
      return;
    }

    retryDataSync();
    const unsubRealtime = subscribeMarketplaceRealtime((table) => {
      setRealtimeConnected(true);
      if (table === 'bookings' || table === 'properties') {
        testSupabaseConnection().then((r) => setSupabaseConnected(r.connected));
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      const sbUser = session?.user;
      if (sbUser) {
        const authoritativeRole = await fetchServerControlledUserRole(sbUser.id);
        setCurrentUser((prev) => {
          if (prev && !prev.isDemo && prev.uid === sbUser.id) return prev;
          return {
            uid: sbUser.id,
            fullName:
              (sbUser.user_metadata?.full_name as string) ||
              sbUser.email?.split('@')[0] ||
              'ABSU Member',
            email: sbUser.email || '',
            phone: (sbUser.user_metadata?.phone as string) || '+2348000000000',
            whatsappNumber:
              (sbUser.user_metadata?.whatsapp_number as string) ||
              (sbUser.user_metadata?.phone as string) ||
              '',
            role: authoritativeRole,
            matricNumber: (sbUser.user_metadata?.matric_number as string) || undefined,
            department: (sbUser.user_metadata?.department as string) || undefined,
            faculty: (sbUser.user_metadata?.faculty as string) || 'ABSU Uturu',
            isDemo: false,
            createdAt: sbUser.created_at || new Date().toISOString(),
          };
        });
      }
      setAuthReady(true);
    });

    return () => {
      subscription.unsubscribe();
      unsubRealtime();
    };
  }, []);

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
        'info',
        'Configure VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY for Google OAuth, or use the Sandbox Role Switcher below.'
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

  const signInWithSupabaseEmail = async (
    email: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return {
        ok: false,
        error:
          'Supabase environment variables (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) are not configured yet. Use Demo Roles below for sandbox preview.',
      };
    }
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      return { ok: false, error: error.message };
    }
    setAuthModalOpen(false);
    showToast('success', 'Signed in via Supabase Authentication.');
    return { ok: true };
  };

  const signInStudentWithPhonePassword = async (
    phone: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const cleaned = phone.trim();
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length < 7 || password.length < 6) {
      return { ok: false, error: 'Enter a valid phone number and password (min 6 characters).' };
    }
    const supabase = getSupabaseClient();
    if (supabase) {
      const normalizedPhone = cleaned.startsWith('+')
        ? cleaned
        : digits.startsWith('0')
        ? `+234${digits.slice(1)}`
        : `+${digits}`;
      const { error } = await supabase.auth.signInWithPassword({
        phone: normalizedPhone,
        password,
      });
      if (error) return { ok: false, error: error.message };
      setAuthModalOpen(false);
      showToast('success', 'Signed in with phone and password.');
      return { ok: true };
    }
    const demoStudent = DEMO_USERS.student;
    setCurrentUser({
      ...demoStudent,
      phone: cleaned,
      whatsappNumber: cleaned,
    });
    setAuthModalOpen(false);
    setActivePage('student-dashboard');
    showToast('success', 'Signed in to Student Account.');
    return { ok: true };
  };

  const switchDemoRole = (
    role: 'student' | 'agent' | 'sug_admin' | 'super_admin' | 'sug_president' | 'tech_manager'
  ) => {
    const user = DEMO_USERS[role] || DEMO_USERS.student;
    setCurrentUser(user);
    setAuthModalOpen(false);
    if (user.role === 'student') setActivePage('student-dashboard');
    else if (user.role === 'agent') setActivePage('agent-dashboard');
    else if (isSuperAdminRole(user.role)) setActivePage('tech-dashboard');
    else setActivePage('sug-dashboard');
    window.scrollTo(0, 0);
    showToast('info', `Signed in as: ${user.fullName}`);
  };

  const registerStudentAccount = (input: {
    fullName: string;
    email?: string;
    phone: string;
    whatsappNumber: string;
    matricNumber?: string;
    department?: string;
    faculty?: string;
  }) => {
    const newStudent: UserProfile = {
      uid: `stu_${Date.now()}`,
      fullName: input.fullName.trim(),
      email: input.email?.trim() || `${input.phone.replace(/\D/g, '')}@student.absulodgesafe.ng`,
      phone: input.phone.trim(),
      whatsappNumber: input.whatsappNumber.trim() || input.phone.trim(),
      role: 'student',
      matricNumber: input.matricNumber?.trim() || 'ABSU-2026',
      department: input.department?.trim() || 'General Studies',
      faculty: input.faculty?.trim() || 'ABSU Uturu',
      isDemo: true,
      createdAt: new Date().toISOString(),
    };
    setCurrentUser(newStudent);
    setAuthModalOpen(false);
    setActivePage('student-dashboard');
    pushNotification(
      newStudent.uid,
      'student',
      'Welcome to ABSU LodgeSafe',
      `Your student account is active. Select any room, pay Platform Charges online, and transfer Annual Rent directly to the unlocked Verified Landlord Bank Account.`
    );
    showToast('success', 'Student account created and signed in.');
  };

  const registerAgentAccount = (input: {
    fullName: string;
    phone: string;
    whatsappNumber: string;
    email: string;
    absuId?: string;
    ninNumber: string;
    operatingArea: LocationArea;
    idDocumentName: string;
    idDocumentUrl?: string;
    profilePhotoUrl?: string;
    bankName: string;
    accountNumber: string;
    accountName: string;
    emergencyContact: string;
    experienceYears: number;
  }) => {
    const uid = `agt_usr_${Date.now()}`;
    const ninClean = input.ninNumber.replace(/\D/g, '');
    const newAgent: AgentProfile = {
      agentId: `agt_${Date.now().toString().slice(-5)}`,
      ownerUid: uid,
      fullName: input.fullName.trim(),
      phone: input.phone.trim(),
      whatsappNumber: input.whatsappNumber.trim() || input.phone.trim(),
      email: input.email.trim(),
      absuId: input.absuId?.trim() || `ABSU-AGT-${Date.now().toString().slice(-4)}`,
      ninLast4: ninClean.slice(-4) || '0000',
      ninProtectedRef: `NIN_ENC_${Date.now().toString().slice(-6)}`,
      operatingArea: input.operatingArea,
      idDocumentName: input.idDocumentName || 'NIN_Slip_Upload.pdf',
      idDocumentUrl: input.idDocumentUrl,
      profilePhotoUrl: input.profilePhotoUrl || IMAGES.courtyard,
      bankName: input.bankName.trim(),
      accountNumber: input.accountNumber.trim(),
      accountName: input.accountName.trim(),
      emergencyContact: input.emergencyContact.trim(),
      experienceYears: input.experienceYears,
      status: 'Pending Approval',
      rating: 0,
      completedInspections: 0,
      complaintsCount: 0,
      createdAt: new Date().toISOString(),
    };

    const user: UserProfile = {
      uid,
      fullName: newAgent.fullName,
      email: newAgent.email,
      phone: newAgent.phone,
      whatsappNumber: newAgent.whatsappNumber,
      role: 'agent',
      isDemo: true,
      createdAt: newAgent.createdAt,
    };

    setAgents((prev) => [newAgent, ...prev]);
    setCurrentUser(user);
    setAuthModalOpen(false);
    setActivePage('agent-dashboard');

    pushNotification(
      'demo_tech_manager',
      'super_admin',
      'New Agent Registration Pending Super Admin Approval',
      `${newAgent.fullName} (${newAgent.operatingArea}) submitted NIN & verification docs for Super Admin review.`
    );
    appendAudit(
      'AGENT_REGISTERED',
      'agent',
      newAgent.agentId,
      `New agent ${newAgent.fullName} entered Pending Approval (operating area: ${newAgent.operatingArea}).`,
      user
    );
    showToast('info', 'Agent application submitted! Status: Pending Approval by Super Admin.');
  };

  const logoutUser = async () => {
    try {
      const supabase = getSupabaseClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
    } catch {
      // Ignore signout error in sandbox mode
    }
    setCurrentUser(null);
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
      return { ok: false, error: 'Only Super Admin can update gateway or platform settings.' };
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
      return { ok: false, error: 'Agent Commission percentage must be between 0% and 25%.' };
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
      `Updated Commission: ${merged.agentCommissionPct}% (${merged.agentSharePct}/${merged.sugSharePct}/${merged.platformSharePct}), Infra Fee: ₦${(merged.infrastructureFeeKobo / 100).toLocaleString()}, Inspection Fee: ₦${(merged.inspectionFeeKobo / 100).toLocaleString()}.`
    );
    showToast('success', 'Platform pricing & settings updated.');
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

  const initializeAndVerifyBooking = async (input: {
    property: PropertyListing;
    room?: RoomUnit;
    reservationId?: string;
    inspectionRequested?: boolean;
    inspectionDate: string;
    agreedPolicy: boolean;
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
          beneficiaryName: 'Platform Infrastructure Fee Account',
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
          agentPhone: agentObj?.phone || '+2348067743102',
          yearlyRentKobo: effectiveRentKobo,
          inspectionDate: input.inspectionDate,
          inspectionRequested: Boolean(input.inspectionRequested),
          agreedPolicy: input.agreedPolicy,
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
      const verifiedBooking: BookingRecord = {
        ...verifyData.booking,
        agentPhone: agentObj?.phone || '+2348067743102',
        agentPhotoUrl: agentObj?.profilePhotoUrl || IMAGES.courtyard,
        propertyRoomType: selectedRoom?.roomType || input.property.category,
        landlordBankUnlocked: verifyData.booking?.landlordBankUnlocked || {
          landlordId: landlordObj?.landlordId,
          bankName: landlordObj?.bankName || 'First Bank of Nigeria',
          accountName: landlordObj?.accountName || input.property.landlordName,
          accountNumber: landlordObj?.accountNumber || '3048192044',
          landlordName: landlordObj?.fullName || input.property.landlordName,
          expectedRentKobo: effectiveRentKobo,
          unlockedAt: new Date().toISOString(),
        },
      };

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
          `Platform charge payment declined for ${verifiedBooking.propertyTitle}.`
        );
        return {
          ok: false,
          error: 'Payment declined. Failed payments do not unlock landlord bank details.',
        };
      }

      setBookings((prev) => [verifiedBooking, ...prev]);
      recordAllocations(verifiedBooking, verifiedBooking.paidAt || new Date().toISOString());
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
        `Platform Charges Paid · Landlord Bank Unlocked (${verifiedBooking.bookingReference})`,
        `Paid ₦${(verifiedBooking.breakdown.totalPayableKobo / 100).toLocaleString()} online. Transfer ${verifiedBooking.breakdown.yearlyRentKobo / 100} NGN annual rent directly to ${verifiedBooking.landlordBankUnlocked?.accountName} (${verifiedBooking.landlordBankUnlocked?.bankName}) and submit your reference.`,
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
        `${currentUser.fullName} reserved ${verifiedBooking.roomNumber || 'Room'} at ${verifiedBooking.propertyTitle} and paid Platform Charges (40% share: ₦${(verifiedBooking.breakdown.agentEarningsKobo / 100).toLocaleString()}).`,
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
        `Verified 10% Commission + Infra Fee (${verifiedBooking.bookingReference}); unlocked landlord bank account.`
      );
      return { ok: true, booking: verifiedBooking };
    } catch {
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
        agentPhone: agentObj?.phone || '+2348067743102',
        agentPhotoUrl: agentObj?.profilePhotoUrl || IMAGES.courtyard,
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
        landlordBankUnlocked: {
          landlordId: landlordObj?.landlordId,
          bankName: landlordObj?.bankName || 'First Bank of Nigeria',
          accountName: landlordObj?.accountName || input.property.landlordName,
          accountNumber: landlordObj?.accountNumber || '3048192044',
          landlordName: landlordObj?.fullName || input.property.landlordName,
          expectedRentKobo: effectiveRentKobo,
          unlockedAt: now,
        },
        paidAt: now,
        splitAt,
        paystackReference: input.paystackReference || ref,
        createdAt: now,
        updatedAt: now,
      };
      setBookings((prev) => [bk, ...prev]);
      recordAllocations(bk, now);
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
        `Platform Charges Paid · Landlord Bank Unlocked (${bk.bookingReference})`,
        `Paid ₦${(bk.breakdown.totalPayableKobo / 100).toLocaleString()} online. Transfer Annual Rent directly to ${bk.landlordBankUnlocked?.accountName}.`,
        { relatedBookingRef: bk.bookingReference, relatedPropertyId: bk.propertyId, category: 'booking' }
      );
      appendAudit('PLATFORM_CHARGES_VERIFIED', 'booking', bk.bookingReference, `Verified ${bk.bookingReference}.`);
      return { ok: true, booking: bk };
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
        landlordPhone: landlordObj?.phone || '+2348039001122',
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

    await smsProvider.sendSms({
      toPhone: target.agentPhone || '+2348067743102',
      message: `ABSU Lodge Alert: ${contactPayload.fullName} (${contactPayload.phoneNumber}) requested optional inspection for ${target.propertyTitle} on ${input.preferredDate} (${contactPayload.preferredTimeSlot}).`,
      reference: target.bookingReference,
    });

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
        recipientName: 'Technical Team (25% Commission Share)',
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
        recipientName: 'Platform Infrastructure Fee (100%)',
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
      `Finalized booking (${authCode}); 40/35/25 Commission + 100% Infra Fee settled.`
    );
    showToast('success', 'Booking finalized and 40/35/25 + Infra splits settled.');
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
          recipientName: 'Technical Team (25% Commission Share)',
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
          recipientName: 'Platform Infrastructure Fee (100%)',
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

  const submitNewLodge = (input: {
    title: string;
    category: PropertyListing['category'];
    locationArea: PropertyListing['locationArea'];
    preciseAddress: string;
    coordinates?: { lat: number; lng: number };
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
    landlordAuthorizationDoc: string;
    saveAsDraft?: boolean;
    mediaNames: {
      type: 'image' | 'video';
      category?: MediaCategory;
      name: string;
      previewUrl?: string;
      cloudinaryPublicId?: string;
      sizeBytes: number;
    }[];
  }): { ok: boolean; error?: string } => {
    if (!currentUser || currentUser.role !== 'agent') {
      return { ok: false, error: 'Only registered agents can submit lodges.' };
    }
    const agentProfile = agents.find((a) => a.ownerUid === currentUser.uid);
    if (!agentProfile || agentProfile.status !== 'Approved') {
      return { ok: false, error: 'Unapproved or suspended agents cannot publish listings.' };
    }
    const safetyCheck = detectSuspiciousListingDescription(input.description);
    if (safetyCheck.flagged && !input.saveAsDraft) {
      return {
        ok: false,
        error: `Blocked by Student Rent Protection: ${safetyCheck.reason}. Do not include payment links or bank account numbers.`,
      };
    }
    const mediaCheck = validateLodgeMediaRequirements(input.mediaNames);
    if (!input.saveAsDraft && !mediaCheck.valid) {
      return { ok: false, error: mediaCheck.error };
    }
    if (!input.landlordName.trim() || !input.landlordPhone.trim() || !input.caretakerName.trim() || !input.caretakerPhone.trim()) {
      return { ok: false, error: 'Landlord & Caretaker contact details are mandatory.' };
    }

    const yearlyRentKobo = nairaToKobo(input.yearlyRentNaira);
    const breakdown = calculateDirectBookingBreakdown(yearlyRentKobo, settings);
    const now = new Date().toISOString();
    const propertyId = `prop_${Date.now().toString().slice(-6)}`;
    const imageItems = input.mediaNames.filter((m) => m.type === 'image');
    const videoItem = input.mediaNames.find((m) => m.type === 'video');
    const coords = input.coordinates || { lat: 5.8266, lng: 7.3958 };

    const countRooms = Math.max(1, Math.min(20, input.availableRooms || 1));
    const generatedRooms: RoomUnit[] = Array.from({ length: countRooms }).map((_, idx) => ({
      roomId: `${propertyId}_r${idx + 1}`,
      propertyId,
      roomNumber: `Room ${101 + idx}`,
      roomType: input.category,
      floorLabel: idx < 2 ? 'Ground Floor' : 'First Floor',
      yearlyRentKobo,
      status: 'Available',
      media: [],
      amenities: input.amenities.slice(0, 4),
      updatedAt: now,
    }));

    const mediaMapped = input.mediaNames.map((m, idx) => ({
      id: `med_${Date.now()}_${idx}`,
      type: m.type,
      category: m.category || 'room',
      url: m.previewUrl || IMAGES.selfContain,
      cloudinaryPublicId: m.cloudinaryPublicId,
      caption: m.name,
      fileName: m.name,
      sizeBytes: m.sizeBytes,
    }));

    const newLodge: PropertyListing = {
      propertyId,
      landlordId: input.landlordId,
      agentUid: currentUser.uid,
      agentId: agentProfile.agentId,
      agentName: agentProfile.fullName,
      title: input.title.trim(),
      category: input.category,
      locationArea: input.locationArea,
      preciseAddress: input.preciseAddress.trim(),
      coordinates: coords,
      entranceVerified: Boolean(input.coordinates),
      startingLandmark: settings.absuMainGateLabel,
      mapsVerificationStatus: input.coordinates ? 'Verified Pin' : 'Pending Pin Audit',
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
      coverImageUrl: imageItems[0]?.previewUrl || IMAGES.selfContain,
      media: mediaMapped,
      roadMedia: mediaMapped.filter((m) => m.category === 'road'),
      videoTourUrl: videoItem?.previewUrl,
      description: input.description.trim(),
      amenities: input.amenities,
      electricityInfo: input.electricityInfo?.trim() || 'Prepaid meter installed.',
      waterInfo: input.waterInfo?.trim() || 'Borehole water supply.',
      securityInfo: input.securityInfo?.trim() || 'Gated compound.',
      landlordName: input.landlordName.trim(),
      landlordPhone: input.landlordPhone.trim(),
      caretakerName: input.caretakerName.trim(),
      caretakerPhone: input.caretakerPhone.trim(),
      landlordAuthorizationDoc: input.landlordAuthorizationDoc.trim() || 'Signed_Authorization.pdf',
      lastConfirmedAt: now,
      createdAt: now,
    };

    setProperties((prev) => [newLodge, ...prev]);

    if (!input.saveAsDraft) {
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
    setProperties((prev) =>
      prev.map((p) => {
        if (p.propertyId !== propertyId) return p;
        const nextAvail = p.availabilityStatus === 'Available' ? 'Unavailable' : 'Available';
        return {
          ...p,
          availabilityStatus: nextStatus
            ? nextStatus === 'Taken' || nextStatus === 'Booked'
              ? 'Unavailable'
              : 'Available'
            : nextAvail,
          lodgeStatus: nextStatus || (nextAvail === 'Available' ? 'Approved' : 'Taken'),
          lastConfirmedAt: new Date().toISOString(),
        };
      })
    );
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

  const reviewAgentAsSuperAdmin = (agentId: string, status: AgentStatus): { ok: boolean; error?: string } => {
    if (!currentUser || !isSuperAdminRole(currentUser.role)) {
      return { ok: false, error: 'Only Super Admin can approve, suspend, or ban agents.' };
    }
    setAgents((prev) => prev.map((a) => (a.agentId === agentId ? { ...a, status } : a)));
    appendAudit('AGENT_STATUS_UPDATED', 'agent', agentId, `Super Admin changed agent ${agentId} to ${status}.`);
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

  return (
    <MarketplaceContext.Provider
      value={{
        activePage,
        setActivePage,
        selectedPropertyId,
        openPropertyDetails,
        currentUser,
        authReady,
        isLoadingData,
        dataError,
        retryDataSync,
        firebaseConnected: false,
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
        signInWithGoogle,
        signInWithSupabaseEmail,
        signInStudentWithPhonePassword,
        switchDemoRole,
        registerStudentAccount,
        registerAgentAccount,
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
        submitNewLodge,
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
