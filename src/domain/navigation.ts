import { isSugAdminRole, isSuperAdminRole, type UserRole } from './types.ts';

export type ActivePage =
  | 'home'
  | 'lodge-details'
  | 'student-dashboard'
  | 'agent-dashboard'
  | 'sug-dashboard'
  | 'tech-dashboard'
  | 'policies'
  | 'absu-connect';

export type DashboardPage =
  | 'student-dashboard'
  | 'agent-dashboard'
  | 'sug-dashboard'
  | 'tech-dashboard';

export type StudentSection =
  | 'overview'
  | 'browse'
  | 'bookings'
  | 'payments'
  | 'refunds'
  | 'notifications'
  | 'profile'
  | 'support';

export type AgentSection = 'lodges' | 'landlords' | 'alerts' | 'earnings' | 'policies' | 'profile' | 'support';

export type SugSection =
  | 'overview'
  | 'agents'
  | 'lodges'
  | 'bookings'
  | 'disputes'
  | 'policies_mgmt'
  | 'notifications'
  | 'announcements'
  | 'support';

export type TechSection =
  | 'overview'
  | 'landlords_gov'
  | 'settings'
  | 'agents'
  | 'sug_admins'
  | 'accounts'
  | 'lodges'
  | 'splits'
  | 'refunds'
  | 'policies_mgmt'
  | 'support_inbox'
  | 'diagnostics';

export type DashboardSectionIconKey =
  | 'overview'
  | 'browse'
  | 'bookings'
  | 'payments'
  | 'refunds'
  | 'notifications'
  | 'profile'
  | 'support'
  | 'lodges'
  | 'landlords'
  | 'alerts'
  | 'earnings'
  | 'agents'
  | 'accounts'
  | 'disputes'
  | 'policies'
  | 'announcements'
  | 'settings'
  | 'splits'
  | 'diagnostics'
  | 'logout';

export interface DashboardMenuSectionItem {
  kind: 'section';
  page: DashboardPage;
  section: string;
  label: string;
  iconKey: DashboardSectionIconKey;
  badgeCount?: number;
}

export interface DashboardMenuLogoutItem {
  kind: 'logout';
  label: 'Log Out';
  iconKey: 'logout';
}

export type DashboardMenuItem = DashboardMenuSectionItem | DashboardMenuLogoutItem;

export const STUDENT_SECTION_LABELS: Record<StudentSection, string> = {
  overview: 'Overview',
  browse: 'Browse Lodges',
  bookings: 'My Bookings',
  payments: 'Payment History',
  refunds: 'Refund Requests',
  notifications: 'Notifications',
  profile: 'Profile',
  support: 'Support',
};

export const AGENT_SECTION_LABELS: Record<AgentSection, string> = {
  lodges: 'Lodges & Rooms',
  landlords: 'Landlords',
  alerts: 'Booking Alerts',
  earnings: 'My Earnings',
  policies: 'Policies & Guidelines',
  profile: 'Profile',
  support: 'Support',
};

export const SUG_SECTION_LABELS: Record<SugSection, string> = {
  overview: 'Overview',
  agents: 'Agent Management',
  lodges: 'Lodge Approval',
  bookings: 'Bookings & SUG 35%',
  disputes: 'Complaints Review',
  policies_mgmt: 'Policy Management',
  notifications: 'Notifications',
  announcements: 'SUG Notices',
  support: 'Support Queue',
};

export const TECH_SECTION_LABELS: Record<TechSection, string> = {
  overview: 'Overview & Ledger',
  landlords_gov: 'Rent & Bank Changes',
  settings: 'Platform Settings',
  agents: 'Agents',
  sug_admins: 'SUG Administration',
  accounts: 'Account Management',
  lodges: 'Lodges Audit',
  splits: '48h Splits',
  refunds: 'Refunds',
  policies_mgmt: 'Policy Management',
  support_inbox: 'Customer Support Inbox',
  diagnostics: 'Webhooks, Notifs & Logs',
};

const VALID_PAGES = new Set<ActivePage>([
  'home',
  'lodge-details',
  'student-dashboard',
  'agent-dashboard',
  'sug-dashboard',
  'tech-dashboard',
  'policies',
  'absu-connect',
]);

const VALID_STUDENT_SECTIONS = new Set<StudentSection>([
  'overview',
  'browse',
  'bookings',
  'payments',
  'refunds',
  'notifications',
  'profile',
  'support',
]);

const VALID_AGENT_SECTIONS = new Set<AgentSection>([
  'lodges',
  'landlords',
  'alerts',
  'earnings',
  'policies',
  'profile',
  'support',
]);

const VALID_SUG_SECTIONS = new Set<SugSection>([
  'overview',
  'agents',
  'lodges',
  'bookings',
  'disputes',
  'policies_mgmt',
  'notifications',
  'announcements',
  'support',
]);

const VALID_TECH_SECTIONS = new Set<TechSection>([
  'overview',
  'landlords_gov',
  'settings',
  'agents',
  'sug_admins',
  'accounts',
  'lodges',
  'splits',
  'refunds',
  'policies_mgmt',
  'support_inbox',
  'diagnostics',
]);

