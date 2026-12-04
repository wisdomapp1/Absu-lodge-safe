import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canRoleInviteAgents,
  canRoleInviteSugAdmins,
  canRoleInviteTechAdmins,
  canRoleManageAdminAccount,
  findDuplicateActiveAdminInvitation,
  findDuplicateActiveInvitation,
  isInvitationExpired,
  validateAdminInvitationInput,
  validateEmailAddress,
  validateNigerianWhatsApp,
  validatePasswordStrength,
  validatePasswordsMatch,
  validateStudentRegistrationInput,
} from './validation.ts';

test('validateEmailAddress normalizes and validates emails', () => {
  const valid = validateEmailAddress('  Ngozi.Eze@absu.edu.ng ');
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized, 'ngozi.eze@absu.edu.ng');

  assert.equal(validateEmailAddress('').valid, false);
  assert.equal(validateEmailAddress('ngozi@invalid').valid, false);
  assert.equal(validateEmailAddress('missing-at.com').valid, false);
});

test('validateNigerianWhatsApp accepts local 070/080/081/090/091 and +234 formats and rejects invalid numbers', () => {
  const local = validateNigerianWhatsApp('0803 123 4567');
  assert.equal(local.valid, true);
  assert.equal(local.normalized, '+2348031234567');

  const intl = validateNigerianWhatsApp('+234 901 234 5678');
  assert.equal(intl.valid, true);
  assert.equal(intl.normalized, '+2349012345678');

  const tenDigit = validateNigerianWhatsApp('8123456789');
  assert.equal(tenDigit.valid, true);
  assert.equal(tenDigit.normalized, '+2348123456789');

  assert.equal(validateNigerianWhatsApp('').valid, false);
  assert.equal(validateNigerianWhatsApp('01234567890').valid, false);
  assert.equal(validateNigerianWhatsApp('0803123').valid, false);
  assert.equal(validateNigerianWhatsApp('+14155552671').valid, false);
});

test('validatePasswordStrength enforces minimum length, letters, and digits', () => {
  assert.equal(validatePasswordStrength('short1').valid, false);
  assert.equal(validatePasswordStrength('onlyletters').valid, false);
  assert.equal(validatePasswordStrength('12345678').valid, false);

  const fair = validatePasswordStrength('absu1234');
  assert.equal(fair.valid, true);
  assert.equal(fair.score, 'fair');

  const strong = validatePasswordStrength('AbsuLodge#2026');
  assert.equal(strong.valid, true);
  assert.equal(strong.score, 'strong');
});

test('validatePasswordsMatch verifies confirmation password', () => {
  assert.equal(validatePasswordsMatch('Absu2026!', 'Absu2026!').valid, true);
  assert.equal(validatePasswordsMatch('Absu2026!', 'Absu2026?').valid, false);
  assert.equal(validatePasswordsMatch('Absu2026!', '').valid, false);
});

