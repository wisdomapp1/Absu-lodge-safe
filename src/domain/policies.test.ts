import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POLICY_FOOTER_CATEGORIES,
  SEED_POLICIES_WITH_VERSIONS,
} from '../data/policies.ts';
import {
  canManagePolicyDocument,
  canViewCommissionSplit,
  filterPoliciesForRole,
  getMandatoryPoliciesForContext,
  getPendingReacceptancePolicies,
  PolicyAcceptanceRecord,
  PolicyWithVersions,
  sanitizeBookingForViewer,
  suggestNextVersionNumber,
  validateNextVersionNumber,
  validatePolicyVersionContent,
} from './policies.ts';
import { BookingRecord } from './types.ts';

test('seed catalog contains all 15 structured policies with valid metadata and approved terminology', () => {
  assert.equal(SEED_POLICIES_WITH_VERSIONS.length, 15);

  const ids = new Set<string>();
  const slugs = new Set<string>();
  const docNums = new Set<number>();

  for (const entry of SEED_POLICIES_WITH_VERSIONS) {
    const { document: doc, publishedVersion } = entry;
    assert.ok(!ids.has(doc.policyId), `Duplicate policyId: ${doc.policyId}`);
    assert.ok(!slugs.has(doc.slug), `Duplicate slug: ${doc.slug}`);
    assert.ok(!docNums.has(doc.documentNumber), `Duplicate documentNumber: ${doc.documentNumber}`);
    ids.add(doc.policyId);
    slugs.add(doc.slug);
    docNums.add(doc.documentNumber);

    assert.ok(publishedVersion, `Missing publishedVersion for ${doc.slug}`);
    assert.equal(publishedVersion.versionNumber, '1.0.0');
    assert.equal(publishedVersion.status, 'published');
    assert.ok(publishedVersion.sections.length >= 3, `Expected >=3 sections in ${doc.slug}`);

    const validation = validatePolicyVersionContent({
      document: doc,
      sections: publishedVersion.sections,
    });
    assert.equal(validation.valid, true, `${doc.slug} failed validation: ${validation.error}`);

    const fullText = publishedVersion.sections
      .flatMap((s) => [s.heading, ...s.paragraphs, ...(s.bullets || [])])
      .join('\n');
    assert.doesNotMatch(fullText, /infrastructure\s+fee/i, `Banned phrase in ${doc.slug}`);
    assert.doesNotMatch(fullText, /platform\s+commission/i, `Banned phrase in ${doc.slug}`);
  }
});

test('undecided inspection fee scope and contact SLAs are explicitly flagged Pending Admin Confirmation', () => {
  const inspectionDoc = SEED_POLICIES_WITH_VERSIONS.find(
    (p) => p.document.slug === 'inspection-and-verification-policy'
  );
  const supportDoc = SEED_POLICIES_WITH_VERSIONS.find(
    (p) => p.document.slug === 'complaints-and-support-policy'
  );

  assert.ok(inspectionDoc);
  assert.ok(supportDoc);
  assert.equal(inspectionDoc.document.hasPendingDecisions, true);
  assert.equal(supportDoc.document.hasPendingDecisions, true);

  const inspText = JSON.stringify(inspectionDoc.publishedVersion?.sections || []);
  const supText = JSON.stringify(supportDoc.publishedVersion?.sections || []);
  assert.match(inspText, /Pending Admin Confirmation/);
  assert.match(supText, /Pending Admin Confirmation/);
});

test('public, guest, and student viewers NEVER receive internal commission splits or internal governance policies', () => {
  const publicPolicies = filterPoliciesForRole(SEED_POLICIES_WITH_VERSIONS, 'public');
  const studentPolicies = filterPoliciesForRole(SEED_POLICIES_WITH_VERSIONS, 'student');
  const agentPolicies = filterPoliciesForRole(SEED_POLICIES_WITH_VERSIONS, 'agent');
  const sugPolicies = filterPoliciesForRole(SEED_POLICIES_WITH_VERSIONS, 'sug_admin');
  const techPolicies = filterPoliciesForRole(SEED_POLICIES_WITH_VERSIONS, 'tech_admin');

  assert.equal(publicPolicies.length, 12);
  assert.equal(studentPolicies.length, 12);
  assert.equal(agentPolicies.length, 14);
  assert.equal(sugPolicies.length, 15);
  assert.equal(techPolicies.length, 15);

  const publicSlugs = new Set(publicPolicies.map((p) => p.document.slug));
  assert.equal(publicSlugs.has('agent-code-of-conduct'), false);
  assert.equal(publicSlugs.has('landlord-verification-and-listing-policy'), false);
  assert.equal(publicSlugs.has('sug-and-tech-governance-policy'), false);

  const agentSlugs = new Set(agentPolicies.map((p) => p.document.slug));
  assert.equal(agentSlugs.has('agent-code-of-conduct'), true);
  assert.equal(agentSlugs.has('landlord-verification-and-listing-policy'), true);
  assert.equal(agentSlugs.has('sug-and-tech-governance-policy'), false);

  for (const entry of [...publicPolicies, ...studentPolicies]) {
    const serialized = JSON.stringify(entry);
    assert.doesNotMatch(serialized, /40%/, `Split leaked in ${entry.document.slug}`);
    assert.doesNotMatch(serialized, /35%/, `Split leaked in ${entry.document.slug}`);
    assert.doesNotMatch(serialized, /25%/, `Split leaked in ${entry.document.slug}`);
  }

  // Footer quick links must also only point to public-safe policies
  for (const cat of POLICY_FOOTER_CATEGORIES) {
    for (const slug of cat.slugs) {
      assert.ok(publicSlugs.has(slug), `Footer slug ${slug} is not public-accessible`);
    }
  }
});

