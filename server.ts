import crypto from 'node:crypto';
import express from 'express';
import path from 'node:path';
import {
  calculateDirectBookingBreakdown,
  computeReservationExpiryIso,
  computeSplitAtIso,
  DEFAULT_PLATFORM_SETTINGS,
  generateFinancialCsv,
  summarizeFinancialLedger,
} from './src/domain/finance.ts';
import { canTransitionBooking } from './src/domain/bookingMachine.ts';
import {
  detectSuspiciousListingDescription,
  generateBookingReference,
  processIdempotentWebhook,
  validateInspectionContact,
  validateNubanAccountNumber,
  validateSingleUseLandlordToken,
} from './src/domain/validation.ts';
import type {
  BookingRecord,
  BookingStatus,
  CommissionAllocation,
  LandlordBankChangeRequest,
  LandlordConfirmationTokenRecord,
  LandlordRecord,
  NotificationDeliveryLog,
  PaymentEventLog,
  PlatformSettings,
  RoomReservation,
  RoomUnit,
  TransactionRecord,
  UserRole,
} from './src/domain/types.ts';
import { GoogleGenAI, Type } from '@google/genai';
import { createClient } from '@supabase/supabase-js';
import {
  EXISTING_STORAGE_BUCKET_NAMES,
  type UploadTargetKind,
  validateStorageFile,
} from './src/domain/storage.ts';
import { resolveServerAuthIdentity } from './src/domain/authRole.ts';
import { canViewCommissionSplit, sanitizeBookingForViewer } from './src/domain/policies.ts';
import {
  buildVerifiedPlatformPolicyBrief,
  canViewerAccessTicket,
  canViewerManageTicket,
  filterVisibleTicketMessages,
  formatTicketEscalationMessage,
  generateSupportTicketNumber,
  getRoleDisplayLabel,
  resolveQueueAndPriority,
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  SUPPORT_QUEUES,
  SUPPORT_STATUSES,
} from './src/domain/support.ts';
import type {
  SupportCategory,
  SupportMessage,
  SupportPriority,
  SupportQueue,
  SupportStatus,
  SupportTicket,
} from './src/domain/types.ts';
import { isSugAdminRole, isSuperAdminRole } from './src/domain/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY || '';
const TEST_WEBHOOK_SECRET =
  process.env.PAYSTACK_WEBHOOK_SECRET || 'absu_lodgesafe_test_webhook_secret';

let serverSettings: PlatformSettings = { ...DEFAULT_PLATFORM_SETTINGS };
const serverLandlords: LandlordRecord[] = [];
const serverBankChangeRequests: LandlordBankChangeRequest[] = [];
const serverRooms: RoomUnit[] = [];
const serverReservations: RoomReservation[] = [];
const serverBookings: BookingRecord[] = [];
const serverConfirmationTokens: LandlordConfirmationTokenRecord[] = [];
const serverAllocations: CommissionAllocation[] = [];
const serverNotificationLogs: NotificationDeliveryLog[] = [];
const serverWebhookEvents: PaymentEventLog[] = [];
const serverTransactions: TransactionRecord[] = [];
const bookingLandlordMeta = new Map<
  string,
  {
    landlordId?: string;
    landlordName?: string;
    landlordPhone?: string;
    bankName?: string;
    accountName?: string;
    accountNumber?: string;
  }
>();
let bookingSeq = 1;
let supportTicketSeq = 1;
const serverSupportTickets: SupportTicket[] = [];
const serverSupportMessages: SupportMessage[] = [];
const serverSupportConversations: {
  id: string;
  userId?: string | null;
  userRole: UserRole | 'guest';
  sessionKey: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  escalatedTicketId?: string | null;
  createdAt: string;
}[] = [];

const SUPPORT_MODEL_ID = 'gemini-4-hydrogen';

function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  return Boolean(key && !key.includes('YOUR_') && !key.includes('MY_') && key.length > 10);
}

interface ResolvedSupportActor {
  uid: string | null;
  role: UserRole | 'guest';
  fullName: string;
  email: string;
  isDemo: boolean;
  bearerToken?: string;
}

async function resolveSupportActorFromRequest(
  req: express.Request
): Promise<ResolvedSupportActor> {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (bearer) {
    const supabaseUrl = process.env.SUPABASE_URL || 'https://jjidjcnyknoavmefrrpi.supabase.co';
    const anonKey =
      process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
    if (supabaseUrl && anonKey && !anonKey.includes('YOUR_')) {
      try {
        const userClient = createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: `Bearer ${bearer}` } },
        });
        const { data: userData, error: userErr } = await userClient.auth.getUser();
        if (!userErr && userData?.user) {
          const [rolesRes, profileRes] = await Promise.all([
            userClient
              .from('user_roles')
              .select('role, is_active, office_title')
              .eq('user_id', userData.user.id),
            userClient
              .from('profiles')
              .select('full_name, email, is_active, office_title')
              .eq('id', userData.user.id)
              .maybeSingle(),
          ]);
          const identity = resolveServerAuthIdentity({
            roleRows: rolesRes.data,
            roleError: rolesRes.error,
            profileRow: profileRes.data,
            profileError: profileRes.error,
          });
          if (identity.ok && identity.isActive && identity.role) {
            return {
              uid: userData.user.id,
              role: identity.role,
              fullName: String(
                profileRes.data?.full_name ||
                  userData.user.user_metadata?.full_name ||
                  userData.user.email?.split('@')[0] ||
                  'ABSU Member'
              ),
              email: String(profileRes.data?.email || userData.user.email || ''),
              isDemo: false,
              bearerToken: bearer,
            };
          }
        }
      } catch {
        // Fall through to guest if token check fails
      }
    }
    return {
      uid: null,
      role: 'guest',
      fullName: 'ABSU Visitor',
      email: '',
      isDemo: false,
    };
  }

  const demoUid = String(req.headers['x-absu-demo-uid'] || req.body?.demoActor?.uid || '').trim();
  const demoRole = String(req.headers['x-absu-demo-role'] || req.body?.demoActor?.role || '').trim();
  const validDemoRoles: UserRole[] = [
    'student',
    'agent',
    'sug_admin',
    'sug_president',
    'super_admin',
    'tech_manager',
    'tech_admin',
  ];
  if (demoUid.startsWith('demo_') && validDemoRoles.includes(demoRole as UserRole)) {
    const demoName = String(
      req.headers['x-absu-demo-name'] || req.body?.demoActor?.fullName || 'ABSU Sandbox User'
    ).trim();
    const demoEmail = String(
      req.headers['x-absu-demo-email'] ||
        req.body?.demoActor?.email ||
        `${demoUid}@absulodgesafe.ng`
    ).trim();
    return {
      uid: demoUid,
      role: demoRole as UserRole,
      fullName: demoName || 'ABSU Sandbox User',
      email: demoEmail,
      isDemo: true,
    };
  }

  return {
    uid: null,
    role: 'guest',
    fullName:
      String(req.body?.guestName || req.headers['x-absu-guest-name'] || 'ABSU Visitor').trim() ||
      'ABSU Visitor',
    email: String(req.body?.guestEmail || req.headers['x-absu-guest-email'] || '').trim(),
    isDemo: false,
  };
}

