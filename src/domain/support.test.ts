import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPORT_WELCOME_MESSAGE,
  buildVerifiedPlatformPolicyBrief,
  canViewerAccessTicket,
  canViewerManageTicket,
  countUnreadSupportForViewer,
  filterVisibleTicketMessages,
  formatTicketEscalationMessage,
  resolveQueueAndPriority,
  sanitizeUserContextForAi,
} from './support';
import type {
  BookingRecord,
  SupportMessage,
  SupportTicket,
  UserProfile,
} from './types';

test('exact welcome and escalation messages match required copy', () => {
  assert.equal(
    SUPPORT_WELCOME_MESSAGE,
    "Hello! Welcome to ABSU LodgeSafe Customer Care. I'm your AI assistant. I can help you with bookings, payments, lodge listings, account questions and other ABSU LodgeSafe services. How can I help you today?"
  );

  assert.equal(
    formatTicketEscalationMessage('SUP-20261204-1042'),
    "I'm unable to resolve this issue automatically, so I've forwarded your question to our Customer Support Team for human assistance. Your support reference is SUP-20261204-1042. Please wait for feedback. You can return here to check the status of your request."
  );
});

test('verified platform brief enforces role-scoped split isolation and accurate fees', () => {
  const guestBrief = buildVerifiedPlatformPolicyBrief(undefined, 'guest');
  assert.match(guestBrief, /10% Agent Fee/);
  assert.match(guestBrief, /₦3,000 Inspection Fee/);
  assert.doesNotMatch(guestBrief, /40%|35%|25%/);
  assert.match(guestBrief, /Annual rent is NEVER paid to ABSU LodgeSafe or any agent/i);

  const studentBrief = buildVerifiedPlatformPolicyBrief(undefined, 'student');
  assert.doesNotMatch(studentBrief, /40%|35%|25%/);

  const agentBrief = buildVerifiedPlatformPolicyBrief(undefined, 'agent');
  assert.match(agentBrief, /10% Agent Fee/);
  assert.match(agentBrief, /40% Verified Agent, 35% ABSU SUG Treasury, 25% Technical Team/);
  assert.match(agentBrief, /₦3,000 Inspection Fee/);
});

test('sanitizeUserContextForAi redacts landlord bank NUBAN and enforces cross-user isolation', () => {
  const studentA: UserProfile = {
    uid: 'stu_a',
    fullName: 'Adaeze Student',
    email: 'ada@absu.edu.ng',
    phone: '+2348011111111',
    role: 'student',
    createdAt: '2026-12-01T00:00:00Z',
  };

  const sampleBookings: BookingRecord[] = [
    {
      bookingId: 'bk_a',
      bookingReference: 'ABSU-LS-20261204-0001',
      studentUid: 'stu_a',
      studentName: 'Adaeze Student',
      studentMatric: '2023/111',
      agentUid: 'agt_1',
      agentName: 'Agent One',
      propertyId: 'prop_1',
      propertyTitle: 'Victory Lodge',
      propertyCoverUrl: '',
      locationArea: 'Uturu',
      breakdown: {
        yearlyRentKobo: 15000000,
        agentCommissionKobo: 1500000,
        inspectionFeeKobo: 0,
        infrastructureFeeKobo: 300000,
        totalBookingFeeKobo: 1800000,
        totalPayableKobo: 1800000,
        agentSharePct: 40,
        sugSharePct: 35,
        platformSharePct: 25,
        agentEarningsKobo: 600000,
        sugAllocationKobo: 525000,
        platformAgentShareKobo: 375000,
        platformInspectionFeeKobo: 300000,
        platformTotalKobo: 675000,
        processingFeeEstimateKobo: 0,
      },
      status: 'Awaiting Direct Rent Transfer',
      paymentStatus: 'Held',
      paymentHoldStatus: 'held',
      inspectionStatus: 'Optional / Not Requested',
      inspectionDate: '2026-12-04',
      landlordBankUnlocked: {
        bankName: 'First Bank',
        accountName: 'Chief Landlord',
        accountNumber: '3099887766',
        landlordName: 'Chief Landlord',
        expectedRentKobo: 15000000,
        unlockedAt: '2026-12-04T00:00:00Z',
      },
      createdAt: '2026-12-04T00:00:00Z',
      updatedAt: '2026-12-04T00:00:00Z',
    },
    {
      bookingId: 'bk_b',
      bookingReference: 'ABSU-LS-20261204-9999',
      studentUid: 'stu_b',
      studentName: 'Other Secret Student',
      studentMatric: '2023/999',
      agentUid: 'agt_1',
      agentName: 'Agent One',
      propertyId: 'prop_2',
      propertyTitle: 'Secret Lodge',
      propertyCoverUrl: '',
      locationArea: 'Back Gate',
      breakdown: {
        yearlyRentKobo: 20000000,
        agentCommissionKobo: 2000000,
        inspectionFeeKobo: 0,
        infrastructureFeeKobo: 300000,
        totalBookingFeeKobo: 2300000,
        totalPayableKobo: 2300000,
        agentSharePct: 40,
        sugSharePct: 35,
        platformSharePct: 25,
        agentEarningsKobo: 800000,
        sugAllocationKobo: 700000,
        platformAgentShareKobo: 500000,
        platformInspectionFeeKobo: 300000,
        platformTotalKobo: 800000,
        processingFeeEstimateKobo: 0,
      },
      status: 'Confirmed',
      paymentStatus: 'Held',
      paymentHoldStatus: 'held',
      inspectionStatus: 'Optional / Not Requested',
      inspectionDate: '2026-12-04',
      createdAt: '2026-12-04T00:00:00Z',
      updatedAt: '2026-12-04T00:00:00Z',
    },
  ];

  const ctx = sanitizeUserContextForAi({
    currentUser: studentA,
    bookings: sampleBookings,
    disputes: [],
    transactions: [],
    properties: [],
    unreadNotificationsCount: 1,
  });

  assert.equal(ctx.roleScope, 'student');
  assert.ok(ctx.summaryText.includes('ABSU-LS-20261204-0001'));
  assert.ok(!ctx.summaryText.includes('ABSU-LS-20261204-9999'));
  assert.ok(!ctx.summaryText.includes('Other Secret Student'));
  assert.ok(!ctx.summaryText.includes('3099887766'));
});