test('canViewCommissionSplit and sanitizeBookingForViewer strictly block split ratios from students', () => {
  assert.equal(canViewCommissionSplit('public'), false);
  assert.equal(canViewCommissionSplit('guest'), false);
  assert.equal(canViewCommissionSplit('student'), false);
  assert.equal(canViewCommissionSplit('agent'), true);
  assert.equal(canViewCommissionSplit('sug_admin'), true);
  assert.equal(canViewCommissionSplit('sug_president'), true);
  assert.equal(canViewCommissionSplit('tech_admin'), true);

  const rawBooking: BookingRecord = {
    bookingId: 'bk_1',
    bookingReference: 'ABSU-LS-20261209-1001',
    studentUid: 'stu_1',
    studentName: 'Test Student',
    studentMatric: 'ABSU/2023/001',
    agentUid: 'agt_1',
    agentName: 'Test Agent',
    propertyId: 'prop_1',
    propertyTitle: 'Peace Villa',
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
    status: 'Confirmed',
    paymentStatus: 'Held',
    paymentHoldStatus: 'held',
    inspectionStatus: 'Optional / Not Requested',
    inspectionDate: '2026-12-10',
    createdAt: '2026-12-09T00:00:00Z',
    updatedAt: '2026-12-09T00:00:00Z',
  };

  const forStudent = sanitizeBookingForViewer(rawBooking, 'student');
  assert.equal(forStudent.breakdown.agentCommissionKobo, 1500000);
  assert.equal(forStudent.breakdown.totalPayableKobo, 1800000);
  assert.equal(forStudent.breakdown.agentSharePct, 0);
  assert.equal(forStudent.breakdown.sugSharePct, 0);
  assert.equal(forStudent.breakdown.platformSharePct, 0);
  assert.equal(forStudent.breakdown.agentEarningsKobo, 0);
  assert.equal(forStudent.breakdown.sugAllocationKobo, 0);
  assert.equal(forStudent.breakdown.platformAgentShareKobo, 0);
  assert.equal(forStudent.breakdown.platformTotalKobo, 0);

  const forAgent = sanitizeBookingForViewer(rawBooking, 'agent');
  assert.equal(forAgent.breakdown.agentSharePct, 40);
  assert.equal(forAgent.breakdown.agentEarningsKobo, 600000);
});

test('validatePolicyVersionContent rejects public drafts leaking commission splits or banned fee labels', () => {
  const publicDoc = SEED_POLICIES_WITH_VERSIONS[0].document;

  const leakResult = validatePolicyVersionContent({
    document: publicDoc,
    sections: [
      {
        id: 'sec_x',
        number: '1.1',
        heading: 'Fee Breakdown',
        paragraphs: ['The 10% Agent Fee is split 40% Agent, 35% SUG, and 25% Tech Team.'],
      },
    ],
  });
  assert.equal(leakResult.valid, false);
  assert.match(leakResult.error || '', /40% \/ 35% \/ 25%/);

  const bannedPhraseResult = validatePolicyVersionContent({
    document: publicDoc,
    sections: [
      {
        id: 'sec_y',
        number: '1.1',
        heading: 'Charges',
        paragraphs: ['Students pay an infrastructure fee at checkout.'],
      },
    ],
  });
  assert.equal(bannedPhraseResult.valid, false);
  assert.match(bannedPhraseResult.error || '', /infrastructure fee/i);
});

