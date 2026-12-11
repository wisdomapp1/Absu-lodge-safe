import React, { useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, FileText, ShieldCheck, X } from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import { PolicyWithVersions } from '../domain/policies';

export function PolicyReacceptanceModal() {
  const {
    currentUser,
    pendingReacceptancePolicies,
    recordPolicyAcceptances,
    openPoliciesPage,
    showToast,
  } = useMarketplace();

  const [acknowledged, setAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<PolicyWithVersions | null>(null);

  const versionIds = useMemo(
    () =>
      pendingReacceptancePolicies
        .map((p) => p.publishedVersion?.versionId)
        .filter((id): id is string => Boolean(id)),
    [pendingReacceptancePolicies]
  );

  if (!currentUser || pendingReacceptancePolicies.length === 0) {
    return null;
  }

  const handleAcceptAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acknowledged || versionIds.length === 0) return;

    setSubmitting(true);
    const res = await recordPolicyAcceptances({
      policyVersionIds: versionIds,
      acceptanceContext: 'policy_reacceptance',
    });
    setSubmitting(false);

    if (!res.ok) {
      showToast('error', res.error || 'Could not record policy acceptance.');
      return;
    }

    setAcknowledged(false);
    setPreviewDoc(null);
    showToast('success', 'Thank you. Updated policy acceptance has been recorded.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="policy-reacceptance-title"
      className="fixed inset-0 z-50 bg-black/70 flex items-start sm:items-center justify-center p-4 overflow-y-auto text-[#111827]"
    >
      <div className="bg-white rounded-2xl max-w-2xl w-full border border-slate-200 shadow-2xl overflow-hidden my-auto">
        <div className="bg-[#111827] text-white px-6 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#16A34A] shrink-0" />
            <div>
              <p className="text-[11px] font-semibold text-emerald-400 uppercase tracking-wide">
                Updated Policy Review Required
              </p>
              <h2 id="policy-reacceptance-title" className="text-lg font-display font-bold">
                Updated ABSU LodgeSafe Terms &amp; Policies
              </h2>
            </div>
          </div>
        </div>

        <form onSubmit={handleAcceptAll} className="p-6 space-y-5">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Material updates have been published to {pendingReacceptancePolicies.length}{' '}
                {pendingReacceptancePolicies.length === 1 ? 'policy' : 'policies'} relevant to your{' '}
                <span className="font-mono">{currentUser.role}</span> account.
              </p>
              <p className="mt-1 text-amber-900">
                Your earlier policy acceptance history remains preserved. Please review the updated version summary and confirm your acceptance to continue.
              </p>
            </div>
          </div>

          <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
            {pendingReacceptancePolicies.map((entry) => {
              const ver = entry.publishedVersion;
              if (!ver) return null;
              return (
                <div
                  key={entry.document.policyId}
                  className="border border-slate-200 rounded-xl p-4 space-y-2 bg-slate-50/70"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#16A34A] shrink-0" />
                      <h3 className="text-sm font-bold text-[#111827]">
                        {entry.document.title}
                      </h3>
                    </div>
                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-100 text-[#15803D]">
                      v{ver.versionNumber} · Effective {ver.effectiveDate}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    <strong>Summary of Changes:</strong> {ver.changeSummary || entry.document.summary}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(entry)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] hover:underline"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Read Full Updated Policy</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openPoliciesPage(entry.document.slug)}
                      className="text-xs font-medium text-slate-600 hover:underline"
                    >
                      Open in Policy Centre
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {previewDoc?.publishedVersion && (
            <div className="border border-emerald-200 bg-white rounded-xl p-4 space-y-3 max-h-60 overflow-y-auto">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <p className="text-xs font-bold text-[#111827]">
                  {previewDoc.document.title} (v{previewDoc.publishedVersion.versionNumber})
                </p>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                  aria-label="Close policy preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3 text-xs text-slate-700">
                {previewDoc.publishedVersion.sections.map((sec) => (
                  <div key={sec.id} className="space-y-1">
                    <p className="font-bold text-[#111827]">
                      {sec.number}. {sec.heading}
                    </p>
                    {sec.paragraphs.map((para, idx) => (
                      <p key={idx} className="leading-relaxed">
                        {para}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 cursor-pointer hover:border-[#16A34A]">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#16A34A]"
            />
            <span className="text-xs sm:text-sm font-medium text-[#111827]">
              I have reviewed and agree to the updated ABSU LodgeSafe policy version(s) listed above.
            </span>
          </label>

          <button
            type="submit"
            disabled={!acknowledged || submitting}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {submitting ? 'Recording Acceptance...' : 'Confirm & Accept Updated Policies'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
