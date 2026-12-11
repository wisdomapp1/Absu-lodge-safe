import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import heroCampusImg from '../assets/images/hero_absu_campus_lodge_1795094436025.jpg';
import { formatNairaFromKobo, nairaToKobo } from '../domain/finance';
import { isSuperAdminRole, LocationArea, PropertyCategory } from '../domain/types';
import {
  RENT_PROTECTION_RULE_COPY,
  resolveRentProtectionRuleCta,
} from '../domain/rentProtectionRule';
import { POLICY_FOOTER_CATEGORIES, SEED_POLICIES_WITH_VERSIONS } from '../data/policies';
import { RENT_PROTECTION_BANNER_TEXT } from '../domain/validation';
import { LodgeCard } from './LodgeCard';

const LOCATIONS: Array<LocationArea | 'All'> = [
  'All',
  'School Gate',
  'ABSU Gate',
  'Uturu',
  'Okigwe Road',
  'Back Gate',
  'Inside School',
];

const CATEGORIES: Array<PropertyCategory | 'All'> = [
  'All',
  'Self Contain',
  'Single Room',
  '2 Bedroom',
  '3 Bedroom',
  'Face Me I Face You',
];

export function MarketplaceHome() {
  const {
    properties,
    agents,
    settings,
    openPropertyDetails,
    announcements,
    setActivePage,
    openPoliciesPage,
    policies,
    navigateToHomeSection,
    setAuthModalOpen,
    currentUser,
    authReady,
    isLoadingData,
    dataError,
    retryDataSync,
  } = useMarketplace();

  const rentProtectionCta = resolveRentProtectionRuleCta({
    authReady,
    currentUser,
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [locationFilter, setLocationFilter] = useState<LocationArea | 'All'>('All');
  const [categoryFilter, setCategoryFilter] = useState<PropertyCategory | 'All'>('All');
  const [minRentNaira, setMinRentNaira] = useState('');
  const [maxRentNaira, setMaxRentNaira] = useState('');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [sortBy, setSortBy] = useState<'newest' | 'lowest'>('newest');

  const publicProperties = useMemo(
    () =>
      properties.filter(
        (p) => p.lodgeStatus === 'Approved' || p.verificationStatus === 'SUG Verified'
      ),
    [properties]
  );

  const featuredLodges = useMemo(
    () =>
      publicProperties.filter(
        (p) => p.featured && p.availabilityStatus === 'Available'
      ),
    [publicProperties]
  );

  const availableCategories = useMemo(() => {
    const dynamicTypes = new Set<string>(CATEGORIES);
    for (const prop of publicProperties) {
      const label = (prop.accommodationType || prop.category || '').trim();
      if (label) dynamicTypes.add(label);
    }
    return Array.from(dynamicTypes);
  }, [publicProperties]);

  const filteredLodges = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const minKobo = minRentNaira ? nairaToKobo(Number(minRentNaira)) : 0;
    const maxKobo = maxRentNaira ? nairaToKobo(Number(maxRentNaira)) : Number.MAX_SAFE_INTEGER;

    const list = publicProperties.filter((p) => {
      const propType = (p.accommodationType || p.category || '').trim();
      if (locationFilter !== 'All' && p.locationArea !== locationFilter) return false;
      if (categoryFilter !== 'All' && propType.toLowerCase() !== categoryFilter.toLowerCase()) {
        return false;
      }
      if (onlyAvailable && p.availableRooms <= 0) return false;
      if (p.yearlyRentKobo < minKobo || p.yearlyRentKobo > maxKobo) return false;
      if (
        q &&
        !p.title.toLowerCase().includes(q) &&
        !p.locationArea.toLowerCase().includes(q) &&
        !propType.toLowerCase().includes(q) &&
        !p.description.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (sortBy === 'lowest') {
      return [...list].sort((a, b) => a.yearlyRentKobo - b.yearlyRentKobo);
    }
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [
    publicProperties,
    searchQuery,
    locationFilter,
    categoryFilter,
    onlyAvailable,
    minRentNaira,
    maxRentNaira,
    sortBy,
  ]);

  const resetFilters = () => {
    setSearchQuery('');
    setLocationFilter('All');
    setCategoryFilter('All');
    setMinRentNaira('');
    setMaxRentNaira('');
    setOnlyAvailable(false);
    setSortBy('newest');
  };

  const getAgentMeta = (agentId: string, agentUid: string) =>
    agents.find((a) => a.agentId === agentId || a.ownerUid === agentUid);

  const totalOpenRooms = useMemo(
    () =>
      publicProperties.reduce(
        (sum, p) => sum + (p.rooms?.filter((r) => r.status === 'Available').length ?? p.availableRooms),
        0
      ),
    [publicProperties]
  );

  return (
    <div className="bg-white">
      {/* Slim Official Protection Banner */}
      <div className="bg-[#111827] text-emerald-50 text-xs py-2 px-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">{RENT_PROTECTION_BANNER_TEXT}</p>
          <button
            type="button"
            onClick={() => setActivePage('policies')}
            className="underline hover:text-white whitespace-nowrap shrink-0"
          >
            Governance &amp; Policies
          </button>
        </div>
      </div>

      {/* Hero Section */}
      <section className="border-b border-slate-200 bg-slate-50/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-14">
          <div className="grid lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <p className="text-xs font-semibold tracking-wide text-[#15803D]">
                  Abia State University · Uturu · Direct Online Student Accommodation
                </p>
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-display font-bold tracking-tight text-[#111827] leading-[1.12] [text-wrap:balance]">
                  Book Your ABSU Lodge Online. Lock Your Room. Pay Landlord Direct.
                </h1>
                <p className="text-base text-slate-600 max-w-2xl leading-relaxed">
                  Browse SUG-approved Uturu lodges with individual room availability, walkthrough videos, and Google Maps walking directions. Pay ONLY Platform Charges ({settings.agentCommissionPct}% Agent Fee + {formatNairaFromKobo(settings.infrastructureFeeKobo + settings.inspectionFeeKobo)} Inspection Fee) online to lock your room for {settings.reservationWindowMinutes} minutes—then transfer Annual Rent directly to the unlocked verified landlord bank account. Physical inspection is optional.
                </p>
              </div>

              {/* Search Accommodation Bar */}
              <div className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-col sm:flex-row gap-3">
                <div className="flex-1 flex items-center gap-2.5 px-3 py-2.5 bg-slate-50 rounded-xl border border-slate-200">
                  <Search className="w-4 h-4 text-slate-500 shrink-0" />
                  <label htmlFor="hero-lodge-search" className="sr-only">
                    Search ABSU lodges
                  </label>
                  <input
                    id="hero-lodge-search"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search lodge name, School Gate, Self Contain..."
                    className="w-full bg-transparent text-sm text-[#111827] placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Filter by ABSU location"
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value as LocationArea | 'All')}
                  className="px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#16A34A]"
                >
                  {LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc === 'All' ? 'All Uturu Areas' : loc}
                    </option>
                  ))}
                </select>
                <a
                  href="#lodges-catalog"
                  className="min-h-[48px] px-6 py-3 text-sm font-semibold text-white bg-[#16A34A] rounded-xl hover:bg-[#15803D] transition-colors inline-flex items-center justify-center whitespace-nowrap shrink-0"
                >
                  Find Lodges
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-sm">
                {!currentUser ? (
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="min-h-[48px] px-5 py-2.5 font-semibold text-[#15803D] bg-emerald-50 border border-emerald-200 rounded-xl hover:bg-emerald-100 transition-colors"
                  >
                    Student &amp; Agent Sign In
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setActivePage(
                        currentUser.role === 'student'
                          ? 'student-dashboard'
                          : currentUser.role === 'agent'
                          ? 'agent-dashboard'
                          : isSuperAdminRole(currentUser.role)
                          ? 'tech-dashboard'
                          : 'sug-dashboard'
                      )
                    }
                    className="min-h-[48px] px-5 py-2.5 font-semibold text-[#15803D] bg-emerald-50 border border-emerald-200 rounded-xl hover:bg-emerald-100 transition-colors"
                  >
                    Open My Dashboard
                  </button>
                )}
                <span className="text-slate-600 text-xs">
                  Platform charges: <strong className="font-mono text-[#111827]">{settings.agentCommissionPct}% Agent Fee + {formatNairaFromKobo(settings.infrastructureFeeKobo + settings.inspectionFeeKobo)} Inspection Fee</strong> · {settings.reservationWindowMinutes}-min room lock · Inspection optional
                </span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="relative h-64 sm:h-80 lg:h-full rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={heroCampusImg}
                  alt="Verified student residential lodge near ABSU Uturu"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent pt-12 p-5 text-white">
                  <p className="text-xs font-semibold text-emerald-300">
                    Direct Bank Unlock · Book From Your Phone
                  </p>
                  <p className="text-sm font-semibold mt-0.5 text-white">
                    Pay Platform Charges online to lock your exact room unit, unlock verified landlord bank details, and pay rent directly.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* 4-Column Trust Strip below hero */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-8 pt-8 border-t border-slate-200">
            <div>
              <p className="text-xs text-slate-500">Approved Inventory</p>
              <p className="text-xl font-display font-bold text-[#111827] tabular-nums mt-0.5">
                {publicProperties.length} Lodges · {totalOpenRooms} Rooms
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Platform Charges</p>
              <p className="text-xl font-mono font-bold text-[#15803D] tabular-nums mt-0.5">
                {settings.agentCommissionPct}% Agent Fee + {formatNairaFromKobo(settings.infrastructureFeeKobo + settings.inspectionFeeKobo)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Atomic Room Lock</p>
              <p className="text-xl font-display font-bold text-[#111827] tabular-nums mt-0.5">
                {settings.reservationWindowMinutes} Mins Hold
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Annual Rent Flow</p>
              <p className="text-xl font-display font-bold text-[#111827] mt-0.5">
                Direct to Landlord
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Error Banner with Retry if live data sync failed */}
      {dataError && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-900">
            <span>{dataError}</span>
            <button
              type="button"
              onClick={retryDataSync}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-800 text-white font-semibold rounded-xl hover:bg-rose-900"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Sync</span>
            </button>
          </div>
        </section>
      )}

      {/* Latest SUG Announcement */}
      {announcements[0] && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-8">
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#15803D]">
                {announcements[0].publishedBy} · {announcements[0].createdAt.slice(0, 10)}
              </p>
              <h2 className="text-sm font-semibold text-[#111827]">{announcements[0].title}</h2>
              <p className="text-xs text-slate-700 leading-relaxed">{announcements[0].body}</p>
            </div>
            <button
              type="button"
              onClick={() => setActivePage('policies')}
              className="text-xs font-semibold text-[#15803D] underline whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              Read Safety Rules
            </button>
          </div>
        </section>
      )}

      {/* Featured Verified Lodges */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="text-2xl font-display font-bold text-[#111827]">
              Featured SUG-Approved Lodges
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Verified listings with individual room units, road media, and verified landlord bank accounts on file.
            </p>
          </div>
        </div>
        {isLoadingData ? (
          <div className="grid md:grid-cols-3 gap-6">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-96 bg-slate-100 rounded-2xl animate-pulse border border-slate-200" />
            ))}
          </div>
        ) : featuredLodges.length === 0 ? (
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-8 text-center space-y-1.5">
            <p className="text-sm font-semibold text-[#111827]">
              No lodges available yet. Please check back later.
            </p>
            <p className="text-xs text-slate-500">
              Verified SUG-approved Uturu lodges will appear here as soon as agents publish live units.
            </p>
          </div>
        ) : (
          <div className="grid md:grid-cols-3 gap-6">
            {featuredLodges.map((prop) => {
              const ag = getAgentMeta(prop.agentId, prop.agentUid);
              return (
                <LodgeCard
                  key={prop.propertyId}
                  property={prop}
                  settings={settings}
                  agentRating={ag?.rating}
                  agentVerified={ag?.status === 'Approved'}
                  onViewDetails={openPropertyDetails}
                />
              );
            })}
          </div>
        )}
      </section>

      {/* Main Filterable Accommodation Catalog */}
      <section id="lodges-catalog" className="scroll-mt-20 border-t border-slate-200 bg-slate-50/50 py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-display font-bold text-[#111827]">
                Browse All ABSU Accommodation
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Filter by Uturu location, room type, annual rent budget, and availability.
              </p>
            </div>
            <div className="flex items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyAvailable}
                  onChange={(e) => setOnlyAvailable(e.target.checked)}
                  className="accent-[#16A34A]"
                />
                <span>Available rooms only</span>
              </label>
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-semibold text-[#15803D] hover:underline"
              >
                Reset Filters
              </button>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label htmlFor="filter-location" className="block text-xs font-medium text-slate-600 mb-1">
                Location
              </label>
              <select
                id="filter-location"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value as LocationArea | 'All')}
                className="w-full px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-[#111827]"
              >
                {LOCATIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-category" className="block text-xs font-medium text-slate-600 mb-1">
                Lodge Type
              </label>
              <select
                id="filter-category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as PropertyCategory | 'All')}
                className="w-full px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-[#111827]"
              >
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-min-rent" className="block text-xs font-medium text-slate-600 mb-1">
                Min Annual Rent (₦)
              </label>
              <input
                id="filter-min-rent"
                type="number"
                min={0}
                value={minRentNaira}
                onChange={(e) => setMinRentNaira(e.target.value)}
                placeholder="e.g. 90000"
                className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl text-[#111827]"
              />
            </div>

            <div>
              <label htmlFor="filter-max-rent" className="block text-xs font-medium text-slate-600 mb-1">
                Max Annual Rent (₦)
              </label>
              <input
                id="filter-max-rent"
                type="number"
                min={0}
                value={maxRentNaira}
                onChange={(e) => setMaxRentNaira(e.target.value)}
                placeholder="e.g. 450000"
                className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl text-[#111827]"
              />
            </div>

            <div>
              <label htmlFor="sort-lodges" className="block text-xs font-medium text-slate-600 mb-1">
                Sort Lodges
              </label>
              <select
                id="sort-lodges"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'newest' | 'lowest')}
                className="w-full px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-[#111827]"
              >
                <option value="newest">Newest Approved</option>
                <option value="lowest">Lowest Annual Rent</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Showing <strong className="text-[#111827] tabular-nums">{filteredLodges.length}</strong> approved lodges
            </span>
            <span>Pending &amp; unapproved lodges stay hidden until SUG Admin verification.</span>
          </div>

          {publicProperties.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
              <p className="text-base font-semibold text-[#111827]">
                No lodges available yet. Please check back later.
              </p>
              <p className="text-sm text-slate-600">
                Approved student accommodations around ABSU Uturu will display here once verified by SUG.
              </p>
            </div>
          ) : filteredLodges.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
              <p className="text-base font-semibold text-[#111827]">
                No lodges match your current filters
              </p>
              <p className="text-sm text-slate-600">
                Try clearing your rent range or switching Uturu location filters.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-[48px] px-5 py-2.5 text-xs font-semibold text-white bg-[#16A34A] rounded-xl hover:bg-[#15803D]"
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredLodges.map((prop) => {
                const ag = getAgentMeta(prop.agentId, prop.agentUid);
                return (
                  <LodgeCard
                    key={prop.propertyId}
                    property={prop}
                    settings={settings}
                    agentRating={ag?.rating}
                    agentVerified={ag?.status === 'Approved'}
                    onViewDetails={openPropertyDetails}
                  />
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* How Direct Online Booking Works + Student Safety */}
      <section id="how-it-works" className="scroll-mt-20 max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-12">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-display font-bold text-[#111827]">
            How Direct Online Room Booking Works
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Book your exact room from your phone without compulsory travel. Platform Charges ({settings.agentCommissionPct}% Agent Fee + {formatNairaFromKobo(settings.infrastructureFeeKobo + settings.inspectionFeeKobo)} Inspection Fee) are collected online; Annual Rent goes directly to the verified landlord.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          <div className="border border-slate-200 rounded-2xl p-5 space-y-2.5 bg-white">
            <Building2 className="w-5 h-5 text-[#16A34A]" />
            <h3 className="text-base font-display font-semibold text-[#111827]">
              01. Pick Lodge &amp; Specific Room
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Inspect categorized photos, walkthrough videos, Google Maps directions from ABSU Gate, and choose an individual room unit (e.g. Room 101).
            </p>
          </div>
          <div className="border border-slate-200 rounded-2xl p-5 space-y-2.5 bg-white">
            <Lock className="w-5 h-5 text-[#16A34A]" />
            <h3 className="text-base font-display font-semibold text-[#111827]">
              02. Pay Platform Charges ({settings.reservationWindowMinutes}m Lock)
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Pay {settings.agentCommissionPct}% Agent Fee + {formatNairaFromKobo(settings.infrastructureFeeKobo + settings.inspectionFeeKobo)} Inspection Fee via Paystack to lock your room for {settings.reservationWindowMinutes} minutes.
            </p>
          </div>
          <div className="border border-slate-200 rounded-2xl p-5 space-y-2.5 bg-white">
            <CreditCard className="w-5 h-5 text-[#16A34A]" />
            <h3 className="text-base font-display font-semibold text-[#111827]">
              03. Transfer Rent Direct to Landlord
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Verified Landlord Bank Details unlock immediately. Transfer Annual Rent straight to the landlord and submit your transfer reference.
            </p>
          </div>
          <div className="border border-slate-200 rounded-2xl p-5 space-y-2.5 bg-white">
            <CheckCircle2 className="w-5 h-5 text-[#16A34A]" />
            <h3 className="text-base font-display font-semibold text-[#111827]">
              04. Landlord Confirms Room Occupied
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              The landlord confirms receipt via a single-use link (no login needed), marking your room Occupied and issuing official receipts.
            </p>
          </div>
        </div>

        {/* Student Safety Box */}
        <div className="bg-[#111827] text-white rounded-2xl p-6 sm:p-8 grid lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-8 space-y-2.5">
            <div className="inline-flex items-center gap-2 text-emerald-400 text-xs font-semibold">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{RENT_PROTECTION_RULE_COPY.eyebrow}</span>
            </div>
            <h3 className="text-xl font-display font-bold">
              {RENT_PROTECTION_RULE_COPY.headline}
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              {RENT_PROTECTION_RULE_COPY.unlockDetail}
            </p>
            <p className="text-sm text-slate-300 leading-relaxed">
              {RENT_PROTECTION_RULE_COPY.disputeDetail}
            </p>
          </div>
          <div className="lg:col-span-4 flex flex-wrap lg:justify-end gap-3">
            <button
              type="button"
              onClick={() => openPoliciesPage('refund-cancellation-and-dispute-policy')}
              className="min-h-[48px] px-4 py-2.5 text-xs font-semibold bg-white text-[#111827] rounded-xl hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              Read Refund Policy
            </button>
            {rentProtectionCta.status === 'loading' ? (
              <div
                role="status"
                aria-live="polite"
                aria-busy="true"
                className="min-h-[48px] px-4 py-2.5 text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-700 rounded-xl inline-flex items-center gap-2 whitespace-nowrap"
              >
                <span className="w-3.5 h-3.5 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin shrink-0" />
                <span>{rentProtectionCta.label}</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (rentProtectionCta.action === 'open-auth') {
                    setAuthModalOpen(true);
                  } else if (rentProtectionCta.action === 'browse-lodges') {
                    navigateToHomeSection(rentProtectionCta.targetSectionId);
                  } else {
                    setActivePage(rentProtectionCta.targetPage);
                  }
                }}
                className="min-h-[48px] px-4 py-2.5 text-xs font-semibold bg-[#16A34A] text-white rounded-xl hover:bg-[#15803D] transition-colors whitespace-nowrap"
              >
                {rentProtectionCta.label}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8 text-sm">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <div className="space-y-2">
              <p className="font-display font-bold text-[#16A34A] text-base">ABSU LodgeSafe</p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Official Accommodation Marketplace owned by the Abia State University Students’ Union Government (SUG), Uturu, Abia State.
              </p>
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-[#111827] text-xs uppercase tracking-wide">
                Uturu Locations
              </p>
              <ul className="space-y-1 text-xs text-slate-600">
                <li>School Gate · ABSU Gate</li>
                <li>Uturu · Okigwe Road · Back Gate</li>
              </ul>
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-[#111827] text-xs uppercase tracking-wide">
                Policy Centre
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Review all public Terms, Privacy, Booking, Refund, Inspection, and Safety policies in one structured centre.
              </p>
              <button
                type="button"
                onClick={() => openPoliciesPage('terms-and-conditions')}
                className="inline-flex items-center text-xs font-semibold text-[#15803D] hover:text-[#16A34A] underline"
              >
                Open Full Policy Centre
              </button>
            </div>
            <div className="space-y-2">
              <p className="font-semibold text-[#111827] text-xs uppercase tracking-wide">
                SUG Secretariat Support
              </p>
              <p className="text-xs text-slate-600">
                SUG Secretariat, Abia State University, Uturu
              </p>
              <p className="text-xs text-slate-600 font-mono">support@absulodgesafe.ng</p>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-6 grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {POLICY_FOOTER_CATEGORIES.map((cat) => {
              const sourceList = policies.length > 0 ? policies : SEED_POLICIES_WITH_VERSIONS;
              return (
                <div key={cat.id} className="space-y-2">
                  <p className="font-semibold text-[#111827] text-xs uppercase tracking-wide">
                    {cat.title}
                  </p>
                  <ul className="space-y-1.5 text-xs text-slate-600">
                    {cat.slugs.map((slug) => {
                      const found = sourceList.find((p) => p.document.slug === slug);
                      const label = found?.document.title || slug;
                      return (
                        <li key={slug}>
                          <button
                            type="button"
                            onClick={() => openPoliciesPage(slug)}
                            className="text-left hover:text-[#16A34A] underline"
                          >
                            {label}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      </footer>
    </div>
  );
}
