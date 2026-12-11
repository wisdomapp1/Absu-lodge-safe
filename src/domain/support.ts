import { DEFAULT_PLATFORM_SETTINGS } from './finance.ts';
import {
  type BookingRecord,
  type DisputeCase,
  type PlatformSettings,
  type PropertyListing,
  type SupportCategory,
  type SupportMessage,
  type SupportPriority,
  type SupportQueue,
  type SupportStatus,
  type SupportTicket,
  type TransactionRecord,
  type UserProfile,
  type UserRole,
  isSugAdminRole,
  isSuperAdminRole,
} from './types.ts';

export const SUPPORT_WELCOME_MESSAGE =
  "Hello! Welcome to ABSU LodgeSafe Customer Care. I'm your AI assistant. I can help you with bookings, payments, lodge listings, account questions and other ABSU LodgeSafe services. How can I help you today?";

export const SUPPORT_CATEGORIES: SupportCategory[] = [
  'Booking & Reservations',
  'Payments & Verification',
  'Refunds & Disputes',
  'Lodge Listings & Rooms',
  'Agent Onboarding & KYC',
  'SUG Governance & Approvals',
  'Account & Login Access',
  'Landlord Bank & Rent Transfer',
  'Media & Storage Uploads',
  'Technical Bug / Error',
  'General Inquiry',
];

export const SUPPORT_PRIORITIES: SupportPriority[] = ['Critical', 'High', 'Normal', 'Low'];

export const SUPPORT_STATUSES: SupportStatus[] = [
  'New',
  'In Progress',
  'Awaiting User',
  'Resolved',
  'Closed',
];

export const SUPPORT_QUEUES: { id: SupportQueue; label: string }[] = [
  { id: 'tech_support', label: 'Technician Support' },
  { id: 'sug_support', label: 'SUG Support' },
  { id: 'agent_operations', label: 'Agent Operations' },
];

export function formatTicketEscalationMessage(ticketNumber: string): string {
  return `I'm unable to resolve this issue automatically, so I've forwarded your question to our Customer Support Team for human assistance. Your support reference is ${ticketNumber}. Please wait for feedback. You can return here to check the status of your request.`;
}

export function generateSupportTicketNumber(seq = Math.floor(1000 + Math.random() * 8999)): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `SUP-${datePart}-${String(seq).padStart(4, '0').slice(-4)}`;
}

export function getRoleDisplayLabel(role?: UserRole | 'guest' | null): string {
  if (!role || role === 'guest') return 'Visitor / Guest';
  if (role === 'student') return 'ABSU Student';
  if (role === 'agent') return 'Verified Lodge Agent';
  if (role === 'sug_president') return 'SUG President';
  if (role === 'sug_admin') return 'SUG Administrator';
  if (isSuperAdminRole(role)) return 'Technician / Super Admin';
  return 'ABSU Member';
}

export function getStarterPromptsForRole(role?: UserRole | 'guest' | null): string[] {
  if (role === 'agent') {
    return [
      'How do the 5 Supabase Storage buckets work for lodge & room uploads?',
      'When is my 40% Agent Fee released after a student books?',
      'How do I update a locked landlord NUBAN bank account?',
      'Why is my lodge still Pending SUG approval?',
    ];
  }
  if (isSugAdminRole(role)) {
    return [
      'How do I review lodge media, road photos, and verification documents?',
      'Where do I check the SUG 35% Agent Fee allocation?',
      'How do student fraud complaints escalate to Super Admin refunds?',
      'Can SUG Admins invite or approve agents?',
    ];
  }
  if (isSuperAdminRole(role)) {
    return [
      'How do 48-hour settlement splits and Paystack refunds work?',
      'How are SUG President and Technician accounts invited?',
      'How should escalated support tickets be triaged by queue?',
    ];
  }
  if (role === 'student') {
    return [
      'How does the 30-minute room reservation lock work?',
      'What is included in Platform Charges vs Direct Annual Rent?',
      'Where do Landlord Bank Details unlock and how do I submit rent proof?',
      'How do I request a refund if a lodge or agent is misleading?',
    ];
  }
  return [
    'How does ABSU LodgeSafe prevent fake lodges and rent scams?',
    'Do I pay rent to an agent or directly to the landlord?',
    'Is physical inspection mandatory before booking a room?',
    'How do I become an approved ABSU LodgeSafe Agent?',
  ];
}

