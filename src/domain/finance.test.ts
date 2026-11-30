import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDirectBookingBreakdown,
  calculateFinancialBreakdown,
  computeReservationExpiryIso,
  computeSplitAtIso,
  DEFAULT_INFRASTRUCTURE_FEE_KOBO,
  DEFAULT_PLATFORM_SETTINGS,
  generateFinancialCsv,
  nairaToKobo,
  summarizeFinancialLedger,
} from './finance.ts';
import { canTransitionBooking } from './bookingMachine.ts';
import {
  buildAgentWhatsAppLink,
  buildGoogleMapsDirectionsUrl,
  detectSuspiciousListingDescription,
  generateBookingReference,
  isInspectionConfirmationEligible,
  normalizeNigerianPhone,
  processIdempotentWebhook,
  validateInspectionContact,
  validateLodgeMediaRequirements,
  validateMediaUpload,
  validateNubanAccountNumber,
  validateSingleUseLandlordToken,
} from './validation.ts';
import { getUnreadNotificationsCount, resolveNotificationDetails } from './notifications.ts';
import {
  SEED_BOOKINGS,
  SEED_CONFIRMATION_TOKENS,
  SEED_NOTIFICATIONS,
  SEED_PROPERTIES,
} from '../data/seedData.ts';
import type { BookingRecord, PaymentEventLog } from './types.ts';

test('calculates exact 10% commission (40/35/25) + ₦3,000 platform infrastructure fee for ₦150,000 room', () => {
  const yearlyRent = nairaToKobo(150000); // 15,000,000 kobo
  const breakdown = calculateDirectBookingBreakdown(yearlyRent, DEFAULT_PLATFORM_SETTINGS);

  assert.equal(breakdown.yearlyRentKobo, 15000000); // Paid DIRECT to verified landlord bank account
  assert.equal(breakdown.agentCommissionKobo, 1500000); // ₦15,000 (10%)
  assert.equal(breakdown.inspectionFeeKobo, 0); // Optional default ₦0
  assert.equal(breakdown.infrastructureFeeKobo, DEFAULT_INFRASTRUCTURE_FEE_KOBO); // ₦3,000
  assert.equal(breakdown.totalBookingFeeKobo, 1800000); // ₦18,000 total online
  assert.equal(breakdown.totalPayableKobo, 1800000);

  // Split applied strictly to 10% commission (₦15,000): 40% / 35% / 25%
  assert.equal(breakdown.agentEarningsKobo, 600000); // ₦6,000 (40%)
  assert.equal(breakdown.sugAllocationKobo, 525000); // ₦5,250 (35%)
  assert.equal(breakdown.platformAgentShareKobo, 375000); // ₦3,750 (25% Tech Team)
  // Plus 100% of ₦3,000 Infrastructure Fee to Platform Operating
  assert.equal(breakdown.platformInspectionFeeKobo, 300000); // ₦3,000
  assert.equal(breakdown.platformTotalKobo, 675000); // ₦3,750 + ₦3,000 = ₦6,750
});

test('supports Admin-configurable inspection fee on top of 10% commission + ₦3,000 infrastructure fee', () => {
  const yearlyRent = nairaToKobo(150000);
  const customSettings = {
    ...DEFAULT_PLATFORM_SETTINGS,
    inspectionFeeKobo: nairaToKobo(2000),
  };
  const breakdown = calculateDirectBookingBreakdown(yearlyRent, customSettings);
  assert.equal(breakdown.agentCommissionKobo, 1500000); // ₦15,000
  assert.equal(breakdown.inspectionFeeKobo, 200000); // ₦2,000
  assert.equal(breakdown.infrastructureFeeKobo, 300000); // ₦3,000
  assert.equal(breakdown.totalBookingFeeKobo, 2000000); // ₦20,000 online
});

test('30-minute room reservation expiry & 48-hour payment hold windows compute accurately', () => {
  const lockedAt = '2026-11-30T10:00:00.000Z';
  assert.equal(computeReservationExpiryIso(lockedAt, 30), '2026-11-30T10:30:00.000Z');
  assert.equal(computeSplitAtIso(lockedAt, 48), '2026-12-02T10:00:00.000Z');
});

