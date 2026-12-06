import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RENT_PROTECTION_RULE_COPY,
  resolveRentProtectionRuleCta,
} from './rentProtectionRule';

test('1. Unauthenticated visitor sees Register / Sign In CTA opening the auth modal', () => {
  const cta = resolveRentProtectionRuleCta({ authReady: true, currentUser: null });
  assert.deepEqual(cta, {
    status: 'guest',
    label: 'Register / Sign In',
    action: 'open-auth',
  });
});

test('2. Authenticated student sees Browse Lodges CTA targeting lodge browsing', () => {
  const cta = resolveRentProtectionRuleCta({
    authReady: true,
    currentUser: { role: 'student' },
  });
  assert.deepEqual(cta, {
    status: 'authenticated',
    role: 'student',
    label: 'Browse Lodges',
    action: 'browse-lodges',
    targetSectionId: 'lodges-catalog',
  });
});

test('3. Authenticated agent sees Agent Dashboard CTA targeting agent-dashboard', () => {
  const cta = resolveRentProtectionRuleCta({
    authReady: true,
    currentUser: { role: 'agent' },
  });
  assert.deepEqual(cta, {
    status: 'authenticated',
    role: 'agent',
    label: 'Agent Dashboard',
    action: 'open-dashboard',
    targetPage: 'agent-dashboard',
  });
});

test('4. Authenticated SUG administrator sees SUG Dashboard CTA for sug_admin and sug_president', () => {
  for (const role of ['sug_admin', 'sug_president'] as const) {
    const cta = resolveRentProtectionRuleCta({
      authReady: true,
      currentUser: { role },
    });
    assert.deepEqual(cta, {
      status: 'authenticated',
      role,
      label: 'SUG Dashboard',
      action: 'open-dashboard',
      targetPage: 'sug-dashboard',
    });
  }
});

test('5. Authenticated technician sees Technician Dashboard CTA for tech_admin, tech_manager, and super_admin', () => {
  for (const role of ['tech_admin', 'tech_manager', 'super_admin'] as const) {
    const cta = resolveRentProtectionRuleCta({
      authReady: true,
      currentUser: { role },
    });
    assert.deepEqual(cta, {
      status: 'authenticated',
      role,
      label: 'Technician Dashboard',
      action: 'open-dashboard',
      targetPage: 'tech-dashboard',
    });
  }
});

test('6. Signing out transitions CTA back to Register / Sign In without reload', () => {
  const signedIn = resolveRentProtectionRuleCta({
    authReady: true,
    currentUser: { role: 'tech_admin' },
  });
  assert.equal(signedIn.label, 'Technician Dashboard');

  const signedOut = resolveRentProtectionRuleCta({
    authReady: true,
    currentUser: null,
  });
  assert.deepEqual(signedOut, {
    status: 'guest',
    label: 'Register / Sign In',
    action: 'open-auth',
  });
});

test('7. Refresh / initial auth hydration (!authReady) never flashes Register / Sign In', () => {
  const whileHydratingGuest = resolveRentProtectionRuleCta({
    authReady: false,
    currentUser: null,
  });
  assert.deepEqual(whileHydratingGuest, {
    status: 'loading',
    label: 'Checking session...',
    action: 'none',
  });

  const whileHydratingUser = resolveRentProtectionRuleCta({
    authReady: false,
    currentUser: { role: 'student' },
  });
  assert.deepEqual(whileHydratingUser, {
    status: 'loading',
    label: 'Checking session...',
    action: 'none',
  });
});

test('8. ABSU Student Rent Protection Rule copy uses approved financial wording without Platform Charges', () => {
  const fullText = [
    RENT_PROTECTION_RULE_COPY.eyebrow,
    RENT_PROTECTION_RULE_COPY.headline,
    RENT_PROTECTION_RULE_COPY.unlockDetail,
    RENT_PROTECTION_RULE_COPY.disputeDetail,
  ].join(' ');

  assert.match(fullText, /ABSU Student Rent Protection Rule/);
  assert.match(
    fullText,
    /Rent is paid DIRECT to the unlocked Verified Landlord Bank Account — never to an agent\./
  );
  assert.match(
    fullText,
    /Verified Landlord Bank Details unlock only after the Agent Fee and Inspection Fee have been successfully paid online\./
  );
  assert.match(
    fullText,
    /request a refund during the 48-hour hold so the applicable Agent Fee splits can be frozen immediately\./
  );

  assert.equal(/platform\s+charges/i.test(fullText), false);
  assert.equal(/infrastructure\s+fee/i.test(fullText), false);
  assert.equal(/platform\s+commission/i.test(fullText), false);
});
