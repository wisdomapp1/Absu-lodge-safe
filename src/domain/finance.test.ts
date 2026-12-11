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
import type {
  BookingRecord,
  LandlordConfirmationTokenRecord,
  NotificationItem,
  PaymentEventLog,
  PropertyListing,
} from './types.ts';

test('calculates exact 10% Agent Fee (40/35/25) + ₦3,000 Inspection Fee for ₦150,000 room', () => {
  const yearlyRent = nairaToKobo(150000); // 15,000,000 kobo
  const breakdown = calculateDirectBookingBreakdown(yearlyRent, DEFAULT_PLATFORM_SETTINGS);

  assert.equal(breakdown.yearlyRentKobo, 15000000); // Paid DIRECT to verified landlord bank account
  assert.equal(breakdown.agentCommissionKobo, 1500000); // ₦15,000 (10% Agent Fee)
  assert.equal(breakdown.inspectionFeeKobo, 0); // Optional add-on default ₦0
  assert.equal(breakdown.infrastructureFeeKobo, DEFAULT_INFRASTRUCTURE_FEE_KOBO); // ₦3,000 Inspection Fee
  assert.equal(breakdown.totalBookingFeeKobo, 1800000); // ₦18,000 total online
  assert.equal(breakdown.totalPayableKobo, 1800000);

  // Split applied strictly to 10% Agent Fee (₦15,000): 40% / 35% / 25%
  assert.equal(breakdown.agentEarningsKobo, 600000); // ₦6,000 (40%)
  assert.equal(breakdown.sugAllocationKobo, 525000); // ₦5,250 (35%)
  assert.equal(breakdown.platformAgentShareKobo, 375000); // ₦3,750 (25% Tech Team)
  // Plus 100% of ₦3,000 Inspection Fee to Platform Operating
  assert.equal(breakdown.platformInspectionFeeKobo, 300000); // ₦3,000
  assert.equal(breakdown.platformTotalKobo, 675000); // ₦3,750 + ₦3,000 = ₦6,750
});