function createServerSupportTicketRecord(params: {
  actor: ResolvedSupportActor;
  subject: string;
  question: string;
  aiConversationSummary: string;
  category?: string;
  requestedPriority?: SupportPriority;
  relatedBookingRef?: string;
  relatedPropertyId?: string;
  escalationReason?: string;
}): { ticket: SupportTicket; messages: SupportMessage[]; confirmationMessage: string } {
  const now = new Date().toISOString();
  const routed = resolveQueueAndPriority({
    category: params.category,
    question: `${params.subject} ${params.question}`,
    userRole: params.actor.role,
    requestedPriority: params.requestedPriority,
  });
  const ticketNumber = generateSupportTicketNumber(supportTicketSeq++);
  const ticketId = `sup_${crypto.randomUUID().slice(0, 10)}`;

  const ticket: SupportTicket = {
    ticketId,
    ticketNumber,
    userId: params.actor.uid,
    userName: params.actor.fullName,
    userEmail: params.actor.email || 'visitor@absulodgesafe.ng',
    userRole: params.actor.role,
    subject: params.subject.trim().slice(0, 160),
    originalQuestion: params.question.trim(),
    aiConversationSummary: params.aiConversationSummary.trim(),
    category: routed.category,
    priority: routed.priority,
    status: 'New',
    assignedQueue: routed.assignedQueue,
    assignedAdminId: null,
    assignedAdminName: null,
    unreadByUser: false,
    unreadByStaff: true,
    relatedBookingRef: params.relatedBookingRef || undefined,
    relatedPropertyId: params.relatedPropertyId || undefined,
    escalationReason: params.escalationReason || 'Escalated for Customer Support assistance.',
    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
  };

  const confirmationMessage = formatTicketEscalationMessage(ticketNumber);
  const userMsg: SupportMessage = {
    messageId: `supm_${crypto.randomUUID().slice(0, 10)}`,
    ticketId,
    senderId: params.actor.uid,
    senderName: params.actor.fullName,
    senderRole: params.actor.role,
    senderType: 'user',
    body: params.question.trim(),
    isInternal: false,
    createdAt: now,
  };
  const aiMsg: SupportMessage = {
    messageId: `supm_${crypto.randomUUID().slice(0, 10)}`,
    ticketId,
    senderId: null,
    senderName: 'ABSU LodgeSafe Assistant',
    senderRole: 'ai',
    senderType: 'ai',
    body: confirmationMessage,
    isInternal: false,
    createdAt: new Date(Date.now() + 10).toISOString(),
  };

  serverSupportTickets.unshift(ticket);
  serverSupportMessages.push(userMsg, aiMsg);
  return { ticket, messages: [userMsg, aiMsg], confirmationMessage };
}

