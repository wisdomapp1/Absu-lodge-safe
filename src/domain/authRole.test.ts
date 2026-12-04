import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveServerAuthIdentity, ROLE_PRIORITY } from './authRole.ts';
import { getDashboardPageForRole } from './navigation.ts';

test('Case 1: Student only resolves to student and routes to student-dashboard', () => {
  const res = resolveServerAuthIdentity({
    roleRows: [{ role: 'student', is_active: true }],
    profileRow: { is_active: true },
  });
  assert.equal(res.ok, true);
  assert.equal(res.isActive, true);
  assert.equal(res.role, 'student');
  assert.equal(getDashboardPageForRole(res.role!), 'student-dashboard');
});

test('Case 2: Agent only resolves to agent and routes to agent-dashboard', () => {
  const res = resolveServerAuthIdentity({
    roleRows: [{ role: 'agent', is_active: true }],
    profileRow: { is_active: true },
  });
  assert.equal(res.ok, true);
  assert.equal(res.isActive, true);
  assert.equal(res.role, 'agent');
  assert.equal(getDashboardPageForRole(res.role!), 'agent-dashboard');
});

test('Case 3: SUG Admin only resolves to sug_admin and routes to sug-dashboard', () => {
  const res = resolveServerAuthIdentity({
    roleRows: [{ role: 'sug_admin', is_active: true, office_title: 'SUG Welfare Director' }],
    profileRow: { is_active: true },
  });
  assert.equal(res.ok, true);
  assert.equal(res.isActive, true);
  assert.equal(res.role, 'sug_admin');
  assert.equal(res.officeTitle, 'SUG Welfare Director');
  assert.equal(getDashboardPageForRole(res.role!), 'sug-dashboard');
});

test('Case 4: tech_admin only resolves strictly to tech_admin and routes to tech-dashboard', () => {
  const res = resolveServerAuthIdentity({
    roleRows: [{ role: 'tech_admin', is_active: true, office_title: 'Lead Platform Technician' }],
    profileRow: { is_active: true },
  });
  assert.equal(res.ok, true);
  assert.equal(res.isActive, true);
  assert.equal(res.role, 'tech_admin');
  assert.equal(getDashboardPageForRole(res.role!), 'tech-dashboard');
});

test('Case 5: chimaeyoo@gmail.com dual roles (student + tech_admin in any row order) resolve strictly to tech_admin and tech-dashboard', () => {
  const studentFirst = resolveServerAuthIdentity({
    roleRows: [
      { role: 'student', is_active: true },
      { role: 'tech_admin', is_active: true, office_title: 'ABSU Platform Technician' },
    ],
    profileRow: { is_active: true },
  });
  assert.equal(studentFirst.ok, true);
  assert.equal(studentFirst.isActive, true);
  assert.equal(studentFirst.role, 'tech_admin');
  assert.deepEqual(studentFirst.matchedActiveRoles, ['tech_admin', 'student']);
  assert.equal(getDashboardPageForRole(studentFirst.role!), 'tech-dashboard');

  const techFirst = resolveServerAuthIdentity({
    roleRows: [
      { role: 'tech_admin', is_active: true },
      { role: 'student', is_active: true },
    ],
    profileRow: { is_active: true },
  });
  assert.equal(techFirst.ok, true);
  assert.equal(techFirst.role, 'tech_admin');
  assert.equal(getDashboardPageForRole(techFirst.role!), 'tech-dashboard');
});

test('Case 6: Student + super_admin resolves strictly to super_admin and routes to tech-dashboard', () => {
  const res = resolveServerAuthIdentity({
    roleRows: [
      { role: 'student', is_active: true },
      { role: 'super_admin', is_active: true },
    ],
    profileRow: { is_active: true },
  });
  assert.equal(res.ok, true);
  assert.equal(res.isActive, true);
  assert.equal(res.role, 'super_admin');
  assert.equal(getDashboardPageForRole(res.role!), 'tech-dashboard');
});

test('Full role priority ordering gives tech_admin highest precedence down to student', () => {
  assert.ok(ROLE_PRIORITY.tech_admin > ROLE_PRIORITY.tech_manager);
  assert.ok(ROLE_PRIORITY.tech_manager > ROLE_PRIORITY.super_admin);
  assert.ok(ROLE_PRIORITY.super_admin > ROLE_PRIORITY.sug_president);
  assert.ok(ROLE_PRIORITY.sug_president > ROLE_PRIORITY.sug_admin);
  assert.ok(ROLE_PRIORITY.sug_admin > ROLE_PRIORITY.agent);
  assert.ok(ROLE_PRIORITY.agent > ROLE_PRIORITY.student);

  const techOverManagerAndSuper = resolveServerAuthIdentity({
    roleRows: [
      { role: 'student', is_active: true },
      { role: 'agent', is_active: true },
      { role: 'sug_admin', is_active: true },
      { role: 'sug_president', is_active: true },
      { role: 'super_admin', is_active: true },
      { role: 'tech_manager', is_active: true },
      { role: 'tech_admin', is_active: true },
    ],
    profileRow: { is_active: true },
  });
  assert.equal(techOverManagerAndSuper.role, 'tech_admin');
  assert.equal(getDashboardPageForRole('tech_manager'), 'tech-dashboard');
  assert.equal(getDashboardPageForRole('sug_president'), 'sug-dashboard');
});

test('Case 7: Inactive technician denies access via user_roles.is_active or profiles.is_active', () => {
  const inactiveRoleOnly = resolveServerAuthIdentity({
    roleRows: [{ role: 'tech_admin', is_active: false }],
    profileRow: { is_active: true },
  });
  assert.equal(inactiveRoleOnly.ok, true);
  assert.equal(inactiveRoleOnly.isActive, false);

  const inactiveProfile = resolveServerAuthIdentity({
    roleRows: [
      { role: 'student', is_active: true },
      { role: 'tech_admin', is_active: true },
    ],
    profileRow: { is_active: false },
  });
  assert.equal(inactiveProfile.ok, true);
  assert.equal(inactiveProfile.isActive, false);

  const dualWithInactiveTech = resolveServerAuthIdentity({
    roleRows: [
      { role: 'student', is_active: true },
      { role: 'tech_admin', is_active: false },
    ],
    profileRow: { is_active: true },
  });
  assert.equal(dualWithInactiveTech.ok, true);
  assert.equal(dualWithInactiveTech.isActive, false);
});

test('Case 8: Failed role or profile query exposes clear error and NEVER downgrades to student', () => {
  const roleQueryFailed = resolveServerAuthIdentity({
    roleRows: null,
    roleError: { message: 'permission denied for relation user_roles', code: '42501' },
    profileRow: { is_active: true },
  });
  assert.equal(roleQueryFailed.ok, false);
  assert.equal(roleQueryFailed.isActive, false);
  assert.equal(roleQueryFailed.role, undefined);
  assert.match(roleQueryFailed.error || '', /permission denied/i);

  const profileQueryFailed = resolveServerAuthIdentity({
    roleRows: [{ role: 'tech_admin', is_active: true }],
    profileRow: null,
    profileError: { message: 'network timeout', code: 'PGRST000' },
  });
  assert.equal(profileQueryFailed.ok, false);
  assert.equal(profileQueryFailed.isActive, false);
  assert.equal(profileQueryFailed.role, undefined);
  assert.match(profileQueryFailed.error || '', /network timeout/i);
});