test('RBAC boundaries enforce governance ownership across tech_admin, sug_president, sug_admin, and non-admins', () => {
  const techDoc = { governanceOwner: 'tech_admin' as const };
  const sugDoc = { governanceOwner: 'sug_admin' as const };
  const jointDoc = { governanceOwner: 'joint' as const };

  assert.deepEqual(canManagePolicyDocument('tech_admin', techDoc), { canEdit: true, canPublish: true });
  assert.deepEqual(canManagePolicyDocument('super_admin', sugDoc), { canEdit: true, canPublish: true });

  assert.equal(canManagePolicyDocument('sug_president', sugDoc).canPublish, true);
  assert.equal(canManagePolicyDocument('sug_president', jointDoc).canPublish, true);
  assert.equal(canManagePolicyDocument('sug_president', techDoc).canEdit, false);

  assert.equal(canManagePolicyDocument('sug_admin', sugDoc).canEdit, true);
  assert.equal(canManagePolicyDocument('sug_admin', sugDoc).canPublish, false);
  assert.equal(canManagePolicyDocument('sug_admin', techDoc).canEdit, false);

  assert.equal(canManagePolicyDocument('student', jointDoc).canEdit, false);
  assert.equal(canManagePolicyDocument('agent', sugDoc).canEdit, false);
});

test('version numbering validation and re-acceptance tracking preserve historical version records', () => {
  const existing = SEED_POLICIES_WITH_VERSIONS[0].versions;
  assert.equal(suggestNextVersionNumber(existing), '1.1.0');
  assert.equal(validateNextVersionNumber('1.0.0', existing).valid, false);
  assert.equal(validateNextVersionNumber('bad', existing).valid, false);
  assert.equal(validateNextVersionNumber('1.1.0', existing).valid, true);

  const termsEntry: PolicyWithVersions = {
    ...SEED_POLICIES_WITH_VERSIONS[0],
    publishedVersion: {
      ...SEED_POLICIES_WITH_VERSIONS[0].publishedVersion!,
      versionId: 'ver_terms_1_1_0',
      versionNumber: '1.1.0',
      requiresReacceptance: true,
    },
  };

  const catalog = [termsEntry, ...SEED_POLICIES_WITH_VERSIONS.slice(1)];
  const historicalAcceptances: PolicyAcceptanceRecord[] = [
    {
      acceptanceId: 'acc_old_1',
      userId: 'stu_1',
      userEmailSnapshot: 'stu@absu.edu.ng',
      userRole: 'student',
      policyId: termsEntry.document.policyId,
      policySlug: termsEntry.document.slug,
      policyTitle: termsEntry.document.title,
      policyVersionId: SEED_POLICIES_WITH_VERSIONS[0].publishedVersion!.versionId,
      versionNumber: '1.0.0',
      acceptanceContext: 'student_signup',
      acceptedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const pendingBefore = getPendingReacceptancePolicies(
    catalog,
    historicalAcceptances,
    'stu_1',
    'student'
  );
  assert.equal(pendingBefore.length, 1);
  assert.equal(pendingBefore[0].publishedVersion?.versionNumber, '1.1.0');

  const afterAccept: PolicyAcceptanceRecord[] = [
    ...historicalAcceptances,
    {
      acceptanceId: 'acc_new_2',
      userId: 'stu_1',
      userEmailSnapshot: 'stu@absu.edu.ng',
      userRole: 'student',
      policyId: termsEntry.document.policyId,
      policySlug: termsEntry.document.slug,
      policyTitle: termsEntry.document.title,
      policyVersionId: 'ver_terms_1_1_0',
      versionNumber: '1.1.0',
      acceptanceContext: 'policy_reacceptance',
      acceptedAt: '2026-12-09T12:00:00Z',
    },
  ];

  const pendingAfter = getPendingReacceptancePolicies(
    catalog,
    afterAccept,
    'stu_1',
    'student'
  );
  assert.equal(pendingAfter.length, 0);
  // Historical acceptance row remains untouched
  assert.equal(afterAccept[0].versionNumber, '1.0.0');
});

test('mandatory context mapping covers signup, onboarding, checkout, and agent listing gates', () => {
  const signup = getMandatoryPoliciesForContext(SEED_POLICIES_WITH_VERSIONS, 'student_signup', 'student');
  const booking = getMandatoryPoliciesForContext(SEED_POLICIES_WITH_VERSIONS, 'booking_checkout', 'student');
  const agentOnboard = getMandatoryPoliciesForContext(SEED_POLICIES_WITH_VERSIONS, 'agent_onboarding', 'agent');
  const listing = getMandatoryPoliciesForContext(SEED_POLICIES_WITH_VERSIONS, 'lodge_submission', 'agent');

  assert.ok(signup.some((p) => p.document.slug === 'terms-and-conditions'));
  assert.ok(signup.some((p) => p.document.slug === 'privacy-and-data-protection-notice'));
  assert.ok(booking.some((p) => p.document.slug === 'student-booking-and-payment-policy'));
  assert.ok(booking.some((p) => p.document.slug === 'refund-cancellation-and-dispute-policy'));
  assert.ok(agentOnboard.some((p) => p.document.slug === 'agent-code-of-conduct'));
  assert.ok(listing.some((p) => p.document.slug === 'lodge-listing-and-approval-standards'));
});
