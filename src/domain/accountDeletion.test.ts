import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canPermanentlyDeleteAccount,
  validatePermanentDeletionRequest,
} from './validation.ts';

test('permits active technician to delete student, agent, sug_admin, and sug_president accounts', () => {
  for (const targetRole of ['student', 'agent', 'sug_admin', 'sug_president']) {
    const check = canPermanentlyDeleteAccount({
      actorRole: 'tech_admin',
      actorUid: 'tech-1',
      actorActive: true,
      targetUid: `user-${targetRole}`,
      targetRoles: [targetRole],
      activeTechAdminCount: 1,
    });
    assert.equal(check.allowed, true, `Expected ${targetRole} to be eligible for deletion`);
  }
});

test('blocks technician from deleting their own account', () => {
  const check = canPermanentlyDeleteAccount({
    actorRole: 'tech_admin',
    actorUid: 'tech-1',
    actorActive: true,
    targetUid: 'tech-1',
    targetRoles: ['student'],
    activeTechAdminCount: 2,
  });
  assert.equal(check.allowed, false);
  assert.match(check.reason || '', /own active Technician account/i);
});

test('blocks deletion of any user holding tech_admin, tech_manager, or super_admin even alongside student role', () => {
  const multiRoleTech = canPermanentlyDeleteAccount({
    actorRole: 'tech_admin',
    actorUid: 'tech-1',
    actorActive: true,
    targetUid: 'tech-2',
    targetRoles: ['student', 'tech_admin'],
    activeTechAdminCount: 2,
  });
  assert.equal(multiRoleTech.allowed, false);
  assert.match(multiRoleTech.reason || '', /Protected account/i);

  const techManagerCheck = canPermanentlyDeleteAccount({
    actorRole: 'super_admin',
    actorUid: 'tech-1',
    actorActive: true,
    targetUid: 'tech-3',
    targetRoles: ['tech_manager'],
    activeTechAdminCount: 2,
  });
  assert.equal(techManagerCheck.allowed, false);

  const superAdminCheck = canPermanentlyDeleteAccount({
    actorRole: 'tech_admin',
    actorUid: 'tech-1',
    actorActive: true,
    targetUid: 'tech-4',
    targetRoles: ['super_admin'],
    activeTechAdminCount: 2,
  });
  assert.equal(superAdminCheck.allowed, false);
});

test('blocks non-technician or inactive callers from deleting any account', () => {
  const sugCaller = canPermanentlyDeleteAccount({
    actorRole: 'sug_president',
    actorUid: 'sug-1',
    actorActive: true,
    targetUid: 'student-1',
    targetRoles: ['student'],
  });
  assert.equal(sugCaller.allowed, false);

  const inactiveTech = canPermanentlyDeleteAccount({
    actorRole: 'tech_admin',
    actorUid: 'tech-1',
    actorActive: false,
    targetUid: 'student-1',
    targetRoles: ['student'],
  });
  assert.equal(inactiveTech.allowed, false);
});

test('enforces reason, exact target email match, and explicit second confirmation', () => {
  const missingReason = validatePermanentDeletionRequest({
    actorRole: 'tech_admin',
    actorUid: 'tech-1',
    actorActive: true,
    targetUid: 'student-1',
    targetEmail: 'student@absu.edu.ng',
    targetRoles: ['student'],
    reason: 'no',
    confirmEmail: 'student@absu.edu.ng',
    confirmPermanentDelete: true,
  });
  assert.equal(missingReason.valid, false);

  const mismatchedEmail = validatePermanentDeletionRequest({
    actorRole: 'tech_admin',
    actorUid: 'tech-1',
    actorActive: true,
    targetUid: 'student-1',
    targetEmail: 'student@absu.edu.ng',
    targetRoles: ['student'],
    reason: 'Duplicate fraudulent student registration',
    confirmEmail: 'wrong@absu.edu.ng',
    confirmPermanentDelete: true,
  });
  assert.equal(mismatchedEmail.valid, false);

  const unconfirmedStep2 = validatePermanentDeletionRequest({
    actorRole: 'tech_admin',
    actorUid: 'tech-1',
    actorActive: true,
    targetUid: 'student-1',
    targetEmail: 'student@absu.edu.ng',
    targetRoles: ['student'],
    reason: 'Duplicate fraudulent student registration',
    confirmEmail: 'STUDENT@absu.edu.ng',
    confirmPermanentDelete: false,
  });
  assert.equal(unconfirmedStep2.valid, false);

  const valid = validatePermanentDeletionRequest({
    actorRole: 'tech_admin',
    actorUid: 'tech-1',
    actorActive: true,
    targetUid: 'student-1',
    targetEmail: 'student@absu.edu.ng',
    targetRoles: ['student'],
    reason: 'User requested permanent removal after graduation',
    confirmEmail: '  Student@ABSU.edu.ng ',
    confirmPermanentDelete: true,
  });
  assert.equal(valid.valid, true);
});