export interface DashboardMenuCounts {
  unreadNotifications?: number;
  pendingLodges?: number;
  pendingBankChanges?: number;
  unreadSupport?: number;
}

export function getDashboardPageForRole(role: UserRole): DashboardPage {
  if (role === 'student') return 'student-dashboard';
  if (role === 'agent') return 'agent-dashboard';
  if (isSuperAdminRole(role)) return 'tech-dashboard';
  return 'sug-dashboard';
}

export function getDashboardMenuForRole(
  role: UserRole,
  counts: DashboardMenuCounts = {}
): DashboardMenuItem[] {
  const unread = counts.unreadNotifications ?? 0;

  const unreadSupport = counts.unreadSupport ?? 0;

  if (role === 'student') {
    return [
      { kind: 'section', page: 'student-dashboard', section: 'overview', label: 'Overview', iconKey: 'overview' },
      { kind: 'section', page: 'student-dashboard', section: 'browse', label: 'Browse Lodges', iconKey: 'browse' },
      { kind: 'section', page: 'student-dashboard', section: 'bookings', label: 'My Bookings', iconKey: 'bookings' },
      { kind: 'section', page: 'student-dashboard', section: 'payments', label: 'Payment History', iconKey: 'payments' },
      { kind: 'section', page: 'student-dashboard', section: 'refunds', label: 'Refund Requests', iconKey: 'refunds' },
      {
        kind: 'section',
        page: 'student-dashboard',
        section: 'notifications',
        label: 'Notifications',
        iconKey: 'notifications',
        badgeCount: unread > 0 ? unread : undefined,
      },
      { kind: 'section', page: 'student-dashboard', section: 'profile', label: 'Profile', iconKey: 'profile' },
      {
        kind: 'section',
        page: 'student-dashboard',
        section: 'support',
        label: 'Support',
        iconKey: 'support',
        badgeCount: unreadSupport > 0 ? unreadSupport : undefined,
      },
      { kind: 'logout', label: 'Log Out', iconKey: 'logout' },
    ];
  }

  if (role === 'agent') {
    return [
      { kind: 'section', page: 'agent-dashboard', section: 'lodges', label: 'Lodges & Rooms', iconKey: 'lodges' },
      { kind: 'section', page: 'agent-dashboard', section: 'landlords', label: 'Landlords', iconKey: 'landlords' },
      {
        kind: 'section',
        page: 'agent-dashboard',
        section: 'alerts',
        label: 'Booking Alerts',
        iconKey: 'alerts',
        badgeCount: unread > 0 ? unread : undefined,
      },
      { kind: 'section', page: 'agent-dashboard', section: 'earnings', label: 'My Earnings', iconKey: 'earnings' },
      { kind: 'section', page: 'agent-dashboard', section: 'policies', label: 'Policies & Guidelines', iconKey: 'policies' },
      { kind: 'section', page: 'agent-dashboard', section: 'profile', label: 'Profile', iconKey: 'profile' },
      {
        kind: 'section',
        page: 'agent-dashboard',
        section: 'support',
        label: 'Support',
        iconKey: 'support',
        badgeCount: unreadSupport > 0 ? unreadSupport : undefined,
      },
      { kind: 'logout', label: 'Log Out', iconKey: 'logout' },
    ];
  }

  if (isSuperAdminRole(role)) {
    const pendingBank = counts.pendingBankChanges ?? 0;
    return [
      { kind: 'section', page: 'tech-dashboard', section: 'overview', label: 'Overview & Ledger', iconKey: 'overview' },
      { kind: 'section', page: 'tech-dashboard', section: 'agents', label: 'Agents', iconKey: 'agents' },
      { kind: 'section', page: 'tech-dashboard', section: 'sug_admins', label: 'SUG Administration', iconKey: 'profile' },
      { kind: 'section', page: 'tech-dashboard', section: 'lodges', label: 'Lodges Audit', iconKey: 'lodges' },
      { kind: 'section', page: 'tech-dashboard', section: 'accounts', label: 'Account Management', iconKey: 'accounts' },
      {
        kind: 'section',
        page: 'tech-dashboard',
        section: 'landlords_gov',
        label: 'Rent & Bank Changes',
        iconKey: 'landlords',
        badgeCount: pendingBank > 0 ? pendingBank : undefined,
      },
      { kind: 'section', page: 'tech-dashboard', section: 'settings', label: 'Platform Settings', iconKey: 'settings' },
      { kind: 'section', page: 'tech-dashboard', section: 'splits', label: '48h Splits', iconKey: 'splits' },
      { kind: 'section', page: 'tech-dashboard', section: 'refunds', label: 'Refunds', iconKey: 'refunds' },
      { kind: 'section', page: 'tech-dashboard', section: 'policies_mgmt', label: 'Policy Management', iconKey: 'policies' },
      {
        kind: 'section',
        page: 'tech-dashboard',
        section: 'support_inbox',
        label: 'Support Inbox',
        iconKey: 'support',
        badgeCount: unreadSupport > 0 ? unreadSupport : undefined,
      },
      { kind: 'section', page: 'tech-dashboard', section: 'diagnostics', label: 'Webhooks, Notifs & Logs', iconKey: 'diagnostics' },
      { kind: 'logout', label: 'Log Out', iconKey: 'logout' },
    ];
  }

  if (isSugAdminRole(role)) {
    const pendingLodges = counts.pendingLodges ?? 0;
    return [
      { kind: 'section', page: 'sug-dashboard', section: 'overview', label: 'Overview', iconKey: 'overview' },
      { kind: 'section', page: 'sug-dashboard', section: 'agents', label: 'Agent Management', iconKey: 'agents' },
      {
        kind: 'section',
        page: 'sug-dashboard',
        section: 'lodges',
        label: 'Lodge Approval',
        iconKey: 'lodges',
        badgeCount: pendingLodges > 0 ? pendingLodges : undefined,
      },
      { kind: 'section', page: 'sug-dashboard', section: 'bookings', label: 'Bookings & SUG 35%', iconKey: 'bookings' },
      { kind: 'section', page: 'sug-dashboard', section: 'disputes', label: 'Complaints Review', iconKey: 'disputes' },
      { kind: 'section', page: 'sug-dashboard', section: 'policies_mgmt', label: 'Policy Management', iconKey: 'policies' },
      {
        kind: 'section',
        page: 'sug-dashboard',
        section: 'notifications',
        label: 'Notifications',
        iconKey: 'notifications',
        badgeCount: unread > 0 ? unread : undefined,
      },
      { kind: 'section', page: 'sug-dashboard', section: 'announcements', label: 'SUG Notices', iconKey: 'announcements' },
      {
        kind: 'section',
        page: 'sug-dashboard',
        section: 'support',
        label: 'Support Queue',
        iconKey: 'support',
        badgeCount: unreadSupport > 0 ? unreadSupport : undefined,
      },
      { kind: 'logout', label: 'Log Out', iconKey: 'logout' },
    ];
  }

  return [];
}