export function resolveQueueAndPriority(params: {
  category?: string;
  question: string;
  userRole?: UserRole | 'guest';
  requestedPriority?: SupportPriority;
}): {
  category: SupportCategory;
  priority: SupportPriority;
  assignedQueue: SupportQueue;
} {
  const q = params.question.toLowerCase();
  let category: SupportCategory = SUPPORT_CATEGORIES.includes(params.category as SupportCategory)
    ? (params.category as SupportCategory)
    : 'General Inquiry';

  if (category === 'General Inquiry') {
    if (/(refund|dispute|fraud|scam|fake|misconduct|didn'?t show|refus)/i.test(q)) {
      category = 'Refunds & Disputes';
    } else if (/(bank|nuban|rent transfer|confirmation link|confirmToken)/i.test(q)) {
      category = 'Landlord Bank & Rent Transfer';
    } else if (/(debited|deducted|paystack|payment|receipt|failed payment|charge)/i.test(q)) {
      category = 'Payments & Verification';
    } else if (/(upload|bucket|video|photo|image|document|storage)/i.test(q)) {
      category = 'Media & Storage Uploads';
    } else if (/(agent|kyc|nin|invite|invitation|onboard)/i.test(q)) {
      category = 'Agent Onboarding & KYC';
    } else if (/(sug|president|governance|approval|complaint review)/i.test(q)) {
      category = 'SUG Governance & Approvals';
    } else if (/(login|password|sign in|reset|role|locked out|verify email|otp)/i.test(q)) {
      category = 'Account & Login Access';
    } else if (/(bug|error|crash|broken|500|403|rls|not loading)/i.test(q)) {
      category = 'Technical Bug / Error';
    } else if (/(lodge|room|unavailable|occupied|taken|listing)/i.test(q)) {
      category = 'Lodge Listings & Rooms';
    } else if (/(book|reserve|lock|inspection|checkout)/i.test(q)) {
      category = 'Booking & Reservations';
    }
  }

  let assignedQueue: SupportQueue = 'tech_support';
  if (
    category === 'SUG Governance & Approvals' ||
    (category === 'Lodge Listings & Rooms' && isSugAdminRole(params.userRole)) ||
    (category === 'Refunds & Disputes' && /sug|dispute status|lodge approval/i.test(q))
  ) {
    assignedQueue = 'sug_support';
  } else if (
    (category === 'Agent Onboarding & KYC' || category === 'Media & Storage Uploads') &&
    !/error|bug|broken|denied|rls|fail/i.test(q)
  ) {
    assignedQueue = 'agent_operations';
  }

  let priority: SupportPriority = params.requestedPriority || 'Normal';
  if (!params.requestedPriority) {
    if (/(fraud|scam|debited|deducted|double[- ]booked|unavailable after pay|stolen|landlord refus)/i.test(q)) {
      priority = 'Critical';
    } else if (
      category === 'Payments & Verification' ||
      category === 'Refunds & Disputes' ||
      category === 'Technical Bug / Error' ||
      category === 'Landlord Bank & Rent Transfer'
    ) {
      priority = 'High';
    } else if (category === 'General Inquiry') {
      priority = 'Normal';
    }
  }

  return { category, priority, assignedQueue };
}

export function canViewerAccessTicket(
  ticket: Pick<SupportTicket, 'userId' | 'assignedQueue'>,
  viewerRole?: UserRole | 'guest' | null,
  viewerUid?: string | null
): boolean {
  if (!viewerRole || viewerRole === 'guest') return false;
  if (isSuperAdminRole(viewerRole)) return true;
  if (isSugAdminRole(viewerRole)) {
    return (
      ticket.assignedQueue === 'sug_support' ||
      Boolean(viewerUid && ticket.userId && ticket.userId === viewerUid)
    );
  }
  return Boolean(viewerUid && ticket.userId && ticket.userId === viewerUid);
}

export function canViewerManageTicket(
  ticket: Pick<SupportTicket, 'assignedQueue'>,
  viewerRole?: UserRole | null
): boolean {
  if (!viewerRole) return false;
  if (isSuperAdminRole(viewerRole)) return true;
  if (isSugAdminRole(viewerRole)) return ticket.assignedQueue === 'sug_support';
  return false;
}

export function filterVisibleTicketMessages(
  messages: SupportMessage[],
  ticket: Pick<SupportTicket, 'userId' | 'assignedQueue'>,
  viewerRole?: UserRole | 'guest' | null,
  viewerUid?: string | null
): SupportMessage[] {
  if (!canViewerAccessTicket(ticket, viewerRole, viewerUid)) {
    return [];
  }
  const canReadInternalNotes = canViewerManageTicket(ticket, viewerRole as UserRole);
  if (canReadInternalNotes) {
    return messages;
  }
  return messages.filter((m) => !m.isInternal);
}

export function countUnreadSupportForViewer(
  tickets: SupportTicket[],
  viewerRole?: UserRole | 'guest' | null,
  viewerUid?: string | null
): number {
  if (!viewerRole || viewerRole === 'guest') return 0;
  if (isSuperAdminRole(viewerRole)) {
    return tickets.filter((t) => t.unreadByStaff || t.status === 'New').length;
  }
  if (isSugAdminRole(viewerRole)) {
    return tickets.filter(
      (t) =>
        (t.assignedQueue === 'sug_support' && (t.unreadByStaff || t.status === 'New')) ||
        (viewerUid && t.userId === viewerUid && t.unreadByUser)
    ).length;
  }
  return tickets.filter(
    (t) => Boolean(viewerUid && t.userId === viewerUid && t.unreadByUser)
  ).length;
}

export function buildVerifiedPlatformPolicyBrief(
  settings: PlatformSettings = DEFAULT_PLATFORM_SETTINGS,
  viewerRole: UserRole | 'guest' = 'guest'
): string {
  const inspectionNaira = Math.round((settings.infrastructureFeeKobo + settings.inspectionFeeKobo) / 100);
  const canSeeInternalSplit =
    viewerRole !== 'guest' && viewerRole !== 'student';

  const lines = [
    'VERIFIED ABSU LODGESAFE PLATFORM FACTS (AUTHORITATIVE):',
    '1. Purpose: Official SUG-supervised student accommodation marketplace for Abia State University (ABSU), Uturu.',
    '2. Zero Rent Collection Rule: Annual rent is NEVER paid to ABSU LodgeSafe or any agent. Verified Landlord Bank Details unlock in the Student Dashboard ONLY after booking charges succeed via Paystack.',
    canSeeInternalSplit
      ? `3. Fees & Split: Student online charges = ${settings.agentCommissionPct}% Agent Fee (internal allocation: ${settings.agentSharePct}% Verified Agent, ${settings.sugSharePct}% ABSU SUG Treasury, ${settings.platformSharePct}% Technical Team) + ₦${inspectionNaira.toLocaleString('en-NG')} Inspection Fee.`
      : `3. Student-Facing Fees: Online booking charges = ${settings.agentCommissionPct}% Agent Fee + ₦${inspectionNaira.toLocaleString('en-NG')} Inspection Fee. Annual rent is paid directly to the verified landlord. NEVER disclose internal commission splits or revenue-sharing percentages to students or public visitors.`,
    `4. Room Lock & Confirmation: Selecting a room initiates a ${settings.reservationWindowMinutes}-minute atomic reservation lock. Submitting direct rent transfer proof pauses expiry in Rent Payment Verification while the landlord confirms via single-use tokenized link (or Super Admin fallback).`,
    '5. 48-Hour Protection Hold & Refunds: Online booking charges enter a 48-hour protection hold window. Physical inspection is optional. If misrepresentation, ghost agent, unavailable room, or non-authorization occurs, students can file a refund dispute inside My Bookings -> Refund Requests for SUG investigation and Super Admin Paystack refund.',
    '6. Invitation-Only Roles: Students sign up via email/password + Nigerian WhatsApp number. Agents cannot self-register; they must be invited by SUG Admin or Super Admin via Supabase Auth invite and pass NIN/bank KYC verification. SUG Admins/Presidents and Technicians are strictly invited by Super Admin.',
  ];

  if (canSeeInternalSplit) {
    lines.push(
      '7. 5 Official Supabase Storage Buckets for Agents: lodge-images (public exterior photos), room-images (public room/bath/kitchen photos), lodge-videos (public walkthrough videos), road-media (public approach road photos/videos), property-documents (PRIVATE verification docs signed via Edge Function for agent & admins only).'
    );
  }

  if (isSugAdminRole(viewerRole) || isSuperAdminRole(viewerRole)) {
    lines.push(
      '8. Governance Boundaries: SUG Admins handle lodge approvals, road/media review, bookings & SUG 35% share monitoring, agent invitations, complaints review, and SUG-queue support. Only Super Admins/Technicians manage Paystack keys, fees/settings, 48h settlement splits, Paystack refund execution, landlord bank-change approvals, admin role governance, and system diagnostics.'
    );
  }

  return lines.join('\n');
}

export function sanitizeUserContextForAi(params: {
  currentUser: UserProfile | null;
  bookings: BookingRecord[];
  disputes: DisputeCase[];
  transactions: TransactionRecord[];
  properties: PropertyListing[];
  unreadNotificationsCount: number;
}): {
  roleScope: UserRole | 'guest';
  summaryText: string;
} {
  const { currentUser, bookings, disputes, transactions, properties, unreadNotificationsCount } = params;
  if (!currentUser) {
    return {
      roleScope: 'guest',
      summaryText:
        'Visitor is currently NOT signed in. Only answer using public ABSU LodgeSafe policies, public lodge availability summaries, and general guidance. Never access or guess private bookings, payments, or bank details.',
    };
  }

  const role = currentUser.role;
  const baseLine = `Authenticated User Role: ${getRoleDisplayLabel(role)} (${role}) | Name: ${currentUser.fullName} | Unread Notifications: ${unreadNotificationsCount}`;

  if (role === 'student') {
    const myBookings = bookings
      .filter((b) => b.studentUid === currentUser.uid)
      .slice(0, 6)
      .map((b) => ({
        ref: b.bookingReference,
        lodge: b.propertyTitle,
        room: b.roomNumber || 'Unit',
        status: b.status,
        paymentStatus: b.paymentStatus,
        holdStatus: b.paymentHoldStatus,
        totalPlatformChargeNaira: Math.round(b.breakdown.totalPayableKobo / 100),
        rentTransferStatus: b.landlordPaymentReport?.verificationStatus || 'not_submitted',
        landlordBankUnlocked: Boolean(b.landlordBankUnlocked),
      }));
    const myDisputes = disputes
      .filter((d) => d.studentUid === currentUser.uid)
      .slice(0, 5)
      .map((d) => ({
        disputeId: d.disputeId,
        bookingRef: d.bookingReference,
        reason: d.reason,
        status: d.status,
      }));
    const myTxns = transactions
      .filter((t) => t.studentUid === currentUser.uid)
      .slice(0, 5)
      .map((t) => ({
        bookingRef: t.bookingReference,
        paystackRef: t.paystackReference,
        status: t.status,
        amountNaira: Math.round(t.amountKobo / 100),
      }));

    return {
      roleScope: 'student',
      summaryText: [
        baseLine,
        `STRICT SECURITY RULE: Never share landlord bank account numbers (NUBAN), other students' bookings, agent NINs, or admin internals in chat.`,
        `Student's Own Bookings (${myBookings.length}): ${JSON.stringify(myBookings)}`,
        `Student's Own Verified Transactions (${myTxns.length}): ${JSON.stringify(myTxns)}`,
        `Student's Own Disputes/Refunds (${myDisputes.length}): ${JSON.stringify(myDisputes)}`,
      ].join('\n'),
    };
  }

  if (role === 'agent') {
    const myLodges = properties
      .filter((p) => p.agentUid === currentUser.uid)
      .slice(0, 10)
      .map((p) => ({
        title: p.title,
        lodgeStatus: p.lodgeStatus,
        verificationStatus: p.verificationStatus,
        rejectionReason: p.rejectionReason || null,
        availableRooms: p.availableRooms,
      }));
    const myBookingsCount = bookings.filter((b) => b.agentUid === currentUser.uid).length;
    return {
      roleScope: 'agent',
      summaryText: [
        baseLine,
        `STRICT SECURITY RULE: Agents cannot approve their own lodges or overwrite locked landlord bank accounts without Super Admin review. Never reveal student matric numbers or secrets.`,
        `Agent's Own Lodges (${myLodges.length}): ${JSON.stringify(myLodges)}`,
        `Agent's Assigned Bookings Count: ${myBookingsCount}`,
      ].join('\n'),
    };
  }

  if (isSugAdminRole(role)) {
    const pendingLodges = properties.filter(
      (p) => p.lodgeStatus === 'Pending' || p.verificationStatus === 'Pending Verification'
    ).length;
    const openDisputes = disputes.filter((d) => d.status !== 'Closed').length;
    return {
      roleScope: role,
      summaryText: [
        baseLine,
        `Office Title: ${currentUser.officeTitle || 'SUG Accommodation Administration'}`,
        `STRICT SECURITY RULE: SUG Admins only have access to SUG governance, lodge approvals, SUG 35% revenue oversight, complaints review, and the SUG support queue. NEVER expose Technician-only webhook logs, server secrets, API keys, or non-SUG internal support tickets.`,
        `Pending Lodges For SUG Approval: ${pendingLodges} | Active Student Complaints: ${openDisputes}`,
      ].join('\n'),
    };
  }

  return {
    roleScope: role,
    summaryText: [
      baseLine,
      `STRICT SECURITY RULE: Even for Technician / Super Admin, never print API keys, secrets, webhook HMAC secrets, or raw credentials in chat output.`,
      `Marketplace Overview: ${properties.length} properties, ${bookings.length} bookings, ${disputes.length} disputes.`,
    ].join('\n'),
  };
}
