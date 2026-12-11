import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDashboardSearch,
  getDashboardMenuForRole,
  getDashboardPageForRole,
  parseDashboardUrlState,
} from './navigation';

test('student dropdown contains exact 9 items in order and excludes admin/agent items', () => {
  const menu = getDashboardMenuForRole('student', { unreadNotifications: 2 });
  assert.deepEqual(
    menu.map((item) => item.label),
    [
      'Overview',
      'Browse Lodges',
      'My Bookings',
      'Payment History',
      'Refund Requests',
      'Notifications',
      'Profile',
      'Support',
      'Log Out',
    ]
  );
  assert.equal(menu[5].kind === 'section' ? menu[5].badgeCount : undefined, 2);
  assert.ok(menu.every((item) => item.kind === 'logout' || item.page === 'student-dashboard'));
});

test('agent, sug_admin, and super_admin menus remain strictly role-isolated', () => {
  const agentMenu = getDashboardMenuForRole('agent', { unreadNotifications: 1, unreadSupport: 2 });
  assert.deepEqual(
    agentMenu.map((item) => item.label),
    ['Lodges & Rooms', 'Landlords', 'Booking Alerts', 'My Earnings', 'Policies & Guidelines', 'Profile', 'Support', 'Log Out']
  );
  assert.equal(agentMenu[6].kind === 'section' ? agentMenu[6].badgeCount : undefined, 2);
  assert.ok(agentMenu.every((item) => item.kind === 'logout' || item.page === 'agent-dashboard'));

  const sugMenu = getDashboardMenuForRole('sug_admin', { pendingLodges: 3, unreadNotifications: 4, unreadSupport: 1 });
  assert.ok(sugMenu.some((item) => item.label === 'Agent Management'));
  assert.ok(sugMenu.some((item) => item.label === 'Lodge Approval' && item.kind === 'section' && item.badgeCount === 3));
  assert.ok(sugMenu.some((item) => item.label === 'Policy Management' && item.kind === 'section'));
  assert.ok(sugMenu.some((item) => item.label === 'Support Queue' && item.kind === 'section' && item.badgeCount === 1));
  assert.ok(!sugMenu.some((item) => item.label === 'Refund Requests' || item.label === 'Platform Settings' || item.label === 'Support Inbox'));
  assert.ok(sugMenu.every((item) => item.kind === 'logout' || item.page === 'sug-dashboard'));

  const techMenu = getDashboardMenuForRole('tech_admin', { pendingBankChanges: 1, unreadSupport: 5 });
  const techLabels = techMenu.map((item) => item.label);
  assert.ok(techLabels.includes('Platform Settings'));
  assert.ok(techLabels.includes('48h Splits'));
  assert.ok(techLabels.includes('Policy Management'));
  assert.ok(techLabels.includes('Support Inbox'));
  assert.ok(techMenu.some((item) => item.label === 'Support Inbox' && item.kind === 'section' && item.badgeCount === 5));
  assert.ok(techLabels.indexOf('Agents') > techLabels.indexOf('Overview & Ledger'));
  assert.equal(techLabels.indexOf('SUG Administration'), techLabels.indexOf('Agents') + 1);
  assert.equal(techLabels.indexOf('Lodges Audit'), techLabels.indexOf('SUG Administration') + 1);
  assert.ok(techLabels.includes('Account Management'));
  assert.ok(!techLabels.includes('Payment History'));
  assert.ok(techMenu.every((item) => item.kind === 'logout' || item.page === 'tech-dashboard'));
  const parsedTechAccounts = parseDashboardUrlState('?page=tech-dashboard&section=accounts');
  assert.equal(parsedTechAccounts.page, 'tech-dashboard');
  assert.equal(parsedTechAccounts.techSection, 'accounts');
});

test('getDashboardPageForRole maps roles accurately', () => {
  assert.equal(getDashboardPageForRole('student'), 'student-dashboard');
  assert.equal(getDashboardPageForRole('agent'), 'agent-dashboard');
  assert.equal(getDashboardPageForRole('sug_admin'), 'sug-dashboard');
  assert.equal(getDashboardPageForRole('sug_president'), 'sug-dashboard');
  assert.equal(getDashboardPageForRole('super_admin'), 'tech-dashboard');
  assert.equal(getDashboardPageForRole('tech_admin'), 'tech-dashboard');
  assert.equal(getDashboardPageForRole('tech_manager'), 'tech-dashboard');
});

test('URL parser and serializer preserve dashboard page and section cleanly', () => {
  const parsed = parseDashboardUrlState('?page=student-dashboard&section=payments');
  assert.equal(parsed.page, 'student-dashboard');
  assert.equal(parsed.studentSection, 'payments');

  const invalidSection = parseDashboardUrlState('?page=student-dashboard&section=hacked_admin');
  assert.equal(invalidSection.page, 'student-dashboard');
  assert.equal(invalidSection.studentSection, 'bookings');

  const invalidPage = parseDashboardUrlState('?page=unknown&section=overview');
  assert.equal(invalidPage.page, 'home');

  const search = buildDashboardSearch('?confirmToken=tok_1', {
    page: 'student-dashboard',
    studentSection: 'refunds',
    agentSection: 'lodges',
    sugSection: 'overview',
    techSection: 'overview',
  });
  assert.equal(search, '?confirmToken=tok_1&page=student-dashboard&section=refunds');

  const homeSearch = buildDashboardSearch(search, {
    page: 'home',
    studentSection: 'refunds',
    agentSection: 'lodges',
    sugSection: 'overview',
    techSection: 'overview',
  });
  assert.equal(homeSearch, '?confirmToken=tok_1');

  const parsedConnect = parseDashboardUrlState('?page=absu-connect');
  assert.equal(parsedConnect.page, 'absu-connect');
  const connectSearch = buildDashboardSearch('', {
    page: 'absu-connect',
    studentSection: 'bookings',
    agentSection: 'lodges',
    sugSection: 'overview',
    techSection: 'overview',
  });
  assert.equal(connectSearch, '?page=absu-connect');
});