test('supports Admin-configurable inspection add-on on top of 10% Agent Fee + ₦3,000 Inspection Fee', () => {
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

test('empty production financial ledger zeroes out cleanly when zero bookings exist', () => {
  const emptySummary = summarizeFinancialLedger([]);
  assert.equal(emptySummary.totalGrossBookingVolumeKobo, 0);
  assert.equal(emptySummary.totalAnnualRentDirectKobo, 0);
  assert.equal(emptySummary.totalAgentEarningsKobo, 0);
  assert.equal(emptySummary.totalSugAllocationKobo, 0);
  assert.equal(emptySummary.totalPlatformAgentShareKobo, 0);
  assert.equal(emptySummary.totalInfrastructureFeeKobo, 0);
  assert.equal(emptySummary.totalPlatformTotalKobo, 0);
  assert.equal(emptySummary.totalRefundedKobo, 0);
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
  assert.equal(validateNubanAccountNumber('1234567890').valid, true);
  assert.equal(validateNubanAccountNumber('123456789').valid, false);
  assert.equal(normalizeNigerianPhone('08030000001'), '+2348030000001');
  assert.equal(normalizeNigerianPhone('+2348030000001'), '+2348030000001');

  const activeToken: LandlordConfirmationTokenRecord = {
    token: 'tok_test_single_use',
    bookingReference: 'ABSU-LS-20261201-0001',
    propertyId: 'prop_unit_1',
    propertyTitle: 'Test Student Lodge',
    roomId: 'room_101',
    roomNumber: 'Room 101',
    expectedRentKobo: 15000000,
    amountTransferredKobo: 15000000,
    transferReference: 'NIP-TEST-001',
    transferDate: '2026-12-01',
    depositorName: 'Test Student',
    studentName: 'Test Student',
    landlordName: 'Test Landlord',
    landlordPhone: '+2348030000009',
    expiresAt: '2026-12-05T10:00:00.000Z',
    createdAt: '2026-12-01T08:00:00.000Z',
  };
  assert.equal(validateSingleUseLandlordToken(activeToken, new Date('2026-12-01T10:00:00.000Z')).valid, true);
  assert.equal(
    validateSingleUseLandlordToken({ ...activeToken, usedAt: '2026-12-01T11:00:00.000Z' }).valid,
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
  assert.equal(validateMediaUpload({ name: 'room.avif', type: 'image/avif', size: 2 * 1024 * 1024 }).valid, true);
  assert.equal(validateMediaUpload({ name: 'tour.mp4', type: 'video/mp4', size: 10 * 1024 * 1024 }).valid, true);
  assert.equal(validateMediaUpload({ name: 'malware.exe', type: 'application/octet-stream', size: 100 }).valid, false);

  assert.equal(validateLodgeMediaRequirements([{ type: 'image', category: 'exterior' }, { type: 'image', category: 'room' }]).valid, false);
  assert.equal(
    validateLodgeMediaRequirements([
      { type: 'image', category: 'exterior' },
      { type: 'image', category: 'room' },
      { type: 'image', category: 'room' },
      { type: 'video', category: 'room' },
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
    phone: '08030000001',
    studentName: 'Test Student',
    lodgeTitle: 'Test Campus Lodge',
    bookingReference: 'ABSU-LS-20261118-0001',
    inspectionDate: '2026-11-25',
    inspectionTime: 'Morning: 9am–12pm',
  });
  assert.equal(wa.startsWith('https://wa.me/2348030000001?text='), true);

  assert.equal(
    validateInspectionContact({
      fullName: 'Test Student',
      phoneNumber: '+2348030000001',
      whatsappOrAltPhone: '+2348030000001',
      preferredTimeSlot: 'Morning: 9am–12pm',
    }).valid,
    true
  );

  const compat = calculateFinancialBreakdown(nairaToKobo(200000), nairaToKobo(20000), DEFAULT_PLATFORM_SETTINGS);
  assert.equal(compat.agentEarningsKobo, 800000);

  const sampleBreakdown = calculateDirectBookingBreakdown(nairaToKobo(150000), DEFAULT_PLATFORM_SETTINGS);
  const sampleBooking: BookingRecord = {
    bookingId: 'bk_csv_1',
    bookingReference: 'ABSU-LS-20261201-0001',
    studentUid: 'stu_1',
    studentName: 'Test Student',
    studentMatric: 'TEST/001',
    agentUid: 'agt_1',
    agentName: 'Test Agent',
    propertyId: 'prop_1',
    propertyTitle: 'Test Lodge',
    roomNumber: 'Room 101',
    propertyCoverUrl: '',
    locationArea: 'School Gate',
    breakdown: sampleBreakdown,
    status: 'Awaiting Direct Rent Transfer',
    paymentStatus: 'Held',
    paymentHoldStatus: 'held',
    inspectionStatus: 'Optional / Not Requested',
    inspectionDate: '2026-12-01',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };
  const csv = generateFinancialCsv([sampleBooking]);
  assert.equal(csv.includes('Booking Reference'), true);
  assert.equal(csv.includes('10% Agent Fee Paid on Platform (NGN)'), true);
  assert.equal(csv.includes('Inspection Fee 100% Platform (NGN)'), true);
});

test('resolves linked booking, lodge, and unread counts for clickable notifications', () => {
  const breakdown = calculateDirectBookingBreakdown(nairaToKobo(150000), DEFAULT_PLATFORM_SETTINGS);
  const sampleBooking: BookingRecord = {
    bookingId: 'bk_notif_1',
    bookingReference: 'ABSU-LS-20261201-0002',
    studentUid: 'stu_notif_1',
    studentName: 'Test Student',
    studentMatric: 'TEST/002',
    agentUid: 'agt_notif_1',
    agentName: 'Test Agent',
    propertyId: 'prop_notif_1',
    propertyTitle: 'Test Student Lodge',
    roomNumber: 'Room 101',
    propertyCoverUrl: '',
    locationArea: 'School Gate',
    breakdown,
    status: 'Awaiting Direct Rent Transfer',
    paymentStatus: 'Held',
    paymentHoldStatus: 'held',
    inspectionStatus: 'Optional / Not Requested',
    inspectionDate: '2026-12-01',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };
  const sampleProp: PropertyListing = {
    propertyId: 'prop_notif_1',
    agentUid: 'agt_notif_1',
    agentId: 'agt_id_1',
    agentName: 'Test Agent',
    title: 'Test Student Lodge',
    category: 'Self Contain',
    locationArea: 'School Gate',
    preciseAddress: 'Uturu',
    coordinates: { lat: 5.8266, lng: 7.3958 },
    yearlyRentKobo: 15000000,
    agentCommissionKobo: 1500000,
    inspectionFeeKobo: 0,
    availableRooms: 1,
    rooms: [],
    availabilityStatus: 'Available',
    lodgeStatus: 'Approved',
    verificationStatus: 'SUG Verified',
    featured: false,
    coverImageUrl: '',
    media: [],
    roadMedia: [],
    description: 'Clean test lodge',
    amenities: [],
    landlordName: 'Test Landlord',
    landlordPhone: '+2348030000009',
    caretakerName: 'Test Caretaker',
    caretakerPhone: '+2348030000008',
    landlordAuthorizationDoc: 'auth.pdf',
    lastConfirmedAt: '2026-12-01T10:00:00.000Z',
    createdAt: '2026-12-01T10:00:00.000Z',
  };
  const sampleNotifs: NotificationItem[] = [
    {
      notificationId: 'n_1',
      recipientUid: 'stu_notif_1',
      recipientRole: 'student',
      title: 'Platform Charges Paid',
      message: 'Landlord bank account unlocked.',
      channel: 'in_app',
      relatedBookingRef: 'ABSU-LS-20261201-0002',
      relatedPropertyId: 'prop_notif_1',
      category: 'booking',
      read: false,
      createdAt: '2026-12-01T10:05:00.000Z',
    },
  ];

  assert.equal(getUnreadNotificationsCount(sampleNotifs, 'stu_notif_1'), 1);

  const details = resolveNotificationDetails(sampleNotifs[0], {
    bookings: [sampleBooking],
    properties: [sampleProp],
    disputes: [],
  });

  assert.equal(details.booking?.bookingReference, 'ABSU-LS-20261201-0002');
  assert.equal(details.property?.propertyId, 'prop_notif_1');
});
