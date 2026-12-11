import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Printer,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import {
  filterPoliciesForRole,
  POLICY_CATEGORIES,
  PolicyCategoryId,
  PolicyViewerRole,
} from '../domain/policies';

export function PoliciesView() {
  const {
    policies,
    policyFocusSlug,
    setPolicyFocusSlug,
    currentUser,
    myPolicyAcceptances,
    setActivePage,
  } = useMarketplace();

  const viewerRole: PolicyViewerRole = currentUser?.role ?? 'public';

  const visiblePolicies = useMemo(
    () => filterPoliciesForRole(policies, viewerRole),
    [policies, viewerRole]
  );

  const [viewMode, setViewMode] = useState<'library' | 'acceptances'>('library');
  const [selectedCategory, setSelectedCategory] = useState<PolicyCategoryId | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSlug, setActiveSlug] = useState<string>(() => {
    if (policyFocusSlug && visiblePolicies.some((p) => p.document.slug === policyFocusSlug)) {
      return policyFocusSlug;
    }
    return visiblePolicies[0]?.document.slug || 'terms-and-conditions';
  });

  useEffect(() => {
    if (policyFocusSlug && visiblePolicies.some((p) => p.document.slug === policyFocusSlug)) {
      setViewMode('library');
      setSelectedCategory('all');
      setSearchQuery('');
      setActiveSlug(policyFocusSlug);
      setPolicyFocusSlug(null);
    }
  }, [policyFocusSlug, visiblePolicies, setPolicyFocusSlug]);

  const filteredPolicies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visiblePolicies.filter(({ document, publishedVersion }) => {
      if (selectedCategory !== 'all' && document.category !== selectedCategory) return false;
      if (!q) return true;
      const inDoc =
        document.title.toLowerCase().includes(q) ||
        document.summary.toLowerCase().includes(q);
      const inSections = Boolean(
        publishedVersion?.sections.some(
          (s) =>
            s.heading.toLowerCase().includes(q) ||
            s.paragraphs.some((p) => p.toLowerCase().includes(q)) ||
            (s.bullets || []).some((b) => b.toLowerCase().includes(q))
        )
      );
      return inDoc || inSections;
    });
  }, [visiblePolicies, selectedCategory, searchQuery]);

  const selectedEntry = useMemo(() => {
    return (
      filteredPolicies.find((p) => p.document.slug === activeSlug) ||
      visiblePolicies.find((p) => p.document.slug === activeSlug) ||
      filteredPolicies[0] ||
      visiblePolicies[0] ||
      null
    );
  }, [filteredPolicies, visiblePolicies, activeSlug]);

  const selectedPublished = selectedEntry?.publishedVersion || null;

  const userHasAcceptedSelected = useMemo(() => {
    if (!currentUser || !selectedPublished) return false;
    return myPolicyAcceptances.some(
      (a) => a.policyVersionId === selectedPublished.versionId
    );
  }, [currentUser, selectedPublished, myPolicyAcceptances]);

  const jumpToSection = (sectionId: string) => {
    const el = document.getElementById(`policy-sec-${sectionId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6 text-[#111827]">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <button
          type="button"
          onClick={() => setActivePage('home')}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#16A34A] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Lodges</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {currentUser && (
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setViewMode('library')}
                className={`px-3 py-1.5 rounded-lg transition-colors ${
                  viewMode === 'library'
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-slate-600 hover:text-[#111827]'
                }`}
              >
                Policy Library ({visiblePolicies.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('acceptances')}
                className={`px-3 py-1.5 rounded-lg transition-colors inline-flex items-center gap-1.5 ${
                  viewMode === 'acceptances'
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-slate-600 hover:text-[#111827]'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>My Acceptances ({myPolicyAcceptances.length})</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="w-4 h-4" />
            <span>Print / Save PDF</span>
          </button>
        </div>
      </div>

      {/* Header Banner */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#16A34A]">
              <ShieldCheck className="w-4 h-4" />
              <span>ABSU LodgeSafe Legal & Compliance Policy Centre</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-display font-bold text-[#111827]">
              Terms, Conditions & User Agreements
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Structured legal, booking, verification, refund, privacy (NDPA 2023), and safety
              policies governing accommodation bookings around Abia State University (ABSU),
              Uturu.
            </p>
          </div>

          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 text-xs text-[#15803D] max-w-xs">
            <p className="font-bold mb-0.5">Student Rent Protection</p>
            <p className="leading-relaxed">
              Annual rent goes directly to verified landlords. Only the 10% Agent Fee and ₦3,000
              Inspection Fee are paid online via Paystack.
            </p>
          </div>
        </div>

        {viewMode === 'library' && (
          <div className="pt-2 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                  selectedCategory === 'all'
                    ? 'bg-[#111827] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                All Policies ({visiblePolicies.length})
              </button>
              {POLICY_CATEGORIES.map((cat) => {
                const count = visiblePolicies.filter((p) => p.document.category === cat.id).length;
                if (count === 0) return null;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                      selectedCategory === cat.id
                        ? 'bg-[#16A34A] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {cat.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search policies or clauses..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#16A34A]"
              />
            </div>
          </div>
        )}
      </div>

      {viewMode === 'acceptances' && currentUser ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-display font-bold text-[#111827]">
                My Policy Acceptance History
              </h2>
              <p className="text-xs text-slate-500">
                Immutable electronic acceptance records attached to {currentUser.fullName} (
                {currentUser.email}).
              </p>
            </div>
          </div>

          {myPolicyAcceptances.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
              No policy acceptances recorded yet on this account. Acceptances are automatically logged
              during registration, onboarding, booking checkout, and policy update prompts.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 pr-4 font-semibold">Policy Document</th>
                    <th className="py-2.5 pr-4 font-semibold">Version</th>
                    <th className="py-2.5 pr-4 font-semibold">Context</th>
                    <th className="py-2.5 pr-4 font-semibold">Reference</th>
                    <th className="py-2.5 font-semibold">Accepted At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {myPolicyAcceptances.map((acc) => (
                    <tr key={acc.acceptanceId} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4 font-semibold text-[#111827]">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSlug(acc.policySlug);
                            setViewMode('library');
                          }}
                          className="text-left hover:text-[#16A34A] hover:underline"
                        >
                          {acc.policyTitle}
                        </button>
                      </td>
                      <td className="py-3 pr-4 font-mono font-semibold text-emerald-700">
                        v{acc.versionNumber}
                      </td>
                      <td className="py-3 pr-4 capitalize text-slate-600">
                        {acc.acceptanceContext.replace(/_/g, ' ')}
                      </td>
                      <td className="py-3 pr-4 font-mono text-slate-500">
                        {acc.relatedEntityId || 'Account'}
                      </td>
                      <td className="py-3 text-slate-600">
                        {new Date(acc.acceptedAt).toLocaleString('en-NG')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Sidebar: Policy Navigation */}
          <aside className="lg:col-span-4 space-y-4 print:hidden">
            {/* Mobile quick dropdown */}
            <div className="lg:hidden bg-white rounded-2xl border border-slate-200 p-3">
              <label
                htmlFor="mobile-policy-select"
                className="block text-[11px] font-semibold text-slate-500 mb-1"
              >
                Select Policy Document
              </label>
              <select
                id="mobile-policy-select"
                value={selectedEntry?.document.slug || ''}
                onChange={(e) => setActiveSlug(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-slate-50"
              >
                {filteredPolicies.map(({ document, publishedVersion }) => (
                  <option key={document.policyId} value={document.slug}>
                    {document.documentNumber}. {document.title} (v{publishedVersion?.versionNumber || '1.0.0'})
                  </option>
                ))}
              </select>
            </div>

            {/* Desktop Policy List */}
            <div className="hidden lg:block bg-white rounded-3xl border border-slate-200 p-4 space-y-2">
              <div className="px-2 pb-2 border-b border-slate-100 flex items-center justify-between">
                <span className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>Policies Directory</span>
                </span>
                <span className="text-[11px] text-slate-500">{filteredPolicies.length} docs</span>
              </div>

              <div className="space-y-1 max-h-[70vh] overflow-y-auto pr-1">
                {filteredPolicies.length === 0 ? (
                  <p className="text-xs text-slate-500 p-3">No matching policies found.</p>
                ) : (
                  filteredPolicies.map(({ document, publishedVersion }) => {
                    const isSelected = selectedEntry?.document.policyId === document.policyId;
                    return (
                      <button
                        key={document.policyId}
                        type="button"
                        onClick={() => setActiveSlug(document.slug)}
                        className={`w-full text-left p-3 rounded-2xl border transition-colors ${
                          isSelected
                            ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                            : 'bg-white border-transparent hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-bold leading-snug">
                            {document.documentNumber}. {document.title}
                          </span>
                          <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                            v{publishedVersion?.versionNumber || '1.0.0'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                          {document.summary}
                        </p>
                        {document.hasPendingDecisions && (
                          <span className="inline-flex items-center gap-1 mt-1.5 text-[10px] font-semibold text-amber-700">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Pending Admin Confirmation Item</span>
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </aside>

          {/* Main Policy Reader */}
          <main className="lg:col-span-8">
            {!selectedEntry || !selectedPublished ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center text-sm text-slate-500">
                Select a policy document to read its published terms.
              </div>
            ) : (
              <article className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-6">
                {/* Document Metadata Header */}
                <div className="pb-5 border-b border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#16A34A]">
                      <FileText className="w-3.5 h-3.5" />
                      <span>
                        Document {selectedEntry.document.documentNumber} ·{' '}
                        {POLICY_CATEGORIES.find((c) => c.id === selectedEntry.document.category)
                          ?.label || 'Policy'}
                      </span>
                    </span>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 font-mono font-bold text-[#15803D]">
                        Version {selectedPublished.versionNumber}
                      </span>
                      {userHasAcceptedSelected && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A]" />
                          <span>Accepted by You</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <h2 className="text-xl sm:text-2xl font-display font-bold text-[#111827]">
                    {selectedEntry.document.title}
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {selectedEntry.document.summary}
                  </p>

                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        Effective Date: <strong className="text-slate-700">{selectedPublished.effectiveDate}</strong>
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        Last Updated: <strong className="text-slate-700">{selectedPublished.lastUpdated}</strong>
                      </span>
                    </span>
                  </div>
                </div>

                {/* Pending Admin Confirmation Flag */}
                {selectedEntry.document.hasPendingDecisions && (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-amber-900">
                        Notice: Section Flagged [Pending Admin Confirmation]
                      </p>
                      <p className="text-xs text-amber-800 leading-relaxed">
                        {selectedEntry.document.pendingDecisionNotes ||
                          'Selected operational parameters in this policy are awaiting final written confirmation by ABSU LodgeSafe Administration.'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Table of Contents for Document */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2 print:hidden">
                  <p className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Table of Contents
                  </p>
                  <div className="grid sm:grid-cols-2 gap-1.5">
                    {selectedPublished.sections.map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => jumpToSection(sec.id)}
                        className="text-left text-xs text-slate-700 hover:text-[#16A34A] hover:underline py-0.5 flex items-start gap-1.5"
                      >
                        <span className="font-mono font-semibold text-slate-500">{sec.number}</span>
                        <span>{sec.heading}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Sections Body */}
                <div className="space-y-6">
                  {selectedPublished.sections.map((sec) => (
                    <section
                      key={sec.id}
                      id={`policy-sec-${sec.id}`}
                      className={`scroll-mt-24 space-y-2.5 ${
                        sec.pendingConfirmation
                          ? 'p-4 rounded-2xl border border-amber-200 bg-amber-50/40'
                          : ''
                      }`}
                    >
                      <h3 className="text-base font-display font-bold text-[#111827] flex items-baseline gap-2">
                        <span className="font-mono text-sm text-[#16A34A]">{sec.number}</span>
                        <span>{sec.heading}</span>
                      </h3>
                      {sec.paragraphs.map((p, idx) => (
                        <p key={idx} className="text-sm text-slate-700 leading-relaxed">
                          {p}
                        </p>
                      ))}
                      {sec.bullets && sec.bullets.length > 0 && (
                        <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                          {sec.bullets.map((b, bIdx) => (
                            <li key={bIdx} className="leading-relaxed">
                              {b}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  ))}
                </div>

                {/* Version History Summary */}
                <div className="pt-5 border-t border-slate-200 space-y-2">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Document Version History
                  </h4>
                  <div className="space-y-1.5">
                    {selectedEntry.versions
                      .filter((v) => v.status !== 'draft')
                      .map((v) => (
                        <div
                          key={v.versionId}
                          className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[#111827]">
                              v{v.versionNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md font-semibold text-[10px] ${
                                v.status === 'published'
                                  ? 'bg-emerald-100 text-[#15803D]'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {v.status === 'published' ? 'Active Published' : 'Retired'}
                            </span>
                            <span className="text-slate-600">{v.changeSummary}</span>
                          </div>
                          <span className="text-slate-500">Effective {v.effectiveDate}</span>
                        </div>
                      ))}
                  </div>
                </div>
              </article>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
