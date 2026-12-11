import {
  PolicyDocumentRecord,
  PolicyVersionRecord,
  PolicyWithVersions,
} from '../domain/policies.ts';

const INITIAL_DATE = '2026-12-09';
const INITIAL_ISO = '2026-12-09T00:00:00.000Z';

interface PolicySeedInput {
  policyId: string;
  slug: string;
  documentNumber: number;
  title: string;
  category: PolicyDocumentRecord['category'];
  summary: string;
  audienceRoles: PolicyDocumentRecord['audienceRoles'];
  governanceOwner: PolicyDocumentRecord['governanceOwner'];
  isInternalGovernance: boolean;
  containsInternalSplit: boolean;
  isMandatorySignup: boolean;
  isMandatoryOnboarding: boolean;
  isMandatoryBooking: boolean;
  isMandatoryListing: boolean;
  hasPendingDecisions: boolean;
  pendingDecisionNotes?: string;
  sections: PolicyVersionRecord['sections'];
}

const RAW_POLICY_SEEDS: PolicySeedInput[] = [
  {
    policyId: 'pol_01_terms',
    slug: 'terms-and-conditions',
    documentNumber: 1,
    title: 'Terms and Conditions of Use',
    category: 'legal_general',
    summary:
      'Governing terms for accessing and using the ABSU LodgeSafe student accommodation marketplace in Uturu, Abia State.',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'tech_admin',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: true,
    isMandatoryOnboarding: true,
    isMandatoryBooking: true,
    isMandatoryListing: false,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_1_1',
        number: '1.1',
        heading: 'Acceptance and Scope of Agreement',
        paragraphs: [
          'ABSU LodgeSafe is a student accommodation marketplace designed for students of Abia State University (ABSU), Uturu, Abia State, Nigeria, connecting verified lodge agents and landlords with prospective student tenants under ABSU Students Union Government (SUG) administrative supervision.',
          'By creating an account, accepting an invitation, browsing lodge listings, or initiating a booking transaction on ABSU LodgeSafe, you agree to be legally bound by this Terms and Conditions of Use policy together with all applicable supporting policies referenced inside the Policy Centre.',
        ],
      },
      {
        id: 'sec_1_2',
        number: '1.2',
        heading: 'Platform Role and Marketplace Boundaries',
        paragraphs: [
          'ABSU LodgeSafe operates strictly as a digital marketplace, verification facilitator, and booking protection coordinator. ABSU LodgeSafe is not a real estate developer, property owner, or landlord, and does not take legal title to any lodge listed on the platform.',
          'Tenancy relationships for annual rent exist directly between the student tenant and the verified property owner or landlord. ABSU LodgeSafe provides structured listing verification, atomic room reservation locking, online payment tracking, and a 48-hour post-booking protection hold.',
        ],
      },
      {
        id: 'sec_1_3',
        number: '1.3',
        heading: 'Eligibility and Account Types',
        paragraphs: [
          'Students must be at least 16 years old (or possess valid parental/guardian consent if below 18 under Nigerian contract rules) and must register using accurate personal details, an active email address, and a valid Nigerian WhatsApp number.',
          'Lodge Agents, SUG Administrators, SUG President, and Technical Administrators operate strictly by invitation. Unauthorized impersonation, credential sharing, or self-provisioning of privileged accounts is strictly prohibited.',
        ],
      },
      {
        id: 'sec_1_4',
        number: '1.4',
        heading: 'ABSU Student Rent Protection Rule',
        paragraphs: [
          'Annual lodge rent must NEVER be paid to ABSU LodgeSafe or handed to any agent inside or outside the platform. Verified Landlord bank account details unlock exclusively inside the Student Dashboard only after online booking charges are verified through Paystack.',
          'Any agent, caretaker, or individual demanding rent payment outside the unlocked Verified Landlord Bank Details is violating ABSU LodgeSafe rules and must be reported immediately through the in-app Support system.',
        ],
      },
      {
        id: 'sec_1_5',
        number: '1.5',
        heading: 'Applicable Law and Modifications',
        paragraphs: [
          'These Terms and Conditions are governed by the laws of the Federal Republic of Nigeria, including applicable consumer protection principles under the Federal Competition and Consumer Protection Act (FCCPA) 2018 and data rights under the Nigeria Data Protection Act (NDPA) 2023.',
          'ABSU LodgeSafe may publish updated versions of this policy from time to time. Where an update materially changes your rights or fee rules, signed-in users will be prompted to review and accept the new published version before continuing affected workflows.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_02_student_booking_payment',
    slug: 'student-booking-and-payment-policy',
    documentNumber: 2,
    title: 'Student Booking and Payment Policy',
    category: 'booking_payments',
    summary:
      'Rules governing room reservations, student-facing fees (10% Agent Fee and ₦3,000 Inspection Fee), Paystack checkout, and direct landlord rent transfers.',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'joint',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: false,
    isMandatoryOnboarding: false,
    isMandatoryBooking: true,
    isMandatoryListing: false,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_2_1',
        number: '2.1',
        heading: 'Two-Stage Payment Structure',
        paragraphs: [
          'Every lodge booking on ABSU LodgeSafe follows a strict two-stage separation designed to prevent off-platform fraud and double room allocation:',
        ],
        bullets: [
          'Stage 1 — Online Booking Charges (via Paystack): Consists of the 10% Agent Fee (calculated on the approved Annual Rent) plus the ₦3,000 Inspection Fee.',
          'Stage 2 — Annual Rent Transfer (Direct to Landlord): Paid directly by the student into the Verified Landlord Bank Account that unlocks inside the Student Dashboard after Stage 1 succeeds.',
        ],
      },
      {
        id: 'sec_2_2',
        number: '2.2',
        heading: 'Atomic 30-Minute Room Reservation Lock',
        paragraphs: [
          'When a student selects an available room and initiates checkout, ABSU LodgeSafe places an atomic 30-minute reservation hold on that specific room unit so no other student can book or double-pay for the same room during checkout.',
          'If Stage 1 payment is not completed before the 30-minute countdown expires, the lock automatically releases and the room returns to Available status.',
        ],
      },
      {
        id: 'sec_2_3',
        number: '2.3',
        heading: 'Direct Rent Transfer Proof and Landlord Confirmation',
        paragraphs: [
          'Once Stage 1 payment is verified by Paystack, the room reservation enters payment verification protection and the Verified Landlord Bank Account details become visible to the booking student.',
          'After transferring the exact Annual Rent to the landlord bank account, the student must submit their bank transfer reference, depositor name, transfer date, and receipt details in the Student Dashboard. A single-use confirmation link is issued to the verified landlord (with Technical Admin fallback verification where required).',
        ],
      },
      {
        id: 'sec_2_4',
        number: '2.4',
        heading: '48-Hour Student Protection Hold',
        paragraphs: [
          'Stage 1 online booking charges enter a mandatory 48-hour protection hold window following successful payment verification. During this window, students may report non-existent rooms, ghost agents, unauthorized listings, or material misrepresentation before settlement processing.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_03_refund_cancellation_dispute',
    slug: 'refund-cancellation-and-dispute-policy',
    documentNumber: 3,
    title: 'Refund, Cancellation and Dispute Resolution Policy',
    category: 'booking_payments',
    summary:
      'Criteria, timelines, freeze rules, SUG investigation procedures, and Paystack refund execution for disputed bookings.',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'joint',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: false,
    isMandatoryOnboarding: false,
    isMandatoryBooking: true,
    isMandatoryListing: false,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_3_1',
        number: '3.1',
        heading: 'Valid Grounds for Booking Disputes and Refunds',
        paragraphs: [
          'Students may submit a formal refund dispute inside My Bookings -> Refund Requests when a verified booking fails due to agent or listing misconduct, including:',
        ],
        bullets: [
          'Agent did not show up or could not be reached after booking confirmation.',
          'The lodge does not exist, or the agent presented a different property.',
          'The caretaker or verified landlord does not recognize or authorize the agent.',
          'The locked room was already occupied or unavailable at arrival.',
          'The property materially differs from the approved photographs, video walkthrough, or advertised rent.',
          'The agent unlawfully demanded rent payment directly or requested unauthorized extra fees.',
        ],
      },
      {
        id: 'sec_3_2',
        number: '3.2',
        heading: 'Immediate Hold Freeze Upon Dispute Filing',
        paragraphs: [
          'Filing a valid dispute within the active 48-hour protection hold window automatically freezes any pending settlement for that booking reference until the investigation reaches a formal decision.',
          'Providing false or fabricated dispute claims to evade legitimate tenancy obligations after moving in constitutes prohibited misuse and may lead to rejection of the claim and account enforcement.',
        ],
      },
      {
        id: 'sec_3_3',
        number: '3.3',
        heading: 'SUG Investigation and Paystack Refund Execution',
        paragraphs: [
          'ABSU SUG Administrators review submitted evidence, landlord records, and agent responses under SUG Complaints Review. Where the complaint is upheld, Technical Administrators execute the approved Paystack refund back to the original payment channel.',
          'Refund settlement speed after Paystack execution depends on the issuing Nigerian bank or card scheme timelines.',
        ],
      },
      {
        id: 'sec_3_4',
        number: '3.4',
        heading: 'Voluntary Cancellations and Non-Platform Rent Transfers',
        paragraphs: [
          'Where a room lock expires prior to Stage 1 payment, no fees are charged and cancellation is automatic. Once Stage 1 payment is verified and the listing matches approved representations, voluntary change-of-mind cancellations outside valid dispute grounds are generally not eligible for automatic refund.',
          'If a student transfers annual rent directly to a landlord bank account, any rent recovery disputes are addressed against the verified landlord record and evidence provided; ABSU LodgeSafe cannot unilaterally reverse third-party bank transfers not processed through Paystack.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_04_agent_code_of_conduct',
    slug: 'agent-code-of-conduct',
    documentNumber: 4,
    title: 'Agent Code of Conduct and Responsibilities',
    category: 'property_agents',
    summary:
      'Mandatory ethical standards, commission split entitlements (40% of the 10% Agent Fee), zero rent collection rule, and disciplinary sanctions for ABSU LodgeSafe Agents.',
    audienceRoles: ['agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'sug_admin',
    isInternalGovernance: false,
    containsInternalSplit: true,
    isMandatorySignup: false,
    isMandatoryOnboarding: true,
    isMandatoryBooking: false,
    isMandatoryListing: true,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_4_1',
        number: '4.1',
        heading: 'Invitation-Only Onboarding and Identity Standards',
        paragraphs: [
          'Only individuals invited by authorized ABSU SUG Administrators or Technical Administrators who complete identity verification (including valid NIN reference, bank account setup, and accurate contact numbers) may operate as ABSU LodgeSafe Agents.',
          'Agents must never transfer, sell, or share their dashboard login credentials with sub-agents or unauthorized third parties.',
        ],
      },
      {
        id: 'sec_4_2',
        number: '4.2',
        heading: 'Agent Fee Entitlement and Internal Split Schedule',
        paragraphs: [
          'For every verified booking that clears the 48-hour student protection hold without an upheld dispute, the 10% Agent Fee collected via Paystack is allocated strictly according to the approved platform revenue split:',
        ],
        bullets: [
          '40% of the 10% Agent Fee is allocated to the verified listing Agent.',
          '35% of the 10% Agent Fee is allocated to the ABSU SUG Accommodation Treasury.',
          '25% of the 10% Agent Fee is allocated to the Technical Engineering & Operations Team.',
          'The separate ₦3,000 Inspection Fee is accounted separately under platform operations and is NOT split with Agents.',
        ],
      },
      {
        id: 'sec_4_3',
        number: '4.3',
        heading: 'Confidentiality of Internal Revenue Split',
        paragraphs: [
          'Agents must never misrepresent platform fees to students or ask students to pay the Agent Fee or rent in cash or into personal bank accounts.',
          'Agents must treat internal Agent Fee revenue-sharing terms and landlord bank records confidentially and use student contact details solely to coordinate approved lodge viewings and handovers.',
        ],
      },
      {
        id: 'sec_4_4',
        number: '4.4',
        heading: 'Strict Prohibition on Rent Collection and Bank Tampering',
        paragraphs: [
          'Collecting or soliciting annual rent directly from students into an agent personal account, inflating approved rent above the SUG-approved amount, or inserting external payment links into lodge descriptions triggers immediate suspension or permanent account removal.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_05_landlord_verification_policy',
    slug: 'landlord-verification-and-listing-policy',
    documentNumber: 5,
    title: 'Landlord Verification and Property Listing Policy',
    category: 'property_agents',
    summary:
      'Rules for registering verified landlords, locking NUBAN payout accounts, submitting private authorization documents, and requesting bank changes.',
    audienceRoles: ['agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'joint',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: false,
    isMandatoryOnboarding: true,
    isMandatoryBooking: false,
    isMandatoryListing: true,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_5_1',
        number: '5.1',
        heading: 'Mandatory Landlord Verification Before Listing',
        paragraphs: [
          'Every lodge submitted for publication must link to a registered Landlord record containing the owner legal name, phone/WhatsApp contact, verified 10-digit Nigerian NUBAN bank account details, and supporting landlord authorization documentation.',
          'Private verification documents must be uploaded exclusively to the private `property-documents` storage bucket and are accessible only to the owning agent and authorized administrators via short-lived signed URLs.',
        ],
      },
      {
        id: 'sec_5_2',
        number: '5.2',
        heading: 'Bank Account Locking and Change Governance',
        paragraphs: [
          'Once a landlord bank account is verified and locked, Agents CANNOT directly edit or swap the landlord bank name, NUBAN account number, or account holder name.',
          'Any change to a locked landlord bank account requires submitting a formal Bank Change Request with documented justification for Technical Administrator review and approval.',
        ],
      },
      {
        id: 'sec_5_3',
        number: '5.3',
        heading: 'Single-Use Landlord Confirmation Tokens',
        paragraphs: [
          'After a student reports a direct bank transfer for annual rent, ABSU LodgeSafe issues an expiring, single-use confirmation link to the verified landlord so the landlord can independently confirm or dispute receipt of rent without requiring agent intervention.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_06_privacy_ndpa',
    slug: 'privacy-and-data-protection-notice',
    documentNumber: 6,
    title: 'Privacy Policy and Data Protection Notice',
    category: 'legal_general',
    summary:
      'How ABSU LodgeSafe collects, uses, secures, retains, and deletes personal data in accordance with the Nigeria Data Protection Act (NDPA) 2023.',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'tech_admin',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: true,
    isMandatoryOnboarding: true,
    isMandatoryBooking: false,
    isMandatoryListing: false,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_6_1',
        number: '6.1',
        heading: 'Data Categories Collected',
        paragraphs: [
          'ABSU LodgeSafe collects only personal information reasonably necessary to operate safe student accommodation bookings in Uturu:',
        ],
        bullets: [
          'Student Accounts: Full name, email address, Nigerian WhatsApp/phone number, optional academic metadata, booking records, and policy acceptance timestamps.',
          'Agent & Admin Accounts: Identity records, role assignments, NUBAN settlement bank information, and private KYC verification references (such as masked NIN identifiers).',
          'Payment & Transaction Metadata: Paystack payment references, transfer proofs uploaded by students, and anonymized webhook logs. Card PINs and CVVs are handled strictly by Paystack and never stored by ABSU LodgeSafe.',
        ],
      },
      {
        id: 'sec_6_2',
        number: '6.2',
        heading: 'Lawful Basis and Purpose of Processing (NDPA 2023)',
        paragraphs: [
          'Personal data is processed under Nigerian data protection principles for contract performance (facilitating room reservations, verified bookings, and landlord confirmations), fraud prevention, SUG administrative oversight, and legal compliance.',
          'Private agent verification documents (`property-documents`), unmasked NIN records, and landlord bank accounts prior to booking unlock are strictly isolated using PostgreSQL Row-Level Security (RLS).',
        ],
      },
      {
        id: 'sec_6_3',
        number: '6.3',
        heading: 'Data Retention, Permanent Account Deletion, and Audit Preservation',
        paragraphs: [
          'When an authorized Technical Administrator permanently removes an account, authentication credentials, user roles, and active profile access are permanently erased so the deleted user can no longer sign in or recover the account.',
          'However, anonymized or non-identifying operational references across completed financial bookings, transactions, disputes, policy acceptance logs, and account deletion audit records are preserved for financial accountability, fraud prevention, and statutory record-keeping.',
        ],
      },
      {
        id: 'sec_6_4',
        number: '6.4',
        heading: 'Data Subject Rights',
        paragraphs: [
          'Users have the right to request access to their stored account data, correction of inaccurate profile information, and clarity regarding policy acceptances by raising a request through the in-app Support system.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_07_inspection_verification',
    slug: 'inspection-and-verification-policy',
    documentNumber: 7,
    title: 'Inspection and Property Verification Policy',
    category: 'property_agents',
    summary:
      'Distinction between digital SUG listing verification, optional physical viewing, and the ₦3,000 Inspection Fee [Pending Admin Confirmation].',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'joint',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: false,
    isMandatoryOnboarding: false,
    isMandatoryBooking: false,
    isMandatoryListing: false,
    hasPendingDecisions: true,
    pendingDecisionNotes:
      'Exact operational scope, scheduling guarantees, and refundability specifics tied to the ₦3,000 Inspection Fee are flagged as [Pending Admin Confirmation].',
    sections: [
      {
        id: 'sec_7_1',
        number: '7.1',
        heading: 'Digital SUG Verification vs. Physical Inspection',
        paragraphs: [
          'Listings marked "SUG Verified" have passed administrative review of agent-submitted photos, walkthrough videos, approach-road media, GPS location pin relative to ABSU Main Entrance, and landlord authorization uploads prior to publication.',
          'Digital verification confirms documentation and media review at the time of approval; it does not constitute a structural engineering survey, utility supply warranty, or continuous on-site custody of the property.',
        ],
      },
      {
        id: 'sec_7_2',
        number: '7.2',
        heading: 'Optional Pre-Move-In Inspection Scheduling',
        paragraphs: [
          'Students may request an inspection slot during or after booking checkout using the in-app inspection scheduling form (Morning, Afternoon, or Evening campus meetup coordination with the verified agent).',
        ],
      },
      {
        id: 'sec_7_3',
        number: '7.3',
        heading: 'Scope of the ₦3,000 Inspection Fee [Pending Admin Confirmation]',
        paragraphs: [
          'Every online booking includes a fixed ₦3,000 Inspection Fee alongside the 10% Agent Fee.',
          '[Pending Admin Confirmation]: The exact operational boundaries between inspection logistics support, ongoing platform verification coverage, and standalone refundability rules for the ₦3,000 Inspection Fee when a student waives physical inspection are awaiting final written confirmation from ABSU LodgeSafe and SUG leadership.',
        ],
        pendingConfirmation: true,
      },
    ],
  },
  {
    policyId: 'pol_08_prohibited_activities',
    slug: 'prohibited-activities-and-enforcement-policy',
    documentNumber: 8,
    title: 'Prohibited Activities and Account Enforcement Policy',
    category: 'safety_support',
    summary:
      'Conduct strictly banned on ABSU LodgeSafe and progressive enforcement actions including listing removal, suspension, and permanent account deletion.',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'joint',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: true,
    isMandatoryOnboarding: true,
    isMandatoryBooking: false,
    isMandatoryListing: false,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_8_1',
        number: '8.1',
        heading: 'Zero-Tolerance Prohibited Conduct',
        paragraphs: [
          'All users—including students, agents, and administrators—are strictly prohibited from engaging in any of the following activities:',
        ],
        bullets: [
          'Soliciting, collecting, or transferring annual rent outside the verified direct-to-landlord flow.',
          'Uploading fabricated lodge photographs, misleading approach-road videos, or inaccurate Uturu GPS entrance pins.',
          'Impersonating ABSU SUG officials, Technical Administrators, landlords, or verified agents.',
          'Inserting external payment links (Paystack.me, Flutterwave, OPay, bank accounts) inside lodge descriptions or support messages.',
          'Submitting maliciously false disputes, chargebacks after occupying a room, or harassing students, agents, or staff.',
          'Attempting to bypass Role-Based Access Control (RBAC), Storage policies, or Row-Level Security.',
        ],
      },
      {
        id: 'sec_8_2',
        number: '8.2',
        heading: 'Enforcement Measures and Permanent Account Removal',
        paragraphs: [
          'Depending on severity, ABSU SUG Administrators and Technical Administrators may reject listings, suspend agent privileges, freeze payouts pending investigation, or trigger Permanent Account Deletion via authorized Technical Administration governance.',
          'Permanent account deletion permanently revokes login access while preserving immutable booking, financial, dispute, and audit history.',
        ],
      },
      {
        id: 'sec_8_3',
        number: '8.3',
        heading: 'Evidentiary Preservation and Administrative Review',
        paragraphs: [
          'Before any enforcement escalation is finalized, relevant payment verification logs, listing media, inspection records, and support tickets are preserved as audit evidence.',
          'Where temporary restrictions are applied rather than permanent deletion, affected users may submit supporting clarification through the in-app Support system for joint SUG and Technical review.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_09_disclaimer_liability',
    slug: 'platform-disclaimer-and-liability',
    documentNumber: 9,
    title: 'Platform Disclaimer and Limitation of Liability',
    category: 'legal_general',
    summary:
      'Clear statutory disclaimers regarding marketplace intermediation, off-platform negotiations, third-party payment networks, and liability ceilings.',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'tech_admin',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: false,
    isMandatoryOnboarding: false,
    isMandatoryBooking: false,
    isMandatoryListing: false,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_9_1',
        number: '9.1',
        heading: 'Marketplace Intermediation Disclaimer',
        paragraphs: [
          'ABSU LodgeSafe connects students with verified agents and landlords and enforces structured verification workflows, but does not own, manage, clean, insure, or guarantee the structural safety, water supply, electricity stability, or neighbourhood security of private lodges in Uturu.',
        ],
      },
      {
        id: 'sec_9_2',
        number: '9.2',
        heading: 'Exclusion of Unverified Off-Platform Transactions',
        paragraphs: [
          'ABSU LodgeSafe accepts NO responsibility or refund liability for cash payments, personal bank transfers to unverified agents, or private arrangements conducted outside the verified Paystack booking flow and the unlocked Verified Landlord Bank Details screen.',
        ],
      },
      {
        id: 'sec_9_3',
        number: '9.3',
        heading: 'Third-Party Network and Service Availability',
        paragraphs: [
          'Payment processing relies on Paystack and Nigerian banking rails, while maps and satellite imagery rely on third-party geospatial tile providers. Temporary outages, bank NIBSS delays, or satellite imagery update lags are outside ABSU LodgeSafe direct control.',
          'To the maximum extent permitted by Nigerian law, ABSU LodgeSafe aggregate liability for any verified claim arising out of a booking is limited to the Stage 1 online booking charges actually processed through the platform for that booking reference.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_10_complaints_support',
    slug: 'complaints-and-support-policy',
    documentNumber: 10,
    title: 'Complaints and Customer Support Policy',
    category: 'safety_support',
    summary:
      'Official complaint filing workflow using the in-app Human Support Ticketing drawer, SUG Secretariat escalation, and pending contact/SLA details.',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'joint',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: false,
    isMandatoryOnboarding: false,
    isMandatoryBooking: false,
    isMandatoryListing: false,
    hasPendingDecisions: true,
    pendingDecisionNotes:
      'Verified direct customer support email, official phone helpline, and guaranteed SLA response hours are marked [Pending Admin Confirmation]. Active complaints must be submitted via in-app Human Support Ticketing.',
    sections: [
      {
        id: 'sec_10_1',
        number: '10.1',
        heading: 'Primary Official Support Channels',
        paragraphs: [
          'ABSU LodgeSafe provides a role-aware Support System inside the application header and user dashboards, combining automated guidance with direct escalation to Human Support queues (SUG Support Queue and Technical Support Inbox).',
          'Students experiencing urgent booking disputes may also file structured tickets directly under Student Dashboard -> Refund Requests or Support so a tracked ticket number is generated immediately.',
        ],
      },
      {
        id: 'sec_10_2',
        number: '10.2',
        heading: 'Direct Contact Channels and Response SLAs [Pending Admin Confirmation]',
        paragraphs: [
          '[Pending Admin Confirmation]: Verified dedicated support email addresses, active phone/WhatsApp helpline numbers, and fixed numerical response-time SLAs (hours for initial response and final resolution) are currently awaiting final administrative confirmation and will be published here once ratified.',
          'Until confirmed direct phone/email channels are published, do not rely on unofficial phone numbers or unverified social handles claiming to represent ABSU LodgeSafe support.',
        ],
        pendingConfirmation: true,
      },
      {
        id: 'sec_10_3',
        number: '10.3',
        heading: 'Campus Physical Escalation Reference',
        paragraphs: [
          'For unresolved accommodation conduct disputes involving verified ABSU agents, cases flagged in the SUG Support Queue may be reviewed in coordination with the ABSU Students Union Government (SUG) Secretariat at Abia State University, Uturu.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_11_listing_approval_standards',
    slug: 'lodge-listing-and-approval-standards',
    documentNumber: 11,
    title: 'Lodge Listing and Approval Standards',
    category: 'property_agents',
    summary:
      'Required photographs, walkthrough videos, approach-road media, room-level pricing accuracy, and verified ABSU Uturu entrance mapping standards.',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'sug_admin',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: false,
    isMandatoryOnboarding: false,
    isMandatoryBooking: false,
    isMandatoryListing: true,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_11_1',
        number: '11.1',
        heading: 'Visual Evidence and Room-Unit Accuracy',
        paragraphs: [
          'Every submitted lodge must provide clear, unedited current photographs of the exterior compound and individual rooms, supported by a lodge walkthrough video and approach-road photos or video showing real access routes from Uturu axes.',
          'Each individual room unit must specify accurate room numbering, category, annual rent in Naira, and true occupancy status (Available, Reserved, Occupied, or Maintenance).',
        ],
      },
      {
        id: 'sec_11_2',
        number: '11.2',
        heading: 'Exact Entrance Pinning and Distance Calculation',
        paragraphs: [
          'Agents must pin the exact lodge entrance on the real geographical map (Satellite or Street view) without relying on approximations. Distance and walking/driving estimates displayed to students are computed from the permanent Abia State University (ABSU), Uturu Main Entrance / School Gate origin.',
        ],
      },
      {
        id: 'sec_11_3',
        number: '11.3',
        heading: 'SUG Moderation and Periodic Re-Confirmation',
        paragraphs: [
          'New or materially modified listings remain in Pending Review until inspected and approved by an authorized ABSU SUG Administrator. Listings flagged as outdated, inaccurately priced, or containing external links may be rejected or suspended immediately.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_12_booking_room_availability',
    slug: 'booking-and-room-availability-rules',
    documentNumber: 12,
    title: 'Booking and Room Availability Rules',
    category: 'booking_payments',
    summary:
      'Atomic room-level locking, expiry release mechanics, occupancy transitions, and protection against double bookings.',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'tech_admin',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: false,
    isMandatoryOnboarding: false,
    isMandatoryBooking: false,
    isMandatoryListing: false,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_12_1',
        number: '12.1',
        heading: 'Room-Level Inventory Model',
        paragraphs: [
          'Bookings on ABSU LodgeSafe apply to specific numbered rooms within a lodge rather than vague lodge-wide placeholders. Available room counts update automatically whenever a room transitions to Reserved or Occupied.',
        ],
      },
      {
        id: 'sec_12_2',
        number: '12.2',
        heading: 'Reservation Expiry and Lock Pausing',
        paragraphs: [
          'Initiating checkout grants an exclusive 30-minute reservation lock. Once Stage 1 online payment succeeds, the timer pauses under Rent Payment Verification so the room remains reserved while the student transfers Annual Rent directly to the verified landlord and awaits confirmation.',
        ],
      },
      {
        id: 'sec_12_3',
        number: '12.3',
        heading: 'Occupied Status Upon Confirmed Tenancy',
        paragraphs: [
          'Once the landlord confirms receipt of direct rent (or authorized administrators verify validated transfer proof), the room transitions permanently to Occupied for that academic cycle and cannot be reserved by another student.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_13_payment_processing_agent_fee',
    slug: 'payment-processing-and-agent-fee-policy',
    documentNumber: 13,
    title: 'Payment Processing and Agent Fee Policy',
    category: 'booking_payments',
    summary:
      'Transparent student-facing rules for the 10% Agent Fee, ₦3,000 Inspection Fee, Paystack verification, idempotent webhooks, and direct landlord rent transfer.',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'tech_admin',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: false,
    isMandatoryOnboarding: false,
    isMandatoryBooking: true,
    isMandatoryListing: false,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_13_1',
        number: '13.1',
        heading: 'Approved Student Fee Schedule',
        paragraphs: [
          'ABSU LodgeSafe presents every fee transparently before payment. For any room selected at checkout, the total payable online via Paystack equals exactly:',
        ],
        bullets: [
          'Agent Fee: 10% of the approved Annual Rent for the selected room.',
          'Inspection Fee: Fixed ₦3,000 fee per booking.',
          'Annual Rent: ₦0 collected online by ABSU LodgeSafe — transferred directly to the verified Landlord bank account after online booking charges succeed.',
        ],
      },
      {
        id: 'sec_13_2',
        number: '13.2',
        heading: 'Authoritative Server-Side Verification',
        paragraphs: [
          'Every Paystack payment reference is verified server-side via Edge Functions and idempotent webhook signature validation before landlord bank details unlock or a booking receipt is marked Held.',
        ],
      },
      {
        id: 'sec_13_3',
        number: '13.3',
        heading: 'Receipts and Payment Records',
        paragraphs: [
          'Students receive an itemized Booking Charge Receipt showing Annual Rent (direct to landlord), 10% Agent Fee, ₦3,000 Inspection Fee, Total Payable, and Paystack reference inside the Student Dashboard.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_14_sug_tech_governance',
    slug: 'sug-and-tech-governance-policy',
    documentNumber: 14,
    title: 'SUG and Technical Administration Governance Policy',
    category: 'legal_general',
    summary:
      'Internal separation of duties, 40% Agent / 35% SUG / 25% Technical Team commission governance, policy publishing rights, and permanent account deletion controls.',
    audienceRoles: ['sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'tech_admin',
    isInternalGovernance: true,
    containsInternalSplit: true,
    isMandatorySignup: false,
    isMandatoryOnboarding: true,
    isMandatoryBooking: false,
    isMandatoryListing: false,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_14_1',
        number: '14.1',
        heading: 'Strict Separation of Administrative Duties',
        paragraphs: [
          'ABSU LodgeSafe enforces strict Role-Based Access Control (RBAC) between SUG Administration (`sug_admin`, `sug_president`) and Technical Administration (`super_admin` / `tech_admin`):',
        ],
        bullets: [
          'SUG Administration manages lodge approval moderation, agent onboarding invitations, SUG notices, booking dispute investigation, and SUG queue support.',
          'Technical Administration manages Paystack keys, financial split settlements, refund execution, landlord bank-change approvals, admin role invitations, policy publishing governance, and permanent account deletion.',
        ],
      },
      {
        id: 'sec_14_2',
        number: '14.2',
        heading: 'Internal Commission Split Governance (Confidential)',
        paragraphs: [
          'Following clearance of the 48-hour student protection hold on any verified non-disputed booking, the 10% Agent Fee is distributed internally across three approved beneficiary ledgers: 40% to the Verified Agent, 35% to the ABSU SUG Accommodation Treasury, and 25% to the Technical Engineering & Operations Team. The ₦3,000 Inspection Fee remains separate.',
          'These internal allocation ratios must NEVER be surfaced on student dashboards, student downloadable receipts, public policies, or guest/student AI support replies.',
        ],
      },
      {
        id: 'sec_14_3',
        number: '14.3',
        heading: 'Policy Publishing and Permanent Account Deletion Controls',
        paragraphs: [
          'Published policy versions are immutable historical records; any change requires creating a new draft version, previewing the update, and executing an audited publish action. Only authorized Technical Administrators may permanently delete eligible Student, Agent, SUG Admin, or SUG President accounts via trusted server-side Auth Admin APIs, with mandatory audit logging.',
        ],
      },
    ],
  },
  {
    policyId: 'pol_15_electronic_communications',
    slug: 'electronic-communications-and-notices-policy',
    documentNumber: 15,
    title: 'Electronic Communications and Notices Policy',
    category: 'safety_support',
    summary:
      'Consent to digital notifications, in-app alerts, verification emails, policy update banners, and electronic agreement records.',
    audienceRoles: ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin'],
    governanceOwner: 'tech_admin',
    isInternalGovernance: false,
    containsInternalSplit: false,
    isMandatorySignup: true,
    isMandatoryOnboarding: true,
    isMandatoryBooking: false,
    isMandatoryListing: false,
    hasPendingDecisions: false,
    sections: [
      {
        id: 'sec_15_1',
        number: '15.1',
        heading: 'Electronic Records and Acceptance Validity',
        paragraphs: [
          'Checkbox acceptances recorded during student registration, invitation onboarding, booking checkout, lodge submission, and updated policy re-acceptance prompts constitute valid electronic records linking your user account, policy version ID, acceptance context, and timestamp.',
        ],
      },
      {
        id: 'sec_15_2',
        number: '15.2',
        heading: 'Operational Notices and Security Alerts',
        paragraphs: [
          'By maintaining an active ABSU LodgeSafe account, you consent to receiving transactional emails, account verification/invitation links, in-app notifications for bookings, inspection schedules, dispute updates, and mandatory policy update notices.',
          'ABSU LodgeSafe will never ask for your password, OTP, bank PIN, or Paystack card details via email, WhatsApp, or telephone.',
        ],
      },
      {
        id: 'sec_15_3',
        number: '15.3',
        heading: 'Policy Updates and Mandatory Re-Acceptance Notices',
        paragraphs: [
          'Whenever an updated policy version is published with Requires Re-Acceptance enabled, signed-in users in the covered roles receive an interactive Policy Update prompt upon login or dashboard access.',
          'All prior policy versions and historical acceptance records remain archived cleanly in the governance audit trail.',
        ],
      },
    ],
  },
];

export const SEED_POLICY_DOCUMENTS: PolicyDocumentRecord[] = RAW_POLICY_SEEDS.map(
  (item, idx) => ({
    policyId: item.policyId,
    slug: item.slug,
    documentNumber: item.documentNumber,
    title: item.title,
    category: item.category,
    summary: item.summary,
    audienceRoles: item.audienceRoles,
    governanceOwner: item.governanceOwner,
    isInternalGovernance: item.isInternalGovernance,
    containsInternalSplit: item.containsInternalSplit,
    isMandatorySignup: item.isMandatorySignup,
    isMandatoryOnboarding: item.isMandatoryOnboarding,
    isMandatoryBooking: item.isMandatoryBooking,
    isMandatoryListing: item.isMandatoryListing,
    hasPendingDecisions: item.hasPendingDecisions,
    pendingDecisionNotes: item.pendingDecisionNotes,
    displayOrder: idx + 1,
    isActive: true,
    createdAt: INITIAL_ISO,
    updatedAt: INITIAL_ISO,
  })
);

export const SEED_POLICY_VERSIONS: PolicyVersionRecord[] = RAW_POLICY_SEEDS.map((item) => ({
  versionId: `ver_${item.policyId}_1_0_0`,
  policyId: item.policyId,
  versionNumber: '1.0.0',
  status: 'published',
  effectiveDate: INITIAL_DATE,
  lastUpdated: INITIAL_DATE,
  changeSummary: 'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.',
  requiresReacceptance: false,
  sections: item.sections,
  createdByUid: null,
  createdByName: 'ABSU LodgeSafe Governance Baseline',
  publishedByUid: null,
  publishedByName: 'ABSU LodgeSafe Governance Baseline',
  publishedAt: INITIAL_ISO,
  retiredAt: null,
  createdAt: INITIAL_ISO,
}));

export const SEED_POLICIES_WITH_VERSIONS: PolicyWithVersions[] = RAW_POLICY_SEEDS.map(
  (item, idx) => ({
    document: SEED_POLICY_DOCUMENTS[idx],
    versions: [SEED_POLICY_VERSIONS[idx]],
    publishedVersion: SEED_POLICY_VERSIONS[idx],
    draftVersion: null,
  })
);

// Export compact public-safe summaries for footer/card quick previews
export const POLICY_FOOTER_CATEGORIES = [
  {
    id: 'legal_general',
    title: 'Legal & General',
    slugs: [
      'terms-and-conditions',
      'privacy-and-data-protection-notice',
      'platform-disclaimer-and-liability',
    ],
  },
  {
    id: 'booking_payments',
    title: 'Booking & Payments',
    slugs: [
      'student-booking-and-payment-policy',
      'refund-cancellation-and-dispute-policy',
      'payment-processing-and-agent-fee-policy',
      'booking-and-room-availability-rules',
    ],
  },
  {
    id: 'property_agents',
    title: 'Property & Verification',
    slugs: [
      'inspection-and-verification-policy',
      'lodge-listing-and-approval-standards',
    ],
  },
  {
    id: 'safety_support',
    title: 'Safety & Support',
    slugs: [
      'prohibited-activities-and-enforcement-policy',
      'complaints-and-support-policy',
      'electronic-communications-and-notices-policy',
    ],
  },
] as const;