test('validateStudentRegistrationInput validates all 5 required fields without separate phone', () => {
  const ok = validateStudentRegistrationInput({
    fullName: 'Ngozi Eze',
    email: 'ngozi@absu.edu.ng',
    whatsappNumber: '08034128890',
    password: 'Student2026!',
    confirmPassword: 'Student2026!',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedEmail, 'ngozi@absu.edu.ng');
  assert.equal(ok.normalizedWhatsapp, '+2348034128890');

  const mismatch = validateStudentRegistrationInput({
    fullName: 'Ngozi Eze',
    email: 'ngozi@absu.edu.ng',
    whatsappNumber: '08034128890',
    password: 'Student2026!',
    confirmPassword: 'OtherPassword1',
  });
  assert.equal(mismatch.valid, false);
  assert.match(mismatch.error || '', /match/i);
});

test('canRoleInviteAgents restricts agent invitations strictly to SUG Admins and Super Admins', () => {
  assert.equal(canRoleInviteAgents('sug_admin'), true);
  assert.equal(canRoleInviteAgents('sug_president'), true);
  assert.equal(canRoleInviteAgents('super_admin'), true);
  assert.equal(canRoleInviteAgents('tech_admin'), true);
  assert.equal(canRoleInviteAgents('student'), false);
  assert.equal(canRoleInviteAgents('agent'), false);
  assert.equal(canRoleInviteAgents(null), false);
});

test('findDuplicateActiveInvitation blocks pending/accepted/suspended duplicates and allows revoked/expired', () => {
  const list = [
    { email: 'emeka@uturulodges.ng', status: 'accepted' },
    { email: 'chidi@uturulodges.ng', status: 'pending' },
    { email: 'old@uturulodges.ng', status: 'revoked' },
    { email: 'stale@uturulodges.ng', status: 'expired' },
  ];

  assert.equal(findDuplicateActiveInvitation(list, 'EMEKA@uturulodges.ng').duplicate, true);
  assert.equal(findDuplicateActiveInvitation(list, 'chidi@uturulodges.ng').duplicate, true);
  assert.equal(findDuplicateActiveInvitation(list, 'old@uturulodges.ng').duplicate, false);
  assert.equal(findDuplicateActiveInvitation(list, 'stale@uturulodges.ng').duplicate, false);
  assert.equal(findDuplicateActiveInvitation(list, 'brandnew@uturulodges.ng').duplicate, false);
});

test('only active Tech / Super Admin accounts can invite SUG or Tech Admins and manage admin accounts', () => {
  assert.equal(canRoleInviteSugAdmins('tech_admin', true), true);
  assert.equal(canRoleInviteSugAdmins('super_admin', true), true);
  assert.equal(canRoleInviteSugAdmins('tech_manager', true), true);
  assert.equal(canRoleInviteSugAdmins('tech_admin', false), false);
  assert.equal(canRoleInviteSugAdmins('sug_president', true), false);
  assert.equal(canRoleInviteSugAdmins('sug_admin', true), false);
  assert.equal(canRoleInviteSugAdmins('student', true), false);

  assert.equal(canRoleInviteTechAdmins('super_admin', true), true);
  assert.equal(canRoleInviteTechAdmins('sug_admin', true), false);

  const selfBlock = canRoleManageAdminAccount({
    actorRole: 'tech_admin',
    actorUid: 'tech-1',
    actorActive: true,
    targetUid: 'tech-1',
  });
  assert.equal(selfBlock.allowed, false);
  assert.match(selfBlock.reason || '', /own active Technician/i);

  const validManage = canRoleManageAdminAccount({
    actorRole: 'super_admin',
    actorUid: 'tech-1',
    actorActive: true,
    targetUid: 'sug-2',
  });
  assert.equal(validManage.allowed, true);
});

test('validateAdminInvitationInput and findDuplicateActiveAdminInvitation enforce office title, role allow-list, and single active SUG President', () => {
  const disallowedRole = validateAdminInvitationInput({
    fullName: 'Adaeze Obi',
    email: 'ada@absu.edu.ng',
    whatsappNumber: '08031234567',
    officeTitle: 'Director',
    targetRole: 'tech_admin',
    allowedRoles: ['sug_admin', 'sug_president'],
  });
  assert.equal(disallowedRole.valid, false);

  const ok = validateAdminInvitationInput({
    fullName: 'Comr. Chinedu Okeke',
    email: 'president@absu.edu.ng',
    whatsappNumber: '08031234567',
    officeTitle: 'SUG President',
    targetRole: 'sug_president',
    allowedRoles: ['sug_admin', 'sug_president'],
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedWhatsapp, '+2348031234567');

  const existing = [
    {
      email: 'pres1@absu.edu.ng',
      status: 'accepted',
      targetRole: 'sug_president',
      accountActive: true,
    },
    {
      email: 'former@absu.edu.ng',
      status: 'revoked',
      targetRole: 'sug_president',
      accountActive: false,
    },
  ];
  const secondPres = findDuplicateActiveAdminInvitation(
    existing,
    'pres2@absu.edu.ng',
    'sug_president'
  );
  assert.equal(secondPres.duplicate, true);
  assert.match(secondPres.reason || '', /SUG President already exists/i);

  const secondAdmin = findDuplicateActiveAdminInvitation(
    existing,
    'welfare@absu.edu.ng',
    'sug_admin'
  );
  assert.equal(secondAdmin.duplicate, false);
});

test('isInvitationExpired detects expired timestamps accurately', () => {
  const now = new Date('2026-12-04T12:00:00Z').getTime();
  assert.equal(isInvitationExpired('2026-12-03T12:00:00Z', now), true);
  assert.equal(isInvitationExpired('2026-12-10T12:00:00Z', now), false);
});
