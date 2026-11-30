export interface PolicyDocument {
  id: string;
  title: string;
  category: 'Legal & Compliance' | 'Operational Policy' | 'Governance & Handover';
  effectiveDate: string;
  approvalStatus: string;
  summary: string;
  clauses: string[];
}

export const POLICY_DOCUMENTS: PolicyDocument[] = [
  {
    id: 'terms',
    title: 'Terms and Conditions — Direct Online Booking Marketplace',
    category: 'Legal & Compliance',
    effectiveDate: '2026-11-30',
    approvalStatus: 'SUG & Super Admin Active Policy',
    summary:
      'Governs direct online room reservations, verified landlord bank payouts, and marketplace conduct across ABSU Uturu.',
    clauses: [
      'ABSU Lodge operates exclusively as an SUG-supervised direct student accommodation marketplace for Abia State University, Uturu.',
      'Physical inspection is OPTIONAL—students may book, reserve specific rooms, pay platform charges, and pay rent directly to verified landlords remotely from their phones.',
      'Annual rent is NEVER collected by ABSU Lodge or any agent. Verified Landlord Bank Details unlock immediately after Platform Charges are paid online.',
      'Platform Charges payable online consist strictly of the 10% Agent Commission + Admin-configured Infrastructure Fee (default ₦3,000) + optional Inspection Fee.',
    ],
  },
  {
    id: 'privacy',
    title: 'Privacy Policy & Bank Detail Protection',
    category: 'Legal & Compliance',
    effectiveDate: '2026-11-30',
    approvalStatus: 'Active Standard',
    summary:
      'Protects student records, agent NIN documents, and gates verified landlord bank account details behind verified platform charge payment.',
    clauses: [
      'Student phone numbers, WhatsApp numbers, and matriculation records are protected by Supabase RLS and never exposed publicly.',
      'Landlord bank account details (bank name, 10-digit NUBAN, account name) are masked publicly and revealed ONLY to the student who paid Platform Charges for a locked room.',
      'Landlords do not require website accounts; sensitive bank account edits require Admin review via the Bank Change Approval Queue.',
    ],
  },
  {
    id: 'student-agreement',
    title: 'Student Direct Booking, 30-Min Lock & Refund Agreement',
    category: 'Legal & Compliance',
    effectiveDate: '2026-11-30',
    approvalStatus: 'Mandatory Pre-Payment Agreement',
    summary:
      'Explains atomic 30-minute room reservation locks, direct landlord rent transfers, and student fraud refund rights.',
    clauses: [
      'Selecting an available room and initiating checkout places an atomic 30-minute reservation lock preventing double booking by another student.',
      'Once Platform Charges clear via Paystack, Verified Landlord Bank Details unlock immediately so you transfer Annual Rent directly to the landlord and submit your transfer reference.',
      'Submitting your transfer proof freezes your room lock in Rent Payment Verification while the landlord confirms via their single-use verification link (or Admin fallback).',
      'If misrepresentation or landlord non-authorization occurs, students may file a refund dispute within the 48-hour platform protection hold for full reimbursement of Platform Charges.',
    ],
  },
  {
    id: 'agent-agreement',
    title: 'Agent Agreement, Landlord Registration & 40/35/25 Commission Split',
    category: 'Legal & Compliance',
    effectiveDate: '2026-11-30',
    approvalStatus: 'Active Standard',
    summary:
      'Governs landlord onboarding by verified agents, room inventory accuracy, Google Maps entrance pinning, and commission settlement.',
    clauses: [
      'Landlords do NOT need website accounts. Verified Agents register landlords with consent documentation and 10-digit NUBAN bank details, pin exact lodge entrances on Google Maps, and maintain room-level availability.',
      'The 10% Agent Commission is split in exact integer kobo: 40% to the Verified Agent, 35% to ABSU SUG Treasury, and 25% to the Technical Team.',
      'The fixed Platform Infrastructure Fee (default ₦3,000) goes 100% to the Platform Infrastructure & Operating account.',
      'Agents must never collect rent directly from students or include off-platform payment links in descriptions.',
    ],
  },
  {
    id: 'conditional-settlement',
    title: '48-Hour Protection Hold & Direct Rent Verification Workflow',
    category: 'Operational Policy',
    effectiveDate: '2026-11-30',
    approvalStatus: 'Active Automated Workflow',
    summary:
      'Controls atomic room locks, Paystack platform charge holds, single-use landlord confirmation links, and automated commission ledgering.',
    clauses: [
      'When a student pays Platform Charges online, funds enter a 48-hour hold window (`split_at = paid_at + 48 hours`) and 4 beneficiary allocation entries are logged.',
      'When the landlord confirms receipt via their single-use tokenized link (or Admin fallback), the room status moves permanently from Reserved to Occupied and the booking becomes Confirmed.',
      'Refunded transactions automatically zero out Agent (40%), SUG (35%), Tech Team (25%), and Infrastructure allocations.',
    ],
  },
  {
    id: 'handover-charter',
    title: 'SUG Ownership, Succession & Super Admin Governance',
    category: 'Governance & Handover',
    effectiveDate: '2026-11-30',
    approvalStatus: 'Institutional Governance Instrument',
    summary:
      'Separates SUG accommodation oversight from Super Admin infrastructure, Paystack keys, landlord bank-change approvals, and settlement execution.',
    clauses: [
      'SUG Administrators approve/reject lodges, inspect Google Maps pins and road media, monitor bookings & 35% SUG treasury share, and review student complaints.',
      'The Super Admin oversees Agent KYC, Landlord Bank Change Request approvals, Direct Rent verification fallback, beneficiary account configuration, ABSU Main Gate map origin settings, Paystack refunds, and backups.',
    ],
  },
];
