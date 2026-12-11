import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Info,
  ShieldCheck,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import { filterPoliciesForRole } from '../domain/policies';

export function AgentPoliciesPanel() {
  const { policies, currentUser, myPolicyAcceptances, recordPolicyAcceptances, showToast } =
    useMarketplace();

  const agentPolicies = useMemo(
    () => filterPoliciesForRole(policies, 'agent'),
    [policies]
  );

  const [selectedSlug, setSelectedSlug] = useState<string>('agent-code-of-conduct');
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const selectedEntry = useMemo(
    () =>
      agentPolicies.find((p) => p.document.slug === selectedSlug) || agentPolicies[0] || null,
    [agentPolicies, selectedSlug]
  );

  const handleAcknowledge = async (versionId: string, title: string) => {
    setSubmittingId(versionId);
    const res = await recordPolicyAcceptances({
      policyVersionIds: [versionId],
      acceptanceContext: 'agent_onboarding',
    });
    setSubmittingId(null);
    if (!res.ok) {
      showToast('error', res.error || 'Could not record acknowledgement.');
    } else {
      showToast('success', `Recorded acceptance of "${title}".`);
    }
  };

  return (
    <div className="space-y-6 text-[#111827]">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#16A34A] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>Agent Compliance & Guidelines (Read-Only)</span>
            </p>
            <h2 className="text-xl font-display font-bold text-[#111827]">
              ABSU LodgeSafe Agent Policies & Commission Rules
            </h2>
            <p className="text-xs text-slate-600 max-w-2xl">
              Review all ethical listing requirements, Landlord verification & bank lock standards,
              and your Agent Fee revenue share before submitting lodges.
            </p>
          </div>

          <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs text-[#15803D] max-w-sm">
            <p className="font-bold">Agent Fee Split Reminder (Confidential)</p>
            <p className="mt-0.5 leading-relaxed">
              Your verified earnings equal <strong>40% of the 10% Agent Fee</strong> per completed
              48-hour hold booking (35% ABSU SUG Treasury, 25% Technical Team; ₦3,000 Inspection Fee
              excluded). Never share internal split terms with students.
            </p>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <p className="text-xs font-bold text-slate-700 px-1 pb-2 border-b border-slate-100">
            Agent-Applicable Policies ({agentPolicies.length})
          </p>
          <div className="space-y-1 max-h-[65vh] overflow-y-auto pr-1">
            {agentPolicies.map(({ document, publishedVersion }) => {
              const accepted =
                Boolean(publishedVersion) &&
                myPolicyAcceptances.some(
                  (a) => a.policyVersionId === publishedVersion?.versionId
                );
              const active = selectedEntry?.document.policyId === document.policyId;
              return (
                <button
                  key={document.policyId}
                  type="button"
                  onClick={() => setSelectedSlug(document.slug)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors ${
                    active
                      ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                      : 'bg-white border-transparent hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-bold leading-snug">
                      {document.documentNumber}. {document.title}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                      v{publishedVersion?.versionNumber || '1.0.0'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                    {document.isMandatoryListing && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold text-[10px]">
                        Listing Mandatory
                      </span>
                    )}
                    {accepted && (
                      <span className="inline-flex items-center gap-1 text-[#16A34A] font-semibold">
                        <CheckCircle2 className="w-3 h-3" />
                        Accepted
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
          {selectedEntry && selectedEntry.publishedVersion ? (
            <>
              <div className="pb-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#16A34A] flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    <span>
                      Version {selectedEntry.publishedVersion.versionNumber} · Effective{' '}
                      {selectedEntry.publishedVersion.effectiveDate}
                    </span>
                  </p>
                  <h3 className="text-lg font-display font-bold text-[#111827] mt-1">
                    {selectedEntry.document.title}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">{selectedEntry.document.summary}</p>
                </div>

                {currentUser &&
                  !myPolicyAcceptances.some(
                    (a) => a.policyVersionId === selectedEntry.publishedVersion?.versionId
                  ) && (
                    <button
                      type="button"
                      disabled={submittingId === selectedEntry.publishedVersion.versionId}
                      onClick={() =>
                        void handleAcknowledge(
                          selectedEntry.publishedVersion!.versionId,
                          selectedEntry.document.title
                        )
                      }
                      className="px-3.5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold disabled:opacity-60"
                    >
                      {submittingId === selectedEntry.publishedVersion.versionId
                        ? 'Recording...'
                        : 'Acknowledge Current Version'}
                    </button>
                  )}
              </div>

              {selectedEntry.document.hasPendingDecisions && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex items-start gap-2.5 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    {selectedEntry.document.pendingDecisionNotes ||
                      'Some provisions remain [Pending Admin Confirmation].'}
                  </span>
                </div>
              )}

              <div className="space-y-5">
                {selectedEntry.publishedVersion.sections.map((sec) => (
                  <div key={sec.id} className="space-y-2">
                    <h4 className="text-sm font-bold text-[#111827]">
                      {sec.number} {sec.heading}
                    </h4>
                    {sec.paragraphs.map((p, i) => (
                      <p key={i} className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                        {p}
                      </p>
                    ))}
                    {sec.bullets && sec.bullets.length > 0 && (
                      <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-slate-700">
                        {sec.bullets.map((b, j) => (
                          <li key={j}>{b}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
                <Info className="w-4 h-4 shrink-0" />
                <span>
                  Policy drafting and publishing are managed strictly by authorized ABSU SUG and
                  Technical Administrators.
                </span>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">Select a policy to read.</p>
          )}
        </div>
      </div>
    </div>
  );
}