test('100 bookings financial ledger reconciles dynamically and zeroes out refunded transactions', () => {
  const yearlyRent = nairaToKobo(150000);
  const breakdown = calculateDirectBookingBreakdown(yearlyRent, DEFAULT_PLATFORM_SETTINGS);

  const synthetic: BookingRecord[] = Array.from({ length: 100 }, (_, i) => ({
    bookingId: `bk_test_${i}`,
    bookingReference: generateBookingReference(i + 1),
    studentUid: `stu_${i % 10}`,
    studentName: `Student ${i}`,
    studentMatric: `2023/100${i}`,
    agentUid: `agt_${i % 3}`,
    agentName: `Agent ${i % 3}`,
    propertyId: 'prop_1',
    propertyTitle: 'Test Lodge',
    roomId: `room_${i}`,
    roomNumber: `Room ${100 + i}`,
    propertyCoverUrl: '',
    locationArea: 'School Gate',
    breakdown,
    status: i < 10 ? 'Refunded' : i < 70 ? 'Settled' : 'Awaiting Direct Rent Transfer',
    paymentStatus: i < 10 ? 'Refunded' : 'Held',
    paymentHoldStatus: i < 10 ? 'refunded' : i < 70 ? 'settled' : 'held',
    inspectionStatus: 'Optional / Not Requested',
    inspectionDate: '2026-11-20',
    createdAt: '2026-11-18T10:00:00.000Z',
    updatedAt: '2026-11-18T10:00:00.000Z',
  }));

  const summary = summarizeFinancialLedger(synthetic);
  assert.equal(summary.totalGrossBookingVolumeKobo, 90 * 1800000);
  assert.equal(summary.totalAnnualRentDirectKobo, 90 * 15000000);
  assert.equal(summary.totalRefundedKobo, 10 * 1800000);
  assert.equal(summary.totalAgentEarningsKobo, 90 * 600000);
  assert.equal(summary.totalSugAllocationKobo, 90 * 525000);
  assert.equal(summary.totalPlatformAgentShareKobo, 90 * 375000);
  assert.equal(summary.totalInfrastructureFeeKobo, 90 * 300000);
  assert.equal(summary.totalPlatformTotalKobo, 90 * 675000);
});

test('enforces state machine rules across direct-booking, confirmation, and admin roles', () => {
  assert.equal(canTransitionBooking('Room Reserved', 'Platform Charges Paid', 'student').allowed, true);
  assert.equal(
    canTransitionBooking('Awaiting Direct Rent Transfer', 'Rent Payment Verification', 'student').allowed,
    true
  );
  assert.equal(
    canTransitionBooking('Rent Payment Verification', 'Confirmed', 'super_admin').allowed,
    true
  );
  assert.equal(canTransitionBooking('Awaiting Inspection', 'Confirmed', 'agent').allowed, false);
  assert.equal(canTransitionBooking('Refund Approved', 'Refunded', 'sug_admin').allowed, false);
  assert.equal(canTransitionBooking('Refund Approved', 'Refunded', 'super_admin').allowed, true);
  assert.equal(canTransitionBooking('Confirmed', 'Settled', 'sug_admin').allowed, false);
  assert.equal(canTransitionBooking('Confirmed', 'Settled', 'super_admin').allowed, true);
});

test('validates Nigerian 10-digit NUBAN bank account, phone normalization, and single-use landlord confirmation token', () => {
  assert.equal(validateNubanAccountNumber('3048192044').valid, true);
  assert.equal(validateNubanAccountNumber('304819204').valid, false);
  assert.equal(normalizeNigerianPhone('08034128890'), '+2348034128890');
  assert.equal(normalizeNigerianPhone('+2348034128890'), '+2348034128890');

  const activeToken = SEED_CONFIRMATION_TOKENS[0];
  assert.equal(validateSingleUseLandlordToken(activeToken, new Date('2026-12-01T10:00:00.000Z')).valid, true);
  assert.equal(
    validateSingleUseLandlordToken({ ...activeToken, usedAt: '2026-11-30T10:00:00.000Z' }).valid,
    false
  );
  assert.equal(
    validateSingleUseLandlordToken({ ...activeToken, expiresAt: '2026-01-01T00:00:00.000Z' }).valid,
    false
  );
});

