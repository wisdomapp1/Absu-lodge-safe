import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  DollarSign,
  FileText,
  Gavel,
  HelpCircle,
  Landmark,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessagesSquare,
  RefreshCw,
  RotateCcw,
  Server,
  Settings,
  User,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { ActivePage, useMarketplace } from '../context/MarketplaceContext';
import {
  DashboardMenuItem,
  DashboardSectionIconKey,
  getDashboardMenuForRole,
} from '../domain/navigation';
import { getUnreadNotificationsCount } from '../domain/notifications';
import { countUnreadSupportForViewer } from '../domain/support';
import { isSugAdminRole, isSuperAdminRole } from '../domain/types';

function renderMenuIcon(iconKey: DashboardSectionIconKey) {
  const cls = 'w-4 h-4 shrink-0';
  switch (iconKey) {
    case 'overview':
      return <LayoutDashboard className={cls} />;
    case 'browse':
    case 'lodges':
      return <Building2 className={cls} />;
    case 'bookings':
      return <CheckCircle2 className={cls} />;
    case 'payments':
      return <CreditCard className={cls} />;
    case 'refunds':
      return <RotateCcw className={cls} />;
    case 'notifications':
    case 'alerts':
      return <Bell className={cls} />;
    case 'profile':
      return <User className={cls} />;
    case 'support':
      return <HelpCircle className={cls} />;
    case 'landlords':
      return <Landmark className={cls} />;
    case 'earnings':
      return <DollarSign className={cls} />;
    case 'agents':
      return <Users className={cls} />;
    case 'accounts':
      return <UserCog className={cls} />;
    case 'disputes':
      return <Gavel className={cls} />;
    case 'policies':
      return <FileText className={cls} />;
    case 'announcements':
      return <Megaphone className={cls} />;
    case 'settings':
      return <Settings className={cls} />;
    case 'splits':
      return <RefreshCw className={cls} />;
    case 'diagnostics':
      return <Server className={cls} />;
    case 'logout':
      return <LogOut className={cls} />;
  }
}