export interface ParsedUrlNavigation {
  page: ActivePage;
  studentSection: StudentSection;
  agentSection: AgentSection;
  sugSection: SugSection;
  techSection: TechSection;
  propertyId: string | null;
}

export function parseDashboardUrlState(search: string): ParsedUrlNavigation {
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const rawPage = params.get('page') as ActivePage | null;
  const page: ActivePage = rawPage && VALID_PAGES.has(rawPage) ? rawPage : 'home';
  const rawSection = params.get('section');
  const rawProperty = params.get('property');

  const studentSection: StudentSection =
    page === 'student-dashboard' && rawSection && VALID_STUDENT_SECTIONS.has(rawSection as StudentSection)
      ? (rawSection as StudentSection)
      : 'bookings';

  const agentSection: AgentSection =
    page === 'agent-dashboard' && rawSection && VALID_AGENT_SECTIONS.has(rawSection as AgentSection)
      ? (rawSection as AgentSection)
      : 'lodges';

  const sugSection: SugSection =
    page === 'sug-dashboard' && rawSection && VALID_SUG_SECTIONS.has(rawSection as SugSection)
      ? (rawSection as SugSection)
      : 'overview';

  const techSection: TechSection =
    page === 'tech-dashboard' && rawSection && VALID_TECH_SECTIONS.has(rawSection as TechSection)
      ? (rawSection as TechSection)
      : 'overview';

  return {
    page,
    studentSection,
    agentSection,
    sugSection,
    techSection,
    propertyId: page === 'lodge-details' && rawProperty ? rawProperty : null,
  };
}

export function buildDashboardSearch(
  currentSearch: string,
  state: {
    page: ActivePage;
    studentSection: StudentSection;
    agentSection: AgentSection;
    sugSection: SugSection;
    techSection: TechSection;
    selectedPropertyId?: string | null;
  }
): string {
  const params = new URLSearchParams(currentSearch.startsWith('?') ? currentSearch : `?${currentSearch}`);

  if (state.page === 'home') {
    params.delete('page');
    params.delete('section');
    params.delete('property');
  } else if (state.page === 'policies' || state.page === 'absu-connect') {
    params.set('page', state.page);
    params.delete('section');
    params.delete('property');
  } else if (state.page === 'lodge-details') {
    params.set('page', 'lodge-details');
    params.delete('section');
    if (state.selectedPropertyId) {
      params.set('property', state.selectedPropertyId);
    } else {
      params.delete('property');
    }
  } else {
    params.set('page', state.page);
    params.delete('property');
    if (state.page === 'student-dashboard') {
      params.set('section', state.studentSection);
    } else if (state.page === 'agent-dashboard') {
      params.set('section', state.agentSection);
    } else if (state.page === 'sug-dashboard') {
      params.set('section', state.sugSection);
    } else if (state.page === 'tech-dashboard') {
      params.set('section', state.techSection);
    }
  }

  const out = params.toString();
  return out ? `?${out}` : '';
}