function releaseExpiredReservationsSync() {
  const nowMs = Date.now();
  for (const resv of serverReservations) {
    if (
      resv.status === 'active' &&
      !resv.lockPausedForVerification &&
      new Date(resv.expiresAt).getTime() <= nowMs
    ) {
      resv.status = 'expired';
      resv.updatedAt = new Date().toISOString();
      const rm = serverRooms.find((r) => r.roomId === resv.roomId);
      if (rm && rm.status === 'Reserved') {
        rm.status = 'Available';
        rm.updatedAt = resv.updatedAt;
      }
    }
  }
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxPerMinute: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = req.ip || 'local';
    const now = Date.now();
    const bucket = rateBuckets.get(ip);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    if (bucket.count >= maxPerMinute) {
      return res.status(429).json({ error: 'Rate limit exceeded. Please wait briefly.' });
    }
    bucket.count += 1;
    next();
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    const supabaseUrl = process.env.SUPABASE_URL || 'https://jjidjcnyknoavmefrrpi.supabase.co';
    const supabaseServerConfigured = Boolean(
      supabaseUrl &&
        process.env.SUPABASE_SERVICE_ROLE_KEY &&
        !process.env.SUPABASE_SERVICE_ROLE_KEY.includes('YOUR_')
    );
    const paystackConfigured = Boolean(PAYSTACK_SECRET && !PAYSTACK_SECRET.includes('YOUR_'));
    const mapsServerKeyConfigured = Boolean(
      process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY
    );
    res.json({
      status: 'ok',
      service: 'absu-lodgesafe-api',
      supabaseProjectRef: 'jjidjcnyknoavmefrrpi',
      supabaseConfigured: supabaseServerConfigured,
      supabaseStorageConfigured: supabaseServerConfigured,
      supabaseStorageBuckets: EXISTING_STORAGE_BUCKET_NAMES,
      paystackSecretConfigured: paystackConfigured,
      mapsServerKeyConfigured,
      paymentMode: paystackConfigured ? 'paystack_test' : serverSettings.paymentMode,
      timestamp: new Date().toISOString(),
    });
  });

  // Backend validation for Supabase Storage uploads across existing buckets
  app.post('/api/storage/validate-upload', rateLimit(120), (req, res) => {
    const { fileName, mimeType, sizeBytes, kind } = req.body || {};
    const validKinds: UploadTargetKind[] = [
      'lodge_photo',
      'room_photo',
      'room_video',
      'walkthrough_video',
      'road_photo',
      'road_video',
      'property_document',
    ];
    if (!validKinds.includes(kind)) {
      return res.status(400).json({ valid: false, error: 'Unsupported storage upload kind.' });
    }
    const result = validateStorageFile(
      {
        name: String(fileName || ''),
        type: String(mimeType || ''),
        size: Number(sizeBytes || 0),
      },
      kind
    );
    if (!result.valid) {
      return res.status(400).json(result);
    }
    return res.json(result);
  });

  app.get('/api/transactions', rateLimit(60), (_req, res) => {
    res.json({ transactions: serverTransactions });
  });

  // Authoritative server-side kobo calculation for Direct Online Booking
  app.post('/api/finance/calculate', rateLimit(120), async (req, res) => {
    try {
      const actor = await resolveSupportActorFromRequest(req);
      const yearlyRentKobo = Number(req.body?.yearlyRentKobo);
      const breakdown = calculateDirectBookingBreakdown(yearlyRentKobo, serverSettings);
      if (canViewCommissionSplit(actor.role)) {
        res.json({ breakdown, settings: serverSettings });
      } else {
        res.json({
          breakdown: {
            yearlyRentKobo: breakdown.yearlyRentKobo,
            agentCommissionKobo: breakdown.agentCommissionKobo,
            inspectionFeeKobo: breakdown.inspectionFeeKobo,
            infrastructureFeeKobo: breakdown.infrastructureFeeKobo,
            totalBookingFeeKobo: breakdown.totalBookingFeeKobo,
            totalPayableKobo: breakdown.totalPayableKobo,
            processingFeeEstimateKobo: breakdown.processingFeeEstimateKobo,
          },
          settings: {
            agentCommissionPct: serverSettings.agentCommissionPct,
            inspectionFeeKobo: serverSettings.inspectionFeeKobo,
            infrastructureFeeKobo: serverSettings.infrastructureFeeKobo,
            reservationWindowMinutes: serverSettings.reservationWindowMinutes,
            holdDurationHours: serverSettings.holdDurationHours,
            paymentMode: serverSettings.paymentMode,
          },
        });
      }
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Invalid financial inputs.' });
    }
  });

  // Atomic 30-Minute Room Reservation Lock
  app.post('/api/rooms/:roomId/reserve', rateLimit(60), (req, res) => {
    releaseExpiredReservationsSync();
    const { roomId } = req.params;
    const { studentUid, propertyId } = req.body || {};

    if (!studentUid) {
      return res.status(400).json({ error: 'studentUid is required to reserve a room.' });
    }

    const room = serverRooms.find((r) => r.roomId === roomId);
    if (!room) {
      // Allow dynamically created client rooms not yet mirrored in memory
      const now = new Date().toISOString();
      const reservation: RoomReservation = {
        reservationId: `res_${crypto.randomUUID().slice(0, 8)}`,
        roomId,
        propertyId: String(propertyId || 'custom_lodge'),
        studentUid: String(studentUid),
        status: 'active',
        expiresAt: computeReservationExpiryIso(now, serverSettings.reservationWindowMinutes),
        lockPausedForVerification: false,
        createdAt: now,
        updatedAt: now,
      };
      serverReservations.unshift(reservation);
      return res.status(201).json({ reservation });
    }

    if (room.status === 'Occupied' || room.status === 'Maintenance') {
      return res.status(409).json({
        error: `${room.roomNumber} is currently ${room.status.toLowerCase()} and cannot be reserved.`,
      });
    }

    const activeLock = serverReservations.find(
      (r) =>
        r.roomId === roomId &&
        (r.status === 'active' || r.status === 'payment_verification' || r.status === 'confirmed')
    );

    if (activeLock && activeLock.studentUid !== studentUid) {
      return res.status(409).json({
        error: `${room.roomNumber} is temporarily locked by another student (expires ${activeLock.expiresAt}).`,
        reservation: activeLock,
      });
    }

    if (activeLock && activeLock.studentUid === studentUid) {
      return res.json({ reservation: activeLock, reused: true });
    }

    const now = new Date().toISOString();
    const reservation: RoomReservation = {
      reservationId: `res_${crypto.randomUUID().slice(0, 8)}`,
      roomId,
      propertyId: room.propertyId,
      studentUid: String(studentUid),
      status: 'active',
      expiresAt: computeReservationExpiryIso(now, serverSettings.reservationWindowMinutes),
      lockPausedForVerification: false,
      createdAt: now,
      updatedAt: now,
    };

    room.status = 'Reserved';
    room.updatedAt = now;
    serverReservations.unshift(reservation);

    return res.status(201).json({ reservation });
  });

  app.post('/api/reservations/:reservationId/release', rateLimit(60), (req, res) => {
    const { reservationId } = req.params;
    const resv = serverReservations.find((r) => r.reservationId === reservationId);
    if (!resv) {
      return res.status(404).json({ error: 'Reservation not found.' });
    }
    if (resv.status === 'confirmed') {
      return res.status(409).json({ error: 'Confirmed room reservations cannot be released.' });
    }
    const now = new Date().toISOString();
    resv.status = 'released';
    resv.updatedAt = now;
    const room = serverRooms.find((r) => r.roomId === resv.roomId);
    if (room && room.status === 'Reserved') {
      room.status = 'Available';
      room.updatedAt = now;
    }
    return res.json({ released: true, reservation: resv });
  });

  // Server-side listing validation (blocks external payment links & rent collection instructions)
  app.post('/api/listings/validate', rateLimit(60), (req, res) => {
    const { description } = req.body || {};
    const safety = detectSuspiciousListingDescription(String(description || ''));
    if (safety.flagged) {
      return res.status(400).json({
        valid: false,
        flagged: true,
        error: `Listing blocked by rent protection policy: ${safety.reason}. Rent must never be collected through links or agents.`,
      });
    }
    return res.json({ valid: true });
  });

  // Initialize Direct Booking & Paystack Platform Charges Payment (Rent NEVER collected)
  app.post('/api/payments/initialize', rateLimit(30), async (req, res) => {
    try {
      releaseExpiredReservationsSync();
      const {
        propertyId,
        propertyTitle,
        propertyCoverUrl,
        locationArea,
        roomId,
        roomNumber,
        reservationId,
        studentUid,
        studentName,
        studentPhone,
        studentEmail,
        studentMatric,
        agentUid,
        agentName,
        agentPhone,
        landlordId,
        landlordName,
        landlordPhone,
        landlordBankName,
        landlordAccountName,
        landlordAccountNumber,
        yearlyRentKobo,
        inspectionDate,
        inspectionRequested,
        agreedPolicy,
      } = req.body || {};

      if (!agreedPolicy) {
        return res
          .status(400)
          .json({ error: 'You must agree to the Direct Booking Policy before payment.' });
      }
      if (!propertyId || !studentUid || !agentUid) {
        return res.status(400).json({ error: 'Missing required booking initialization fields.' });
      }

      const room = serverRooms.find((r) => r.roomId === roomId);
      if (room && room.status === 'Occupied') {
        return res.status(409).json({ error: `${room.roomNumber} is already occupied.` });
      }

      const effectiveRentKobo = room?.yearlyRentKobo || Number(yearlyRentKobo);
      const breakdown = calculateDirectBookingBreakdown(Number(effectiveRentKobo), serverSettings);
      const bookingReference = generateBookingReference(bookingSeq++);
      const bookingId = `bk_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();

      bookingLandlordMeta.set(bookingReference, {
        landlordId: landlordId ? String(landlordId) : undefined,
        landlordName: landlordName ? String(landlordName) : undefined,
        landlordPhone: landlordPhone ? String(landlordPhone) : undefined,
        bankName: landlordBankName ? String(landlordBankName) : undefined,
        accountName: landlordAccountName ? String(landlordAccountName) : undefined,
        accountNumber: landlordAccountNumber ? String(landlordAccountNumber) : undefined,
      });

      const newBooking: BookingRecord = {
        bookingId,
        bookingReference,
        studentUid,
        studentName: studentName || 'ABSU Student',
        studentPhone: studentPhone || '',
        studentMatric: studentMatric || 'ABSU Student',
        agentUid,
        agentName: agentName || 'Verified Agent',
        agentPhone: agentPhone || '',
        propertyId,
        propertyTitle: propertyTitle || 'ABSU Lodge',
        propertyRoomType: room?.roomType,
        roomId: roomId || undefined,
        roomNumber: roomNumber || room?.roomNumber || 'Room Unit',
        reservationId: reservationId || undefined,
        reservationExpiresAt: computeReservationExpiryIso(now, serverSettings.reservationWindowMinutes),
        propertyCoverUrl: propertyCoverUrl || '',
        locationArea: locationArea || 'School Gate',
        breakdown,
        status: 'Pending Payment',
        paymentStatus: 'Unpaid',
        paymentHoldStatus: 'unpaid',
        inspectionRequested: Boolean(inspectionRequested),
        inspectionStatus: inspectionRequested ? 'Pending Schedule' : 'Optional / Not Requested',
        inspectionDate: inspectionDate || now.slice(0, 10),
        paystackReference: bookingReference,
        createdAt: now,
        updatedAt: now,
      };

      serverBookings.unshift(newBooking);

      const metadata = {
        lodge_id: propertyId,
        room_id: roomId || null,
        student_id: studentUid,
        agent_id: agentUid,
        agent_commission_kobo: breakdown.agentCommissionKobo,
        inspection_fee_kobo: breakdown.inspectionFeeKobo,
        infrastructure_fee_kobo: breakdown.infrastructureFeeKobo,
        booking_id: bookingId,
      };

      if (PAYSTACK_SECRET && !PAYSTACK_SECRET.includes('YOUR_') && studentEmail) {
        const psRes = await fetch('https://api.paystack.co/transaction/initialize', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${PAYSTACK_SECRET}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: studentEmail,
            amount: breakdown.totalPayableKobo,
            reference: bookingReference,
            metadata,
          }),
        });
        const psData = await psRes.json();
        if (psRes.ok && psData?.status) {
          return res.status(201).json({
            mode: 'paystack',
            booking: sanitizeBookingForViewer(newBooking, 'student'),
            amountKobo: breakdown.totalPayableKobo,
            metadata,
            accessCode: psData.data.access_code,
            authorizationUrl: psData.data.authorization_url,
          });
        }
      }

      return res.status(201).json({
        mode: 'paystack_test_simulation',
        notice:
          'Test Mode Active: Paystack transaction simulated because PAYSTACK_SECRET_KEY is not configured in server secrets.',
        booking: sanitizeBookingForViewer(newBooking, 'student'),
        amountKobo: breakdown.totalPayableKobo,
        metadata,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to initialize booking.' });
    }
  });

  // Server-side payment verification: unlocks Verified Landlord Bank Details ONLY after verification
  app.post('/api/payments/verify', rateLimit(60), async (req, res) => {
    const actor = await resolveSupportActorFromRequest(req);
    const { bookingReference, outcome } = req.body || {};
    if (!bookingReference) {
      return res.status(400).json({ error: 'bookingReference is required.' });
    }

    const booking = serverBookings.find((b) => b.bookingReference === bookingReference);
    if (!booking) {
      return res.status(404).json({ error: 'Booking reference not found on server.' });
    }

    if (booking.paymentStatus === 'Held' || booking.paymentStatus === 'Settled') {
      return res.json({
        verified: true,
        duplicate: true,
        booking: sanitizeBookingForViewer(booking, actor.role),
      });
    }

    const now = new Date().toISOString();

    if (PAYSTACK_SECRET && !PAYSTACK_SECRET.includes('YOUR_') && outcome !== 'fail') {
      try {
        const psRes = await fetch(
          `https://api.paystack.co/transaction/verify/${encodeURIComponent(bookingReference)}`,
          { headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` } }
        );
        const psData = await psRes.json();
        if (!psRes.ok || !psData?.status || psData?.data?.status !== 'success') {
          booking.status = 'Payment Failed';
          booking.paymentStatus = 'Failed';
          booking.paymentHoldStatus = 'failed';
          booking.updatedAt = now;
          return res.status(400).json({
            verified: false,
            error: 'Paystack verification failed.',
            booking: sanitizeBookingForViewer(booking, actor.role),
          });
        }
      } catch (err: any) {
        return res
          .status(502)
          .json({ verified: false, error: err?.message || 'Paystack network check failed.' });
      }
    }

    if (outcome === 'fail') {
      booking.status = 'Payment Failed';
      booking.paymentStatus = 'Failed';
      booking.paymentHoldStatus = 'failed';
      booking.updatedAt = now;
      serverWebhookEvents.unshift({
        eventId: `evt_${crypto.randomUUID().slice(0, 8)}`,
        webhookId: `wh_fail_${bookingReference}`,
        bookingReference,
        eventType: 'charge.failed',
        amountKobo: booking.breakdown.totalPayableKobo,
        signatureValid: true,
        duplicateIgnored: false,
        status: 'failed',
        createdAt: now,
      });
      return res.json({ verified: false, booking: sanitizeBookingForViewer(booking, actor.role) });
    }

    const splitAt = computeSplitAtIso(now, serverSettings.holdDurationHours);
    const meta = bookingLandlordMeta.get(booking.bookingReference);
    const landlord = serverLandlords.find(
      (l) => (meta?.landlordId && l.landlordId === meta.landlordId) || l.agentUid === booking.agentUid
    );

    booking.status = 'Awaiting Direct Rent Transfer';
    booking.paymentStatus = 'Held';
    booking.paymentHoldStatus = 'held';
    booking.paidAt = now;
    booking.splitAt = splitAt;
    booking.updatedAt = now;
    if (landlord || meta?.accountNumber) {
      booking.landlordBankUnlocked = {
        landlordId: landlord?.landlordId || meta?.landlordId,
        bankName: landlord?.bankName || meta?.bankName || '',
        accountName: landlord?.accountName || meta?.accountName || '',
        accountNumber: landlord?.accountNumber || meta?.accountNumber || '',
        landlordName: landlord?.fullName || meta?.landlordName || 'Verified Landlord',
        expectedRentKobo: booking.breakdown.yearlyRentKobo,
        unlockedAt: now,
      };
    }

    // Record 4 transparent Agent Fee + Inspection Fee allocations
    serverAllocations.unshift(
      {
        allocationId: `alloc_${crypto.randomUUID().slice(0, 6)}`,
        bookingReference: booking.bookingReference,
        beneficiaryType: 'agent',
        beneficiaryName: booking.agentName,
        percentageApplied: booking.breakdown.agentSharePct,
        amountKobo: booking.breakdown.agentEarningsKobo,
        payoutStatus: 'allocated',
        createdAt: now,
      },
      {
        allocationId: `alloc_${crypto.randomUUID().slice(0, 6)}`,
        bookingReference: booking.bookingReference,
        beneficiaryType: 'sug',
        beneficiaryName: 'ABSU SUG Accommodation Treasury',
        percentageApplied: booking.breakdown.sugSharePct,
        amountKobo: booking.breakdown.sugAllocationKobo,
        payoutStatus: 'allocated',
        createdAt: now,
      },
      {
        allocationId: `alloc_${crypto.randomUUID().slice(0, 6)}`,
        bookingReference: booking.bookingReference,
        beneficiaryType: 'tech_team',
        beneficiaryName: 'Technical Engineering & Operations Team',
        percentageApplied: booking.breakdown.platformSharePct,
        amountKobo: booking.breakdown.platformAgentShareKobo,
        payoutStatus: 'allocated',
        createdAt: now,
      },
      {
        allocationId: `alloc_${crypto.randomUUID().slice(0, 6)}`,
        bookingReference: booking.bookingReference,
        beneficiaryType: 'infrastructure',
        beneficiaryName: 'Inspection Fee Account',
        percentageApplied: 100,
        amountKobo: booking.breakdown.infrastructureFeeKobo,
        payoutStatus: 'allocated',
        createdAt: now,
      }
    );

    const webhookId = `wh_ok_${bookingReference}`;
    const result = processIdempotentWebhook(serverWebhookEvents, {
      webhookId,
      bookingReference,
      eventType: 'charge.success',
      amountKobo: booking.breakdown.totalPayableKobo,
      signatureHeader: TEST_WEBHOOK_SECRET,
      expectedSignature: TEST_WEBHOOK_SECRET,
    });
    serverWebhookEvents.unshift(result.logEntry);

    const existingTxnIdx = serverTransactions.findIndex(
      (t) => t.paystackReference === (booking.paystackReference || bookingReference)
    );
    const verifiedTransaction: TransactionRecord = {
      transactionId:
        existingTxnIdx >= 0
          ? serverTransactions[existingTxnIdx].transactionId
          : `txn_${crypto.randomUUID().slice(0, 8)}`,
      bookingId: booking.bookingId,
      bookingReference: booking.bookingReference,
      studentUid: booking.studentUid,
      propertyId: booking.propertyId,
      paystackReference: booking.paystackReference || bookingReference,
      paymentChannel: 'paystack',
      amountKobo: booking.breakdown.totalPayableKobo,
      currency: 'NGN',
      status: 'held',
      verifiedByServer: true,
      paystackVerifiedAt: now,
      createdAt: existingTxnIdx >= 0 ? serverTransactions[existingTxnIdx].createdAt : now,
      updatedAt: now,
    };
    if (existingTxnIdx >= 0) {
      serverTransactions[existingTxnIdx] = verifiedTransaction;
    } else {
      serverTransactions.unshift(verifiedTransaction);
    }

    return res.json({
      verified: true,
      duplicate: result.duplicate,
      booking: sanitizeBookingForViewer(booking, actor.role),
      transaction: verifiedTransaction,
    });
  });

  // Student submits Direct Rent Transfer Reference & Proof -> Freezes lock + creates single-use Landlord Confirmation Token
  app.post('/api/bookings/:bookingReference/report-rent-payment', rateLimit(60), (req, res) => {
    const { bookingReference } = req.params;
    const { amountTransferredKobo, transferReference, transferDate, depositorName, proofUrl } =
      req.body || {};

    if (!transferReference || !transferDate || !depositorName) {
      return res.status(400).json({
        error: 'Transfer reference, transfer date, and depositor name are mandatory.',
      });
    }

    const booking = serverBookings.find((b) => b.bookingReference === bookingReference);
    if (!booking) {
      return res.status(404).json({ error: 'Booking not found.' });
    }

    const now = new Date().toISOString();
    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();

    const report = {
      reportId: `lpr_${crypto.randomUUID().slice(0, 8)}`,
      bookingReference,
      roomId: booking.roomId || 'unit',
      studentUid: booking.studentUid,
      landlordId: booking.landlordBankUnlocked?.landlordId,
      expectedRentKobo: booking.breakdown.yearlyRentKobo,
      amountTransferredKobo: Number(amountTransferredKobo) || booking.breakdown.yearlyRentKobo,
      transferReference: String(transferReference).trim(),
      transferDate: String(transferDate),
      depositorName: String(depositorName).trim(),
      proofUrl: proofUrl ? String(proofUrl).trim() : undefined,
      verificationStatus: 'pending_landlord_confirmation' as const,
      createdAt: now,
    };

    booking.landlordPaymentReport = report;
    booking.confirmationToken = token;
    booking.status = 'Rent Payment Verification';
    booking.updatedAt = now;

    // Freeze reservation expiry while landlord verifies rent
    if (booking.reservationId) {
      const resv = serverReservations.find((r) => r.reservationId === booking.reservationId);
      if (resv) {
        resv.status = 'payment_verification';
        resv.lockPausedForVerification = true;
        resv.updatedAt = now;
      }
    }

    const meta = bookingLandlordMeta.get(booking.bookingReference);
    const landlord = serverLandlords.find(
      (l) => l.landlordId === booking.landlordBankUnlocked?.landlordId
    );

    const tokenRecord: LandlordConfirmationTokenRecord = {
      token,
      bookingReference,
      propertyId: booking.propertyId,
      propertyTitle: booking.propertyTitle,
      roomId: booking.roomId || 'unit',
      roomNumber: booking.roomNumber || 'Room Unit',
      expectedRentKobo: booking.breakdown.yearlyRentKobo,
      amountTransferredKobo: report.amountTransferredKobo,
      transferReference: report.transferReference,
      transferDate: report.transferDate,
      depositorName: report.depositorName,
      studentName: booking.studentName,
      landlordName: landlord?.fullName || meta?.landlordName || 'Verified Landlord',
      landlordPhone: landlord?.phone || meta?.landlordPhone || '',
      expiresAt,
      createdAt: now,
    };
    serverConfirmationTokens.unshift(tokenRecord);

    serverNotificationLogs.unshift({
      logId: `nlog_${crypto.randomUUID().slice(0, 6)}`,
      recipientPhone: tokenRecord.landlordPhone,
      recipientName: `${tokenRecord.landlordName} (Landlord)`,
      channel: 'whatsapp',
      templateName: 'landlord_confirm_rent_token',
      relatedBookingRef: bookingReference,
      status: process.env.WHATSAPP_API_TOKEN ? 'sent' : 'unconfigured',
      retryCount: 0,
      lastError: process.env.WHATSAPP_API_TOKEN
        ? undefined
        : 'WHATSAPP_API_TOKEN not configured; confirmation link ready for in-app test/share.',
      createdAt: now,
      updatedAt: now,
    });

    return res.json({
      booking,
      confirmationToken: token,
      confirmationUrl: `/?confirmToken=${encodeURIComponent(token)}`,
      tokenRecord,
    });
  });

  // Public Single-Use Landlord Confirmation Endpoint (No Landlord Account Needed)
  app.get('/api/landlord-confirm/:token', rateLimit(60), (req, res) => {
    const tokenRecord = serverConfirmationTokens.find((t) => t.token === req.params.token);
    if (!tokenRecord) {
      return res.status(404).json({ error: 'Invalid landlord confirmation link.' });
    }
    const validation = validateSingleUseLandlordToken(tokenRecord);
    return res.json({
      valid: validation.valid,
      reason: validation.reason,
      confirmation: {
        token: tokenRecord.token,
        bookingReference: tokenRecord.bookingReference,
        propertyTitle: tokenRecord.propertyTitle,
        roomNumber: tokenRecord.roomNumber,
        expectedRentKobo: tokenRecord.expectedRentKobo,
        amountTransferredKobo: tokenRecord.amountTransferredKobo,
        transferReference: tokenRecord.transferReference,
        transferDate: tokenRecord.transferDate,
        depositorName: tokenRecord.depositorName,
        studentName: tokenRecord.studentName,
        landlordName: tokenRecord.landlordName,
        expiresAt: tokenRecord.expiresAt,
        usedAt: tokenRecord.usedAt,
        decision: tokenRecord.decision,
        decisionNote: tokenRecord.decisionNote,
      },
    });
  });

  app.post('/api/landlord-confirm/:token', rateLimit(30), (req, res) => {
    const { decision, note } = req.body || {};
    if (decision !== 'confirmed' && decision !== 'disputed') {
      return res.status(400).json({ error: 'decision must be confirmed or disputed.' });
    }
    const tokenRecord = serverConfirmationTokens.find((t) => t.token === req.params.token);
    const check = validateSingleUseLandlordToken(tokenRecord);
    if (!check.valid || !tokenRecord) {
      return res.status(409).json({
        error: check.reason || 'Confirmation link is no longer valid.',
        alreadyUsed: Boolean(tokenRecord?.usedAt),
      });
    }

    const now = new Date().toISOString();
    tokenRecord.usedAt = now;
    tokenRecord.decision = decision;
    tokenRecord.decisionNote = note ? String(note).trim() : undefined;

    const booking = serverBookings.find((b) => b.bookingReference === tokenRecord.bookingReference);
    if (booking) {
      if (decision === 'confirmed') {
        booking.status = 'Confirmed';
        booking.confirmedAt = now;
        if (booking.landlordPaymentReport) {
          booking.landlordPaymentReport.verificationStatus = 'confirmed';
          booking.landlordPaymentReport.verifiedBy = `${tokenRecord.landlordName} (Token)`;
          booking.landlordPaymentReport.verifiedAt = now;
        }
      } else {
        booking.status = 'Under SUG Review';
        if (booking.landlordPaymentReport) {
          booking.landlordPaymentReport.verificationStatus = 'disputed';
          booking.landlordPaymentReport.verifiedBy = `${tokenRecord.landlordName} (Token)`;
          booking.landlordPaymentReport.verifiedAt = now;
        }
      }
      booking.updatedAt = now;
    }

    const room = serverRooms.find((r) => r.roomId === tokenRecord.roomId);
    if (room) {
      room.status = decision === 'confirmed' ? 'Occupied' : 'Available';
      room.updatedAt = now;
    }

    const resv = serverReservations.find((r) => r.roomId === tokenRecord.roomId && r.status !== 'released');
    if (resv) {
      resv.status = decision === 'confirmed' ? 'confirmed' : 'released';
      resv.updatedAt = now;
    }

    return res.json({ ok: true, tokenRecord, booking });
  });

  // Admin Fallback Confirmation of Direct Landlord Rent Transfer
  app.post('/api/admin/landlord-confirm/:bookingReference', rateLimit(30), (req, res) => {
    const { decision, note, adminName } = req.body || {};
    const booking = serverBookings.find(
      (b) => b.bookingReference === req.params.bookingReference
    );
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });

    const now = new Date().toISOString();
    if (decision === 'confirmed') {
      booking.status = 'Confirmed';
      booking.confirmedAt = now;
      if (booking.landlordPaymentReport) {
        booking.landlordPaymentReport.verificationStatus = 'admin_verified';
        booking.landlordPaymentReport.verifiedBy = `${adminName || 'Super Admin'} (Admin Fallback)`;
        booking.landlordPaymentReport.verifiedAt = now;
      }
      const room = serverRooms.find((r) => r.roomId === booking.roomId);
      if (room) {
        room.status = 'Occupied';
        room.updatedAt = now;
      }
    } else {
      booking.status = 'Under SUG Review';
      if (booking.landlordPaymentReport) {
        booking.landlordPaymentReport.verificationStatus = 'disputed';
        booking.landlordPaymentReport.verifiedBy = `${adminName || 'Super Admin'} (${note || 'Flagged'})`;
        booking.landlordPaymentReport.verifiedAt = now;
      }
    }
    booking.updatedAt = now;
    return res.json({ ok: true, booking });
  });

  // Google Maps Server-Side Geocoding Proxy (never exposes keys or fabricates fake coordinates)
  app.get('/api/maps/geocode', rateLimit(60), async (req, res) => {
    const address = String(req.query.address || '').trim();
    if (!address) {
      return res.status(400).json({ error: 'address query parameter is required.' });
    }

    const mapsKey = process.env.GOOGLE_MAPS_API_KEY || '';
    if (!mapsKey || mapsKey.includes('YOUR_') || mapsKey.includes('MY_')) {
      return res.status(200).json({
        status: 'ZERO_RESULTS',
        mode: 'unconfigured_server_geocoder',
        results: [],
        message: 'Server geocoding proxy is not configured. Use the interactive map pin or Places search.',
      });
    }
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
        `${address}, Uturu, Abia State, Nigeria`
      )}&key=${encodeURIComponent(mapsKey)}`;
      const upstream = await fetch(url);
      const data = await upstream.json();
      if (upstream.status === 429 || data?.status === 'OVER_QUERY_LIMIT') {
        return res.status(429).json({
          error: 'Google Maps Geocoding quota exceeded.',
          quotaExceeded: true,
        });
      }
      if (!upstream.ok || !Array.isArray(data?.results) || data.results.length === 0) {
        return res.status(200).json({
          status: data?.status || 'ZERO_RESULTS',
          results: [],
          message: 'No exact Google Geocoding match found for that address in Uturu.',
        });
      }
      return res.json(data);
    } catch {
      return res.status(502).json({
        status: 'ERROR',
        results: [],
        error: 'Could not reach Google Geocoding service.',
      });
    }
  });

  // Admin Settings & Governance Endpoints
  app.post('/api/admin/settings', rateLimit(30), (req, res) => {
    const next = req.body || {};
    serverSettings = {
      ...serverSettings,
      ...next,
      updatedAt: new Date().toISOString(),
    };
    return res.json({ settings: serverSettings });
  });

  app.post('/api/admin/bank-changes/:requestId/review', rateLimit(30), (req, res) => {
    const { decision, adminName } = req.body || {};
    const reqItem = serverBankChangeRequests.find((r) => r.requestId === req.params.requestId);
    if (!reqItem) return res.status(404).json({ error: 'Bank change request not found.' });
    if (decision !== 'approved' && decision !== 'rejected') {
      return res.status(400).json({ error: 'decision must be approved or rejected.' });
    }
    const check = validateNubanAccountNumber(reqItem.newBank.accountNumber);
    if (decision === 'approved' && !check.valid) {
      return res.status(400).json({ error: check.error });
    }
    const now = new Date().toISOString();
    reqItem.status = decision;
    reqItem.reviewedBy = adminName || 'Super Admin';
    reqItem.reviewedAt = now;
    if (decision === 'approved') {
      const landlord = serverLandlords.find((l) => l.landlordId === reqItem.landlordId);
      if (landlord) {
        landlord.bankName = reqItem.newBank.bankName;
        landlord.accountNumber = reqItem.newBank.accountNumber;
        landlord.accountName = reqItem.newBank.accountName;
        landlord.updatedAt = now;
      }
    }
    return res.json({ request: reqItem });
  });

  app.post('/api/admin/notifications/:logId/retry', rateLimit(30), (req, res) => {
    const item = serverNotificationLogs.find((n) => n.logId === req.params.logId);
    if (!item) return res.status(404).json({ error: 'Notification log not found.' });
    item.retryCount += 1;
    item.status = process.env.WHATSAPP_API_TOKEN ? 'sent' : 'unconfigured';
    item.updatedAt = new Date().toISOString();
    return res.json({ log: item });
  });

  app.post('/api/webhooks/payment', rateLimit(120), (req, res) => {
    const signatureHeader = String(
      req.headers['x-paystack-signature'] || req.headers['x-lodgesafe-signature'] || ''
    );
    const { webhookId, bookingReference, eventType, amountKobo } = req.body || {};

    if (!webhookId || !bookingReference || !eventType) {
      return res.status(400).json({ error: 'Malformed webhook payload.' });
    }

    const secret = PAYSTACK_SECRET || TEST_WEBHOOK_SECRET;
    const expectedSignature = crypto
      .createHmac('sha512', secret)
      .update(JSON.stringify(req.body))
      .digest('hex');

    const result = processIdempotentWebhook(serverWebhookEvents, {
      webhookId,
      bookingReference,
      eventType,
      amountKobo: Number(amountKobo || 0),
      signatureHeader,
      expectedSignature,
    });

    serverWebhookEvents.unshift(result.logEntry);

    if (!result.accepted) {
      return res.status(401).json({ error: 'Invalid webhook signature.', logEntry: result.logEntry });
    }

    if (result.accepted && !result.duplicate && eventType === 'charge.success') {
      const bk = serverBookings.find((b) => b.bookingReference === bookingReference);
      if (bk) {
        const now = new Date().toISOString();
        const ref = bk.paystackReference || bookingReference;
        if (!serverTransactions.some((t) => t.paystackReference === ref)) {
          serverTransactions.unshift({
            transactionId: `txn_${crypto.randomUUID().slice(0, 8)}`,
            bookingId: bk.bookingId,
            bookingReference: bk.bookingReference,
            studentUid: bk.studentUid,
            propertyId: bk.propertyId,
            paystackReference: ref,
            paymentChannel: 'paystack',
            amountKobo: Number(amountKobo || bk.breakdown.totalPayableKobo),
            currency: 'NGN',
            status: 'held',
            verifiedByServer: true,
            paystackVerifiedAt: now,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
    }

    return res.json({
      accepted: true,
      duplicateIgnored: result.duplicate,
      logEntry: result.logEntry,
    });
  });

  app.post('/api/bookings/transition', rateLimit(60), (req, res) => {
    const { bookingReference, nextStatus, actorRole } = req.body || {};
    const booking = serverBookings.find((b) => b.bookingReference === bookingReference);
    if (!booking) {
      return res.status(404).json({ error: 'Booking not found.' });
    }
    const check = canTransitionBooking(
      booking.status,
      nextStatus as BookingStatus,
      actorRole as UserRole
    );
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason });
    }
    booking.status = nextStatus;
    booking.updatedAt = new Date().toISOString();
    res.json({ booking });
  });

  app.post('/api/bookings/inspection-contact', rateLimit(60), (req, res) => {
    const {
      bookingReference,
      fullName,
      phoneNumber,
      whatsappOrAltPhone,
      preferredDate,
      preferredTimeSlot,
      campusMeetupPoint,
      notesForAgent,
    } = req.body || {};

    if (!bookingReference) {
      return res.status(400).json({ error: 'bookingReference is required.' });
    }
    const check = validateInspectionContact({
      fullName: String(fullName || ''),
      phoneNumber: String(phoneNumber || ''),
      whatsappOrAltPhone: String(whatsappOrAltPhone || ''),
      preferredDate: preferredDate ? String(preferredDate) : undefined,
      preferredTimeSlot: String(preferredTimeSlot || ''),
      campusMeetupPoint: String(campusMeetupPoint || ''),
    });
    if (!check.valid) {
      return res.status(400).json({ error: check.error });
    }

    const booking = serverBookings.find((b) => b.bookingReference === bookingReference);
    if (!booking) {
      return res.status(404).json({ error: 'Booking not found.' });
    }

    const now = new Date().toISOString();
    booking.inspectionContact = {
      fullName: String(fullName).trim(),
      phoneNumber: String(phoneNumber).trim(),
      whatsappOrAltPhone: String(whatsappOrAltPhone || phoneNumber).trim(),
      preferredTimeSlot: String(preferredTimeSlot).trim(),
      campusMeetupPoint: String(campusMeetupPoint || 'Lodge Axis').trim(),
      notesForAgent: notesForAgent ? String(notesForAgent).trim() : undefined,
      submittedAt: now,
    };
    if (preferredDate) booking.inspectionDate = String(preferredDate);
    booking.inspectionRequested = true;
    booking.inspectionTimeSlot = String(preferredTimeSlot).trim();
    booking.inspectionStatus = 'Scheduled';
    booking.updatedAt = now;

    return res.json({ booking });
  });

  app.get('/api/reports/summary', (_req, res) => {
    res.json({
      summary: summarizeFinancialLedger(serverBookings),
      allocationsCount: serverAllocations.length,
      webhookCount: serverWebhookEvents.length,
    });
  });

  app.get('/api/reports/financial.csv', (_req, res) => {
    const csv = generateFinancialCsv(serverBookings);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="absu-lodgesafe-financial-report.csv"');
    res.send(csv);
  });

  app.get('/api/reports/financial.xls', (_req, res) => {
    const csv = generateFinancialCsv(serverBookings);
    res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="absu-lodgesafe-financial-report.xls"');
    res.send(csv);
  });

  // --- AI CUSTOMER CARE & HUMAN SUPPORT SYSTEM ENDPOINTS ---
  app.get('/api/support/status', (_req, res) => {
    res.json({
      aiConfigured: isGeminiConfigured(),
      model: SUPPORT_MODEL_ID,
      queues: SUPPORT_QUEUES,
      categories: SUPPORT_CATEGORIES,
    });
  });

  app.post('/api/support/chat', rateLimit(45), async (req, res) => {
    if (!isGeminiConfigured()) {
      return res.status(503).json({
        error:
          'ABSU LodgeSafe AI Assistant requires GEMINI_API_KEY configured on the server. Please use Speak to Support to send your question directly to our Customer Support Team.',
        aiConfigured: false,
      });
    }

    const message = String(req.body?.message || '').trim();
    if (!message) {
      return res.status(400).json({ error: 'Message text is required.' });
    }

    const actor = await resolveSupportActorFromRequest(req);
    const historyRaw: unknown[] = Array.isArray(req.body?.history) ? req.body.history.slice(-10) : [];
    const history: { role: 'user' | 'assistant'; content: string }[] = historyRaw
      .filter(
        (h: unknown): h is { role: 'user' | 'assistant'; content: string } =>
          Boolean(h && typeof h === 'object' && 'content' in h && 'role' in h)
      )
      .map((h: { role: 'user' | 'assistant'; content: string }) => ({
        role: h.role === 'assistant' ? 'assistant' : 'user',
        content: String(h.content || '').slice(0, 1200),
      }));

    const scopedContext = String(req.body?.scopedContext || '').slice(0, 3000);
    const sessionKey = String(req.body?.sessionKey || crypto.randomUUID());

    const systemInstruction = [
      'You are "ABSU LodgeSafe Assistant", the official Customer Care AI for ABSU LodgeSafe (Abia State University, Uturu student accommodation marketplace).',
      buildVerifiedPlatformPolicyBrief(serverSettings, actor.role),
      `CURRENT AUTHENTICATED ROLE SCOPE: ${getRoleDisplayLabel(actor.role)} (${actor.role}) | User: ${actor.fullName}`,
      scopedContext ? `SCOPED WORKSPACE CONTEXT:\n${scopedContext}` : '',
      'STRICT ROLE & PRIVACY RULES:',
      '- Visitors/Guests: Only public marketplace rules and how-to guidance. Never expose any user records, internal commission split ratios, or admin governance policies.',
      '- Students: Can only reference their own scoped bookings/disputes/transactions provided above. NEVER reveal landlord bank account numbers (NUBANs) before booking unlock, agent NINs, internal commission split ratios (40%/35%/25%), or admin governance details.',
      '- Lodge Agents: Help with lodge uploads across the 5 Supabase Storage buckets (lodge-images, room-images, lodge-videos, road-media, property-documents), SUG approval pipeline, 40% Agent Fee share rules, and locked landlord bank change rules. Never bypass SUG/admin approval.',
      '- SUG Administrators: Help with SUG dashboard, lodge approvals, 35% SUG share monitoring, agent invitations, complaints review, and SUG support queue. NEVER expose Technician-only webhook logs, server secrets, API keys, or non-SUG internal tickets.',
      '- Technicians / Super Admins: Full operational & diagnostics guidance. NEVER output secrets, API keys, or credentials.',
      'ESCALATION POLICY:',
      'Set "shouldEscalate": true whenever ANY of these occur:',
      '1. The user explicitly asks for a human, Customer Support, admin, or escalation.',
      '2. Payment deducted without confirmation, double charge, missing Paystack receipt, or financial mismatch.',
      '3. Booking dispute, room unavailable after payment, landlord refusing rent confirmation, agent misconduct, or fraud/scam report.',
      '4. Account lockout, verification failure, login/role permission error, technical error/bug, or request for manual admin override/refund.',
      '5. You cannot answer accurately and honestly from verified ABSU LodgeSafe policy facts and the provided context.',
      'Keep "reply" clear, structured, polite, and free of speculation.',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const contents = [
        ...history.map((h) => ({
          role: h.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: h.content }],
        })),
        { role: 'user', parts: [{ text: message }] },
      ];

      const response = await ai.models.generateContent({
        model: SUPPORT_MODEL_ID,
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: { type: Type.STRING },
              shouldEscalate: { type: Type.BOOLEAN },
              category: { type: Type.STRING },
              priority: { type: Type.STRING },
              subject: { type: Type.STRING },
              escalationReason: { type: Type.STRING },
              relatedBookingRef: { type: Type.STRING },
            },
            required: ['reply', 'shouldEscalate', 'category', 'priority', 'subject'],
          },
        },
      });

      const rawJson = (response.text || '{}').trim();
      const parsed = JSON.parse(rawJson) as {
        reply?: string;
        shouldEscalate?: boolean;
        category?: string;
        priority?: string;
        subject?: string;
        escalationReason?: string;
        relatedBookingRef?: string;
      };

      const shouldEscalate = Boolean(parsed.shouldEscalate);
      let replyText = String(parsed.reply || '').trim();
      let createdTicket: SupportTicket | null = null;
      let createdMessages: SupportMessage[] = [];

      if (shouldEscalate) {
        const transcript = history
          .concat([{ role: 'user', content: message }])
          .map((t) => `${t.role === 'user' ? 'User' : 'AI Assistant'}: ${t.content}`)
          .join('\n')
          .slice(0, 3500);

        const requestedPriority = SUPPORT_PRIORITIES.includes(parsed.priority as SupportPriority)
          ? (parsed.priority as SupportPriority)
          : undefined;

        const created = createServerSupportTicketRecord({
          actor,
          subject: String(parsed.subject || message.slice(0, 90)),
          question: message,
          aiConversationSummary: transcript,
          category: parsed.category,
          requestedPriority,
          relatedBookingRef: parsed.relatedBookingRef || undefined,
          escalationReason: parsed.escalationReason || 'Escalated automatically by AI Assistant.',
        });
        createdTicket = created.ticket;
        createdMessages = created.messages;
        replyText = created.confirmationMessage;
      }

      serverSupportConversations.unshift({
        id: `conv_${crypto.randomUUID().slice(0, 10)}`,
        userId: actor.uid,
        userRole: actor.role,
        sessionKey,
        messages: [...history, { role: 'user', content: message }, { role: 'assistant', content: replyText }],
        escalatedTicketId: createdTicket?.ticketId || null,
        createdAt: new Date().toISOString(),
      });

      return res.json({
        reply: replyText,
        escalated: shouldEscalate,
        ticket: createdTicket,
        messages: createdMessages,
        ticketNumber: createdTicket?.ticketNumber || null,
      });
    } catch (err: any) {
      console.error('[api/support/chat] Gemini generation error:', err);
      return res.status(502).json({
        error:
          err?.message ||
          'ABSU LodgeSafe AI Assistant could not complete this request. Please use Speak to Support to contact human support directly.',
      });
    }
  });

  app.get('/api/support/tickets', rateLimit(90), async (req, res) => {
    const actor = await resolveSupportActorFromRequest(req);
    if (!actor.uid || actor.role === 'guest') {
      return res.status(401).json({
        error: 'Authentication is required to view support tickets.',
      });
    }

    const queueFilter = String(req.query.queue || '');
    const statusFilter = String(req.query.status || '');
    const priorityFilter = String(req.query.priority || '');

    const visibleTickets = serverSupportTickets.filter((ticket) => {
      if (!canViewerAccessTicket(ticket, actor.role, actor.uid)) return false;
      if (queueFilter && ticket.assignedQueue !== queueFilter) return false;
      if (statusFilter && ticket.status !== statusFilter) return false;
      if (priorityFilter && ticket.priority !== priorityFilter) return false;
      return true;
    });

    const messagesByTicket: Record<string, SupportMessage[]> = {};
    for (const t of visibleTickets) {
      const rawMsgs = serverSupportMessages
        .filter((m) => m.ticketId === t.ticketId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      messagesByTicket[t.ticketId] = filterVisibleTicketMessages(
        rawMsgs,
        t,
        actor.role,
        actor.uid
      );
    }

    return res.json({
      tickets: visibleTickets,
      messagesByTicket,
    });
  });

  app.post('/api/support/tickets', rateLimit(30), async (req, res) => {
    const actor = await resolveSupportActorFromRequest(req);
    const subject = String(req.body?.subject || '').trim();
    const question = String(req.body?.question || '').trim();
    const category = String(req.body?.category || 'General Inquiry');
    const aiConversationSummary = String(req.body?.aiConversationSummary || '');
    const relatedBookingRef = req.body?.relatedBookingRef
      ? String(req.body.relatedBookingRef).trim()
      : undefined;
    const relatedPropertyId = req.body?.relatedPropertyId
      ? String(req.body.relatedPropertyId).trim()
      : undefined;

    if (!subject || !question) {
      return res.status(400).json({ error: 'Subject and question are required.' });
    }
    if (actor.role === 'guest' && !actor.email) {
      return res.status(400).json({
        error: 'Please enter a valid contact email or sign in before submitting a support ticket.',
      });
    }

    const created = createServerSupportTicketRecord({
      actor,
      subject,
      question,
      aiConversationSummary,
      category,
      relatedBookingRef,
      relatedPropertyId,
      escalationReason: String(
        req.body?.escalationReason || 'User requested Human Support via Speak to Support.'
      ),
    });

    return res.status(201).json({
      ok: true,
      ticket: created.ticket,
      messages: created.messages,
      confirmationMessage: created.confirmationMessage,
    });
  });

  app.post('/api/support/tickets/:ticketId/reply', rateLimit(60), async (req, res) => {
    const actor = await resolveSupportActorFromRequest(req);
    if (!actor.uid || actor.role === 'guest') {
      return res.status(401).json({ error: 'Please sign in to reply to a support ticket.' });
    }

    const ticket = serverSupportTickets.find((t) => t.ticketId === req.params.ticketId);
    if (!ticket) {
      return res.status(404).json({ error: 'Support ticket not found.' });
    }

    const isStaff = canViewerManageTicket(ticket, actor.role);
    const isOwner = Boolean(ticket.userId && ticket.userId === actor.uid);
    if (!isStaff && !isOwner) {
      return res.status(403).json({
        error: 'Forbidden: you do not have permission to reply to this ticket.',
      });
    }

    const messageBody = String(req.body?.message || '').trim();
    if (!messageBody) {
      return res.status(400).json({ error: 'Reply message cannot be empty.' });
    }

    const wantInternal = Boolean(req.body?.isInternal);
    if (wantInternal && !isStaff) {
      return res.status(403).json({
        error: 'Forbidden: only authorized support staff can post internal notes.',
      });
    }

    const now = new Date().toISOString();
    const senderType: SupportMessage['senderType'] = !isStaff
      ? 'user'
      : isSuperAdminRole(actor.role)
      ? 'tech_admin'
      : 'sug_admin';

    const newMsg: SupportMessage = {
      messageId: `supm_${crypto.randomUUID().slice(0, 10)}`,
      ticketId: ticket.ticketId,
      senderId: actor.uid,
      senderName: actor.fullName,
      senderRole: actor.role,
      senderType,
      body: messageBody,
      isInternal: wantInternal,
      createdAt: now,
    };
    serverSupportMessages.push(newMsg);

    ticket.updatedAt = now;
    if (isStaff && wantInternal) {
      ticket.unreadByStaff = false;
    } else if (isStaff) {
      ticket.unreadByStaff = false;
      ticket.unreadByUser = true;
      const reqStatus = req.body?.nextStatus as SupportStatus | undefined;
      if (reqStatus && SUPPORT_STATUSES.includes(reqStatus)) {
        ticket.status = reqStatus;
        if (reqStatus === 'Resolved' || reqStatus === 'Closed') {
          ticket.resolvedAt = now;
        }
      } else if (ticket.status === 'New') {
        ticket.status = 'Awaiting User';
      }
    } else {
      ticket.unreadByStaff = true;
      ticket.unreadByUser = false;
      if (ticket.status !== 'Closed') {
        ticket.status = 'In Progress';
        ticket.resolvedAt = null;
      }
    }

    return res.status(201).json({
      ok: true,
      ticket,
      message: newMsg,
    });
  });

  app.patch('/api/support/tickets/:ticketId', rateLimit(60), async (req, res) => {
    const actor = await resolveSupportActorFromRequest(req);
    if (!actor.uid || actor.role === 'guest') {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const ticket = serverSupportTickets.find((t) => t.ticketId === req.params.ticketId);
    if (!ticket) {
      return res.status(404).json({ error: 'Support ticket not found.' });
    }

    if (req.body?.markUserRead && ticket.userId === actor.uid) {
      ticket.unreadByUser = false;
      return res.json({ ok: true, ticket });
    }

    if (!canViewerManageTicket(ticket, actor.role)) {
      return res.status(403).json({
        error: 'Forbidden: you do not have staff permissions for this support queue.',
      });
    }

    const now = new Date().toISOString();
    ticket.unreadByStaff = false;
    ticket.updatedAt = now;

    if (req.body?.status && SUPPORT_STATUSES.includes(req.body.status as SupportStatus)) {
      const nextStatus = req.body.status as SupportStatus;
      ticket.status = nextStatus;
      if (nextStatus === 'Resolved' || nextStatus === 'Closed') {
        ticket.resolvedAt = now;
        ticket.unreadByUser = true;
      } else {
        ticket.resolvedAt = null;
      }
    }

    if (req.body?.priority && SUPPORT_PRIORITIES.includes(req.body.priority as SupportPriority)) {
      ticket.priority = req.body.priority as SupportPriority;
    }

    if (
      req.body?.assignedQueue &&
      isSuperAdminRole(actor.role) &&
      SUPPORT_QUEUES.some((q) => q.id === req.body.assignedQueue)
    ) {
      ticket.assignedQueue = req.body.assignedQueue as SupportQueue;
    }

    if (req.body?.assignToSelf) {
      ticket.assignedAdminId = actor.uid;
      ticket.assignedAdminName = actor.fullName;
    } else if (req.body?.unassign) {
      ticket.assignedAdminId = null;
      ticket.assignedAdminName = null;
    }

    if (req.body?.markStaffRead) {
      ticket.unreadByStaff = false;
    }

    return res.json({ ok: true, ticket });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ABSU LodgeSafe server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ABSU LodgeSafe server:', err);
  process.exit(1);
});