export function Navbar() {
  const {
    activePage,
    setActivePage,
    studentSection,
    agentSection,
    sugSection,
    techSection,
    navigateToDashboardSection,
    navigateToHomeSection,
    currentUser,
    notifications,
    supportTickets,
    properties,
    bankChangeRequests,
    setAuthModalOpen,
    logoutUser,
  } = useMarketplace();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dashboardMenuOpen, setDashboardMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const desktopDropdownRef = useRef<HTMLDivElement | null>(null);
  const mobileDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!dashboardMenuOpen && !mobileMenuOpen) return;
    const handleOutsidePointer = (event: MouseEvent) => {
      const target = event.target as Node;
      const inDesktopDropdown = Boolean(desktopDropdownRef.current?.contains(target));
      const inMobileDropdown = Boolean(mobileDropdownRef.current?.contains(target));
      const inHeader = Boolean(headerRef.current?.contains(target));

      if (!inHeader) {
        setDashboardMenuOpen(false);
        setMobileMenuOpen(false);
        return;
      }

      if (
        dashboardMenuOpen &&
        !inDesktopDropdown &&
        !inMobileDropdown &&
        desktopDropdownRef.current &&
        desktopDropdownRef.current.offsetParent !== null
      ) {
        setDashboardMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDashboardMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsidePointer);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dashboardMenuOpen, mobileMenuOpen]);

  const menuItems: DashboardMenuItem[] = useMemo(() => {
    if (!currentUser) return [];
    const unreadNotifications = isSugAdminRole(currentUser.role)
      ? notifications.filter(
          (n) =>
            !n.read &&
            (n.recipientUid === currentUser.uid ||
              n.recipientRole === 'sug_admin' ||
              n.recipientRole === 'sug_president')
        ).length
      : getUnreadNotificationsCount(notifications, currentUser.uid);

    const pendingLodges = properties.filter(
      (p) => p.lodgeStatus === 'Pending' || p.verificationStatus === 'Pending Verification'
    ).length;

    const pendingBankChanges = bankChangeRequests.filter((r) => r.status === 'pending').length;
    const unreadSupport = countUnreadSupportForViewer(
      supportTickets,
      currentUser.role,
      currentUser.uid
    );

    return getDashboardMenuForRole(currentUser.role, {
      unreadNotifications,
      pendingLodges,
      pendingBankChanges,
      unreadSupport,
    });
  }, [currentUser, notifications, supportTickets, properties, bankChangeRequests]);

  const currentDashboardSection = useMemo(() => {
    if (activePage === 'student-dashboard') return studentSection;
    if (activePage === 'agent-dashboard') return agentSection;
    if (activePage === 'sug-dashboard') return sugSection;
    if (activePage === 'tech-dashboard') return techSection;
    return null;
  }, [activePage, studentSection, agentSection, sugSection, techSection]);

  const navigate = (page: ActivePage, sectionId?: string) => {
    setMobileMenuOpen(false);
    setDashboardMenuOpen(false);
    if (page === 'home') {
      navigateToHomeSection(sectionId);
      return;
    }
    setActivePage(page);
    window.scrollTo(0, 0);
  };

  const handleSelectDashboardItem = (item: DashboardMenuItem) => {
    setDashboardMenuOpen(false);
    setMobileMenuOpen(false);
    if (item.kind === 'logout') {
      void logoutUser();
      return;
    }
    navigateToDashboardSection(item.page, item.section);
  };

  const accountLabel = (() => {
    if (!currentUser) return 'Sign In';
    if (isSuperAdminRole(currentUser.role)) return 'Technician / Super Admin';
    if (currentUser.role === 'sug_president') return 'SUG President';
    if (currentUser.role === 'sug_admin') return 'SUG Admin';
    return currentUser.fullName.split(' ')[0];
  })();

  const roleSummaryLabel = (() => {
    if (!currentUser) return 'Account Required';
    if (currentUser.role === 'student') return 'Student Portal';
    if (currentUser.role === 'agent') return 'Agent Portal';
    if (isSuperAdminRole(currentUser.role)) return 'Technician / Super Admin Console';
    if (currentUser.role === 'sug_president') return 'SUG President Portal';
    return 'SUG Admin Portal';
  })();

  return (
    <header ref={headerRef} className="sticky top-0 z-[45] bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 xl:gap-8">
        {/* Zone 1: Single text wordmark */}
        <button
          type="button"
          onClick={() => navigate('home')}
          className="text-lg font-display font-bold tracking-tight text-[#16A34A] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A] rounded"
        >
          ABSU LodgeSafe
        </button>

        {/* Zone 2: Desktop Navigation Links + Expandable My Dashboard Dropdown */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-4 lg:gap-6 text-sm font-medium text-slate-600"
        >
          <button
            type="button"
            onClick={() => navigate('home', 'lodges-catalog')}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#16A34A] ${
              activePage === 'home' ? 'text-[#111827] font-semibold' : ''
            }`}
          >
            Browse Lodges
          </button>
          <button
            type="button"
            onClick={() => navigate('home', 'how-it-works')}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-[#16A34A]"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => navigate('policies')}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#16A34A] ${
              activePage === 'policies' ? 'text-[#111827] font-semibold' : ''
            }`}
          >
            Policies
          </button>
          <button
            type="button"
            onClick={() => navigate('absu-connect')}
            className={`inline-flex items-center gap-2 text-left px-2 py-1 rounded-lg shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A] ${
              activePage === 'absu-connect'
                ? 'bg-emerald-50 text-[#15803D]'
                : 'text-slate-700 hover:text-[#16A34A]'
            }`}
          >
            <MessagesSquare className="w-4 h-4 shrink-0 text-[#16A34A]" />
            <span className="flex flex-col leading-tight">
              <span className="text-sm font-semibold whitespace-nowrap">ABSU Connect 💚</span>
              <span className="text-[11px] font-normal text-slate-500 whitespace-nowrap">
                Find your people on campus.
              </span>
            </span>
          </button>

          <div ref={desktopDropdownRef} className="relative">
            <button
              type="button"
              aria-expanded={dashboardMenuOpen}
              aria-haspopup="menu"
              aria-controls="desktop-dashboard-dropdown"
              onClick={() => setDashboardMenuOpen((open) => !open)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A] ${
                dashboardMenuOpen || activePage.endsWith('dashboard')
                  ? 'bg-emerald-50 text-[#15803D] font-semibold'
                  : 'text-slate-700 hover:text-[#16A34A] hover:bg-slate-50'
              }`}
            >
              <span>My Dashboard</span>
              {dashboardMenuOpen ? (
                <ChevronUp className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" />
              )}
            </button>

            {dashboardMenuOpen && (
              <div
                id="desktop-dashboard-dropdown"
                role="menu"
                aria-label="My Dashboard navigation"
                className="absolute right-0 mt-2 w-64 bg-white border border-slate-200 rounded-2xl shadow-xl p-2 z-50"
              >
                {currentUser ? (
                  <>
                    <div className="px-3 py-2 mb-1 border-b border-slate-100">
                      <p className="text-[11px] font-semibold text-[#16A34A]">
                        {roleSummaryLabel}
                      </p>
                      <p className="text-xs font-semibold text-[#111827] truncate">
                        {currentUser.fullName}
                      </p>
                    </div>
                    <div className="space-y-1 max-h-[70vh] overflow-y-auto">
                      {menuItems.map((item) => {
                        if (item.kind === 'logout') {
                          return (
                            <div key="logout" className="border-t border-slate-100 mt-1.5 pt-1.5">
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleSelectDashboardItem(item)}
                                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 rounded-xl transition-colors text-left"
                              >
                                {renderMenuIcon(item.iconKey)}
                                <span>{item.label}</span>
                              </button>
                            </div>
                          );
                        }

                        const isActive =
                          activePage === item.page && currentDashboardSection === item.section;

                        return (
                          <button
                            key={`${item.page}-${item.section}`}
                            type="button"
                            role="menuitem"
                            onClick={() => handleSelectDashboardItem(item)}
                            className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-sm rounded-xl transition-colors text-left ${
                              isActive
                                ? 'bg-[#16A34A] text-white font-semibold'
                                : 'text-slate-700 hover:bg-emerald-50 hover:text-[#15803D]'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              {renderMenuIcon(item.iconKey)}
                              <span className="truncate">{item.label}</span>
                            </span>
                            {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                              <span
                                className={`px-2 py-0.5 text-[11px] font-bold rounded-full tabular-nums shrink-0 ${
                                  isActive
                                    ? 'bg-white text-[#15803D]'
                                    : 'bg-emerald-100 text-[#15803D]'
                                }`}
                              >
                                {item.badgeCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="p-3 space-y-3">
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Sign in to expand your Student, Agent, or SUG Admin dashboard sections.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setDashboardMenuOpen(false);
                        setAuthModalOpen(true);
                      }}
                      className="w-full py-2.5 px-3 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl transition-colors"
                    >
                      Sign In or Switch Role
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </nav>

        {/* Zone 3: Primary Account Action + Mobile Menu Toggle */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink">
          <button
            type="button"
            onClick={() => {
              setDashboardMenuOpen(false);
              setMobileMenuOpen(false);
              setAuthModalOpen(true);
            }}
            title={accountLabel}
            className="px-3 sm:px-4 py-2 sm:py-2.5 text-xs font-semibold text-white bg-[#16A34A] rounded-xl hover:bg-[#15803D] transition-colors whitespace-nowrap max-w-[145px] sm:max-w-none truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A]"
          >
            {accountLabel}
          </button>
          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden shrink-0 p-2 text-slate-700 hover:text-slate-900 rounded-lg border border-slate-200"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile menu with expandable My Dashboard accordion */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1 max-h-[82vh] overflow-y-auto">
          <button
            type="button"
            onClick={() => navigate('home', 'lodges-catalog')}
            className="block w-full text-left px-3 py-2.5 min-h-[44px] text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-xl"
          >
            Browse Lodges
          </button>
          <button
            type="button"
            onClick={() => navigate('home', 'how-it-works')}
            className="block w-full text-left px-3 py-2.5 min-h-[44px] text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-xl"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => navigate('policies')}
            className="block w-full text-left px-3 py-2.5 min-h-[44px] text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-xl"
          >
            Policies
          </button>
          <button
            type="button"
            onClick={() => navigate('absu-connect')}
            className={`w-full flex items-center gap-2.5 text-left px-3 py-2.5 min-h-[44px] rounded-xl transition-colors ${
              activePage === 'absu-connect'
                ? 'bg-emerald-50 text-[#15803D]'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <MessagesSquare className="w-4 h-4 shrink-0 text-[#16A34A]" />
            <span className="flex flex-col leading-tight">
              <span className="text-sm font-semibold">ABSU Connect 💚</span>
              <span className="text-xs font-normal text-slate-500">
                Find your people on campus.
              </span>
            </span>
          </button>

          <div ref={mobileDropdownRef} className="pt-1">
            <button
              type="button"
              aria-expanded={dashboardMenuOpen}
              aria-controls="mobile-dashboard-dropdown"
              onClick={() => setDashboardMenuOpen((open) => !open)}
              className={`w-full flex items-center justify-between px-3 py-2.5 min-h-[44px] text-sm font-semibold rounded-xl transition-colors ${
                dashboardMenuOpen || activePage.endsWith('dashboard')
                  ? 'bg-emerald-50 text-[#15803D]'
                  : 'text-[#16A34A] hover:bg-emerald-50/70'
              }`}
            >
              <span>My Dashboard</span>
              {dashboardMenuOpen ? (
                <ChevronUp className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" />
              )}
            </button>

            {dashboardMenuOpen && (
              <div
                id="mobile-dashboard-dropdown"
                className="mt-2 ml-2 pl-3 border-l-2 border-emerald-200 space-y-1"
              >
                {currentUser ? (
                  <>
                    <div className="px-2 py-1">
                      <p className="text-[11px] font-semibold text-[#16A34A]">
                        {roleSummaryLabel}
                      </p>
                      <p className="text-xs text-slate-500 truncate">{currentUser.fullName}</p>
                    </div>
                    {menuItems.map((item) => {
                      if (item.kind === 'logout') {
                        return (
                          <button
                            key="mobile-logout"
                            type="button"
                            onClick={() => handleSelectDashboardItem(item)}
                            className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-sm font-semibold text-rose-700 hover:bg-rose-50 rounded-xl text-left"
                          >
                            {renderMenuIcon(item.iconKey)}
                            <span>{item.label}</span>
                          </button>
                        );
                      }

                      const isActive =
                        activePage === item.page && currentDashboardSection === item.section;

                      return (
                        <button
                          key={`mobile-${item.page}-${item.section}`}
                          type="button"
                          onClick={() => handleSelectDashboardItem(item)}
                          className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 min-h-[44px] text-sm rounded-xl transition-colors text-left ${
                            isActive
                              ? 'bg-[#16A34A] text-white font-semibold'
                              : 'text-slate-700 hover:bg-emerald-50 hover:text-[#15803D]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            {renderMenuIcon(item.iconKey)}
                            <span className="truncate">{item.label}</span>
                          </span>
                          {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                            <span
                              className={`px-2 py-0.5 text-[11px] font-bold rounded-full tabular-nums shrink-0 ${
                                isActive
                                  ? 'bg-white text-[#15803D]'
                                  : 'bg-emerald-100 text-[#15803D]'
                              }`}
                            >
                              {item.badgeCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </>
                ) : (
                  <div className="p-2 space-y-2">
                    <p className="text-xs text-slate-600">
                      Sign in to access your dashboard options.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setDashboardMenuOpen(false);
                        setMobileMenuOpen(false);
                        setAuthModalOpen(true);
                      }}
                      className="w-full py-2.5 px-3 min-h-[44px] text-xs font-bold text-white bg-[#16A34A] rounded-xl"
                    >
                      Sign In or Switch Role
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