test('support queue routing assigns SUG governance to sug_support and fraud/payment to tech_support Critical/High', () => {
  const fraudTicket = resolveQueueAndPriority({
    question: 'My Paystack payment was debited but room is now unavailable after paying!',
    userRole: 'student',
  });
  assert.equal(fraudTicket.assignedQueue, 'tech_support');
  assert.equal(fraudTicket.priority, 'Critical');

  const sugTicket = resolveQueueAndPriority({
    category: 'SUG Governance & Approvals',
    question: 'Need SUG President approval confirmation for lodge #12',
    userRole: 'sug_admin',
  });
  assert.equal(sugTicket.assignedQueue, 'sug_support');
});

test('internal staff notes are strictly stripped for students, agents, and cross-queue SUG admins', () => {
  const techTicket: SupportTicket = {
    ticketId: 't_1',
    ticketNumber: 'SUP-20261204-0001',
    userId: 'stu_1',
    userName: 'Student One',
    userEmail: 's1@absu.edu.ng',
    userRole: 'student',
    subject: 'Payment mismatch',
    originalQuestion: 'Paystack charged twice',
    aiConversationSummary: 'Escalated',
    category: 'Payments & Verification',
    priority: 'Critical',
    status: 'In Progress',
    assignedQueue: 'tech_support',
    unreadByUser: true,
    unreadByStaff: false,
    createdAt: '2026-12-04T00:00:00Z',
    updatedAt: '2026-12-04T00:00:00Z',
  };

  const sugTicket: SupportTicket = {
    ...techTicket,
    ticketId: 't_2',
    ticketNumber: 'SUP-20261204-0002',
    userId: 'sug_1',
    userRole: 'sug_admin',
    assignedQueue: 'sug_support',
  };

  const messages: SupportMessage[] = [
    {
      messageId: 'm1',
      ticketId: 't_1',
      senderId: 'stu_1',
      senderName: 'Student One',
      senderRole: 'student',
      senderType: 'user',
      body: 'Help with charge',
      isInternal: false,
      createdAt: '2026-12-04T00:00:00Z',
    },
    {
      messageId: 'm2',
      ticketId: 't_1',
      senderId: 'tech_1',
      senderName: 'Lead Tech',
      senderRole: 'tech_admin',
      senderType: 'tech_admin',
      body: 'INTERNAL: Checking Paystack webhook idempotency log',
      isInternal: true,
      createdAt: '2026-12-04T00:01:00Z',
    },
    {
      messageId: 'm3',
      ticketId: 't_1',
      senderId: 'tech_1',
      senderName: 'Lead Tech',
      senderRole: 'tech_admin',
      senderType: 'tech_admin',
      body: 'We are verifying your Paystack reference now.',
      isInternal: false,
      createdAt: '2026-12-04T00:02:00Z',
    },
  ];

  // Student sees only public messages
  const studentVisible = filterVisibleTicketMessages(messages, techTicket, 'student', 'stu_1');
  assert.equal(studentVisible.length, 2);
  assert.ok(studentVisible.every((m) => !m.isInternal));

  // Other student gets 0 messages
  assert.equal(filterVisibleTicketMessages(messages, techTicket, 'student', 'stu_2').length, 0);
  assert.equal(canViewerAccessTicket(techTicket, 'student', 'stu_2'), false);

  // SUG Admin cannot view or manage tech_support tickets
  assert.equal(canViewerAccessTicket(techTicket, 'sug_admin', 'sug_1'), false);
  assert.equal(canViewerManageTicket(techTicket, 'sug_admin'), false);

  // SUG Admin CAN view and manage sug_support tickets
  assert.equal(canViewerAccessTicket(sugTicket, 'sug_admin', 'sug_2'), true);
  assert.equal(canViewerManageTicket(sugTicket, 'sug_admin'), true);

  // Tech Admin views all tickets & internal notes
  assert.equal(canViewerAccessTicket(techTicket, 'tech_admin', 'tech_1'), true);
  assert.equal(filterVisibleTicketMessages(messages, techTicket, 'tech_admin', 'tech_1').length, 3);
  assert.equal(countUnreadSupportForViewer([techTicket, sugTicket], 'tech_admin', 'tech_1'), 0);
  assert.equal(countUnreadSupportForViewer([techTicket, sugTicket], 'student', 'stu_1'), 1);
});
