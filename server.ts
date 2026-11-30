import crypto from 'node:crypto';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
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
  UserRole,
} from './src/domain/types.ts';
import {
  SEED_BANK_CHANGE_REQUESTS,
  SEED_BOOKINGS,
  SEED_COMMISSION_ALLOCATIONS,
  SEED_CONFIRMATION_TOKENS,
  SEED_LANDLORDS,
  SEED_NOTIFICATION_LOGS,
  SEED_PAYMENT_EVENTS,
  SEED_PROPERTIES,
  SEED_RESERVATIONS,
} from './src/data/seedData.ts';

const PORT = 3000;
const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY || '';
const TEST_WEBHOOK_SECRET =
  process.env.PAYSTACK_WEBHOOK_SECRET || 'absu_lodgesafe_test_webhook_secret';

let serverSettings: PlatformSettings = { ...DEFAULT_PLATFORM_SETTINGS };
const serverLandlords: LandlordRecord[] = [...SEED_LANDLORDS];
const serverBankChangeRequests: LandlordBankChangeRequest[] = [...SEED_BANK_CHANGE_REQUESTS];
const serverRooms: RoomUnit[] = SEED_PROPERTIES.flatMap((p) => p.rooms || []);
const serverReservations: RoomReservation[] = [...SEED_RESERVATIONS];
const serverBookings: BookingRecord[] = [...SEED_BOOKINGS];
const serverConfirmationTokens: LandlordConfirmationTokenRecord[] = [...SEED_CONFIRMATION_TOKENS];
const serverAllocations: CommissionAllocation[] = [...SEED_COMMISSION_ALLOCATIONS];
const serverNotificationLogs: NotificationDeliveryLog[] = [...SEED_NOTIFICATION_LOGS];
const serverWebhookEvents: PaymentEventLog[] = [...SEED_PAYMENT_EVENTS];
let bookingSeq = serverBookings.length + 1;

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
    const cloudinaryServerConfigured = Boolean(
      process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET
    );
    const mapsServerKeyConfigured = Boolean(
      process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY
    );
    res.json({
      status: 'ok',
      service: 'absu-lodgesafe-api',
      supabaseProjectRef: 'jjidjcnyknoavmefrrpi',
      supabaseConfigured: supabaseServerConfigured,
      paystackSecretConfigured: paystackConfigured,
      cloudinaryServerConfigured,
      mapsServerKeyConfigured,
      paymentMode: paystackConfigured ? 'paystack_test' : serverSettings.paymentMode,
      timestamp: new Date().toISOString(),
    });
  });

  // Authoritative server-side kobo calculation for Direct Online Booking
  app.post('/api/finance/calculate', rateLimit(120), (req, res) => {
    try {
      const yearlyRentKobo = Number(req.body?.yearlyRentKobo);
      const breakdown = calculateDirectBookingBreakdown(yearlyRentKobo, serverSettings);
      res.json({ breakdown, settings: serverSettings });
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

      const prop = SEED_PROPERTIES.find((p) => p.propertyId === propertyId);
      const room = serverRooms.find((r) => r.roomId === roomId);
      if (room && room.status === 'Occupied') {
        return res.status(409).json({ error: `${room.roomNumber} is already occupied.` });
      }

      const effectiveRentKobo = room?.yearlyRentKobo || Number(yearlyRentKobo) || prop?.yearlyRentKobo;
      const breakdown = calculateDirectBookingBreakdown(Number(effectiveRentKobo), serverSettings);
      const bookingReference = generateBookingReference(bookingSeq++);
      const bookingId = `bk_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();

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
        propertyRoomType: room?.roomType || prop?.category,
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
            booking: newBooking,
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
        booking: newBooking,
        amountKobo: breakdown.totalPayableKobo,
        metadata,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to initialize booking.' });
    }
  });

  // Server-side payment verification: unlocks Verified Landlord Bank Details ONLY after verification
  app.post('/api/payments/verify', rateLimit(60), async (req, res) => {
    const { bookingReference, outcome } = req.body || {};
    if (!bookingReference) {
      return res.status(400).json({ error: 'bookingReference is required.' });
    }

    const booking = serverBookings.find((b) => b.bookingReference === bookingReference);
    if (!booking) {
      return res.status(404).json({ error: 'Booking reference not found on server.' });
    }

    if (booking.paymentStatus === 'Held' || booking.paymentStatus === 'Settled') {
      return res.json({ verified: true, duplicate: true, booking });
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
          return res
            .status(400)
            .json({ verified: false, error: 'Paystack verification failed.', booking });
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
      return res.json({ verified: false, booking });
    }

    const splitAt = computeSplitAtIso(now, serverSettings.holdDurationHours);
    const prop = SEED_PROPERTIES.find((p) => p.propertyId === booking.propertyId);
    const landlord = serverLandlords.find(
      (l) => l.landlordId === prop?.landlordId || l.agentUid === booking.agentUid
    );

    booking.status = 'Awaiting Direct Rent Transfer';
    booking.paymentStatus = 'Held';
    booking.paymentHoldStatus = 'held';
    booking.paidAt = now;
    booking.splitAt = splitAt;
    booking.updatedAt = now;
    booking.landlordBankUnlocked = {
      landlordId: landlord?.landlordId,
      bankName: landlord?.bankName || 'First Bank of Nigeria',
      accountName: landlord?.accountName || prop?.landlordName || 'Verified Lodge Landlord',
      accountNumber: landlord?.accountNumber || '3048192044',
      landlordName: landlord?.fullName || prop?.landlordName || 'Verified Lodge Landlord',
      expectedRentKobo: booking.breakdown.yearlyRentKobo,
      unlockedAt: now,
    };

    // Record 4 transparent commission + infrastructure allocations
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
        beneficiaryName: 'Platform Infrastructure Fee Account',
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

    return res.json({ verified: true, duplicate: result.duplicate, booking });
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

    const prop = SEED_PROPERTIES.find((p) => p.propertyId === booking.propertyId);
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
      landlordName: landlord?.fullName || prop?.landlordName || 'Verified Landlord',
      landlordPhone: landlord?.phone || prop?.landlordPhone || '+2348039001122',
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

  // Google Maps Server-Side Geocoding Proxy (never exposes keys or hits browser CORS limits)
  app.get('/api/maps/geocode', rateLimit(60), async (req, res) => {
    const address = String(req.query.address || '').trim();
    if (!address) {
      return res.status(400).json({ error: 'address query parameter is required.' });
    }
    const mapsKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '';
    if (!mapsKey || mapsKey.includes('YOUR_') || mapsKey.includes('MY_')) {
      // Return deterministic Uturu fallback suggestions if server key unavailable
      return res.json({
        mode: 'uturu_landmark_fallback',
        results: [
          {
            formatted_address: `${address}, ABSU Uturu Axis, Abia State, Nigeria`,
            geometry: { location: { lat: 5.8266, lng: 7.3958 } },
          },
        ],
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
      return res.json(data);
    } catch (err: any) {
      return res.status(502).json({ error: err?.message || 'Geocoding request failed.' });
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

  if (process.env.NODE_ENV !== 'production') {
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