test('validates duplicate webhook protection, Google Maps deep link, media rules, and inspection gate', () => {
  const events: PaymentEventLog[] = [
    {
      eventId: 'evt_1',
      webhookId: 'wh_123',
      bookingReference: 'ABSU-LS-20261118-0001',
      eventType: 'charge.success',
      amountKobo: 1800000,
      signatureValid: true,
      duplicateIgnored: false,
      status: 'processed',
      createdAt: '2026-11-18T10:00:00.000Z',
    },
  ];

  const dup = processIdempotentWebhook(events, {
    webhookId: 'wh_123',
    bookingReference: 'ABSU-LS-20261118-0001',
    eventType: 'charge.success',
    amountKobo: 1800000,
    signatureHeader: 'secret_abc',
    expectedSignature: 'secret_abc',
  });
  assert.equal(dup.accepted, true);
  assert.equal(dup.duplicate, true);
  assert.equal(dup.logEntry.status, 'ignored_duplicate');

  assert.equal(validateMediaUpload({ name: 'room.jpg', type: 'image/jpeg', size: 1024 * 1024 }).valid, true);
  assert.equal(validateMediaUpload({ name: 'tour.mp4', type: 'video/mp4', size: 10 * 1024 * 1024 }).valid, true);
  assert.equal(validateMediaUpload({ name: 'malware.exe', type: 'application/octet-stream', size: 100 }).valid, false);

  assert.equal(validateLodgeMediaRequirements([{ type: 'image' }, { type: 'image' }]).valid, false);
  assert.equal(
    validateLodgeMediaRequirements([
      { type: 'image' },
      { type: 'image' },
      { type: 'image' },
      { type: 'video' },
    ]).valid,
    true
  );

  assert.equal(detectSuspiciousListingDescription('Clean self contain near School Gate with prepaid meter.').flagged, false);
  assert.equal(detectSuspiciousListingDescription('Pay rent to agent via https://paystack.com/pay/fake').flagged, true);

  assert.equal(
    isInspectionConfirmationEligible('2026-11-20', 'Morning: 9am–12pm', new Date('2026-11-25T10:00:00')).eligible,
    true
  );

  const mapsUrl = buildGoogleMapsDirectionsUrl({
    originLat: 5.8266,
    originLng: 7.3958,
    destLat: 5.8256,
    destLng: 7.3948,
    travelMode: 'walking',
  });
  assert.equal(mapsUrl.includes('https://www.google.com/maps/dir/'), true);

  const wa = buildAgentWhatsAppLink({
    phone: '08034128890',
    studentName: 'Chinedu Okafor',
    lodgeTitle: 'Unity Executive Lodge',
    bookingReference: 'ABSU-LS-20261118-0001',
    inspectionDate: '2026-11-25',
    inspectionTime: 'Morning: 9am–12pm',
  });
  assert.equal(wa.startsWith('https://wa.me/2348034128890?text='), true);

  assert.equal(
    validateInspectionContact({
      fullName: 'Chinedu Okafor',
      phoneNumber: '+2348034128890',
      whatsappOrAltPhone: '+2348034128890',
      preferredTimeSlot: 'Morning: 9am–12pm',
    }).valid,
    true
  );

  // Also test backward-compatible commission calculation
  const compat = calculateFinancialBreakdown(nairaToKobo(200000), nairaToKobo(20000), DEFAULT_PLATFORM_SETTINGS);
  assert.equal(compat.agentEarningsKobo, 800000);

  const csv = generateFinancialCsv(SEED_BOOKINGS);
  assert.equal(csv.includes('Booking Reference'), true);
});

test('resolves linked booking, lodge, and unread counts for clickable notifications', () => {
  const unreadForStudent = getUnreadNotificationsCount(SEED_NOTIFICATIONS, 'demo_stu_chinedu');
  assert.equal(unreadForStudent >= 1, true);

  const bookingNotif = SEED_NOTIFICATIONS.find((n) => n.relatedBookingRef);
  assert.ok(bookingNotif);

  const details = resolveNotificationDetails(bookingNotif, {
    bookings: SEED_BOOKINGS,
    properties: SEED_PROPERTIES,
    disputes: [],
  });

  assert.equal(details.booking?.bookingReference, bookingNotif.relatedBookingRef);
  assert.equal(details.property?.propertyId, bookingNotif.relatedPropertyId);
});
