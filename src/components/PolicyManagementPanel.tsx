import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Edit3,
  Eye,
  FilePlus2,
  GitBranch,
  History,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import {
  canManagePolicyDocument,
  POLICY_CATEGORIES,
  PolicyAudienceRole,
  PolicyCategoryId,
  PolicyGovernanceOwner,
  PolicySection,
  PolicyWithVersions,
  suggestNextVersionNumber,
  validateNextVersionNumber,
  validatePolicyVersionContent,
} from '../domain/policies';
import { isSuperAdminRole } from '../domain/types';

export function PolicyManagementPanel() {
  const {
    policies,
    policyAuditLogs,
    policyAcceptanceStats,
    currentUser,
    managePolicyAsAdmin,
    showToast,
  } = useMarketplace();

  const [tab, setTab] = useState<'policies' | 'audit'>('policies');
  const [selectedPolicyId, setSelectedPolicyId] = useState<string>(
    policies[0]?.document.policyId || 'pol_01_terms'
  );
  const [busyAction, setBusyAction] = useState(false);

  // Create New Policy Form
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newCategory, setNewCategory] = useState<PolicyCategoryId>('legal_general');
  const [newOwner, setNewOwner] = useState<PolicyGovernanceOwner>('tech_admin');
  const [newAudiencePublic, setNewAudiencePublic] = useState(true);
  const [newMandatorySignup, setNewMandatorySignup] = useState(false);
  const [newMandatoryBooking, setNewMandatoryBooking] = useState(false);
  const [newFirstHeading, setNewFirstHeading] = useState('Purpose and Scope');
  const [newFirstParagraph, setNewFirstParagraph] = useState('');

  // Draft Editor State
  const [editingVersionId, setEditingVersionId] = useState<string | null>(null);
  const [draftSections, setDraftSections] = useState<PolicySection[]>([]);
  const [draftEffectiveDate, setDraftEffectiveDate] = useState('');
  const [draftChangeSummary, setDraftChangeSummary] = useState('');
  const [draftRequiresReacceptance, setDraftRequiresReacceptance] = useState(false);
  const [draftPendingDecision, setDraftPendingDecision] = useState(false);
  const [draftPendingNotes, setDraftPendingNotes] = useState('');

  // Preview & Publish Confirmation Modals
  const [previewMode, setPreviewMode] = useState(false);
  const [publishConfirmModalOpen, setPublishConfirmModalOpen] = useState(false);
  const [publishEffectiveDate, setPublishEffectiveDate] = useState('');
  const [publishRequiresReacceptance, setPublishRequiresReacceptance] = useState(false);

  const selectedEntry: PolicyWithVersions | null = useMemo(
    () =>
      policies.find((p) => p.document.policyId === selectedPolicyId) || policies[0] || null,
    [policies, selectedPolicyId]
  );

  const permission = selectedEntry
    ? canManagePolicyDocument(currentUser?.role, selectedEntry.document)
    : { canEdit: false, canPublish: false, reason: '' };

  const selectedStat = useMemo(
    () =>
      policyAcceptanceStats.find((s) => s.policyId === selectedEntry?.document.policyId) || null,
    [policyAcceptanceStats, selectedEntry]
  );

  const openDraftEditor = (entry: PolicyWithVersions) => {
    if (!entry.draftVersion) return;
    setEditingVersionId(entry.draftVersion.versionId);
    setDraftSections(
      entry.draftVersion.sections.map((s) => ({
        ...s,
        paragraphs: [...s.paragraphs],
        bullets: s.bullets ? [...s.bullets] : [],
      }))
    );
    setDraftEffectiveDate(entry.draftVersion.effectiveDate);
    setDraftChangeSummary(entry.draftVersion.changeSummary);
    setDraftRequiresReacceptance(entry.draftVersion.requiresReacceptance);
    setDraftPendingDecision(entry.document.hasPendingDecisions);
    setDraftPendingNotes(entry.document.pendingDecisionNotes || '');
    setPreviewMode(false);
  };

  const handleCreateNewDraftVersion = async () => {
    if (!selectedEntry) return;
    const suggested = suggestNextVersionNumber(selectedEntry.versions);
    const verCheck = validateNextVersionNumber(suggested, selectedEntry.versions);
    if (!verCheck.valid) {
      showToast('error', verCheck.error || 'Cannot suggest version number.');
      return;
    }

    setBusyAction(true);
    const res = await managePolicyAsAdmin({
      action: 'create_version',
      policyId: selectedEntry.document.policyId,
      versionNumber: suggested,
      effectiveDate: new Date().toISOString().slice(0, 10),
      changeSummary: `Draft v${suggested} prepared from published baseline.`,
      requiresReacceptance: false,
      sections: selectedEntry.publishedVersion?.sections || [],
    });
    setBusyAction(false);

    if (!res.ok) {
      showToast('error', res.error || 'Could not create new draft version.');
      return;
    }
    showToast('success', `Draft v${suggested} created without altering live published text.`);
  };

  const handleSaveDraft = async () => {
    if (!selectedEntry || !editingVersionId) return;
    const safety = validatePolicyVersionContent({
      document: selectedEntry.document,
      sections: draftSections,
    });
    if (!safety.valid) {
      showToast('error', safety.error || 'Validation failed.');
      return;
    }

    setBusyAction(true);
    const res = await managePolicyAsAdmin({
      action: 'update_draft',
      versionId: editingVersionId,
      sections: draftSections,
      effectiveDate: draftEffectiveDate,
      changeSummary: draftChangeSummary,
      requiresReacceptance: draftRequiresReacceptance,
      hasPendingDecisions: draftPendingDecision,
      pendingDecisionNotes: draftPendingNotes,
    });
    setBusyAction(false);

    if (!res.ok) {
      showToast('error', res.error || 'Failed to save draft.');
      return;
    }
    showToast('success', 'Draft saved cleanly. Live published policy remains unchanged.');
  };

  const handleOpenPublishConfirm = () => {
    if (!selectedEntry?.draftVersion) return;
    const isEditingThis = editingVersionId === selectedEntry.draftVersion.versionId;
    setPublishEffectiveDate(
      isEditingThis ? draftEffectiveDate : selectedEntry.draftVersion.effectiveDate
    );
    setPublishRequiresReacceptance(
      isEditingThis
        ? draftRequiresReacceptance
        : selectedEntry.draftVersion.requiresReacceptance
    );
    setPublishConfirmModalOpen(true);
  };

  const handleConfirmPublish = async () => {
    if (!selectedEntry?.draftVersion) return;
    setBusyAction(true);
    if (editingVersionId === selectedEntry.draftVersion.versionId) {
      const saveRes = await managePolicyAsAdmin({
        action: 'update_draft',
        versionId: editingVersionId,
        sections: draftSections,
        effectiveDate: publishEffectiveDate,
        changeSummary: draftChangeSummary,
        requiresReacceptance: publishRequiresReacceptance,
        hasPendingDecisions: draftPendingDecision,
        pendingDecisionNotes: draftPendingNotes,
      });
      if (!saveRes.ok) {
        setBusyAction(false);
        showToast('error', saveRes.error || 'Draft validation failed before publishing.');
        return;
      }
    }

    const res = await managePolicyAsAdmin({
      action: 'publish',
      versionId: selectedEntry.draftVersion.versionId,
      effectiveDate: publishEffectiveDate,
      requiresReacceptance: publishRequiresReacceptance,
      confirmed: true,
    });
    setBusyAction(false);
    setPublishConfirmModalOpen(false);
    if (!res.ok) {
      showToast('error', res.error || 'Publishing failed.');
      return;
    }
    setEditingVersionId(null);
    setPreviewMode(false);
    showToast(
      'success',
      `Published v${selectedEntry.draftVersion.versionNumber} of "${selectedEntry.document.title}".`
    );
  };

  const handleRetirePublished = async () => {
    if (!selectedEntry?.publishedVersion) return;
    setBusyAction(true);
    const res = await managePolicyAsAdmin({
      action: 'retire',
      versionId: selectedEntry.publishedVersion.versionId,
    });
    setBusyAction(false);
    if (!res.ok) {
      showToast('error', res.error || 'Could not retire policy version.');
      return;
    }
    showToast('info', `Retired v${selectedEntry.publishedVersion.versionNumber}.`);
  };

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newSlug.trim() || !newSummary.trim() || !newFirstParagraph.trim()) {
      showToast('error', 'Title, slug, summary, and initial section text are required.');
      return;
    }
    const audienceRoles: PolicyAudienceRole[] = newAudiencePublic
      ? ['public', 'student', 'agent', 'sug_admin', 'sug_president', 'tech_admin', 'super_admin']
      : ['agent', 'sug_admin', 'sug_president', 'tech_admin', 'super_admin'];

    setBusyAction(true);
    const res = await managePolicyAsAdmin({
      action: 'create_policy',
      title: newTitle.trim(),
      slug: newSlug.trim().toLowerCase(),
      category: newCategory,
      summary: newSummary.trim(),
      audienceRoles,
      governanceOwner: isSuperAdminRole(currentUser?.role) ? newOwner : 'sug_admin',
      isInternalGovernance: false,
      containsInternalSplit: false,
      isMandatorySignup: newMandatorySignup,
      isMandatoryBooking: newMandatoryBooking,
      versionNumber: '1.0.0',
      effectiveDate: new Date().toISOString().slice(0, 10),
      changeSummary: 'Initial policy draft created.',
      sections: [
        {
          id: `sec_${Date.now()}`,
          number: '1.1',
          heading: newFirstHeading.trim() || 'Overview',
          paragraphs: [newFirstParagraph.trim()],
        },
      ],
    });
    setBusyAction(false);
    if (!res.ok) {
      showToast('error', res.error || 'Unable to create draft policy.');
      return;
    }
    setShowCreateModal(false);
    setNewTitle('');
    setNewSlug('');
    setNewSummary('');
    setNewFirstParagraph('');
    showToast('success', 'New draft policy created.');
  };

  const canCreateNewPolicy =
    isSuperAdminRole(currentUser?.role) || currentUser?.role === 'sug_president';

  return (
    <div className="space-y-6 text-[#111827]">
      {/* Header Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#16A34A] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            <span>Versioned Legal Governance & Compliance</span>
          </p>
          <h2 className="text-xl font-display font-bold text-[#111827]">
            Policy & Agreement Management Console
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Edit drafts safely without touching published versions, enforce acceptance tracking, and
            inspect immutable policy audit logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTab('policies')}
              className={`px-3 py-1.5 rounded-lg ${
                tab === 'policies' ? 'bg-white text-[#111827] shadow-sm' : 'text-slate-600'
              }`}
            >
              Policies ({policies.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 ${
                tab === 'audit' ? 'bg-white text-[#111827] shadow-sm' : 'text-slate-600'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Audit Log ({policyAuditLogs.length})</span>
            </button>
          </div>

          {canCreateNewPolicy && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>New Policy Draft</span>
            </button>
          )}
        </div>
      </div>

      {tab === 'audit' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
          <h3 className="text-base font-display font-bold text-[#111827]">
            Immutable Policy Audit Logs
          </h3>
          {policyAuditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No policy administration or acceptance audit events recorded in this session yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-semibold">Time</th>
                    <th className="py-2 pr-3 font-semibold">Action</th>
                    <th className="py-2 pr-3 font-semibold">Actor</th>
                    <th className="py-2 pr-3 font-semibold">Policy / Version</th>
                    <th className="py-2 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {policyAuditLogs.map((log) => (
                    <tr key={log.auditId}>
                      <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString('en-NG')}
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#111827]">
                        {log.action}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        {log.actorName} ({log.actorRole})
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-emerald-700">
                        {log.policySlug} {log.versionNumber ? `v${log.versionNumber}` : ''}
                      </td>
                      <td className="py-2.5 text-slate-600">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Policy List */}
          <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <p className="text-xs font-bold text-slate-700 px-1 pb-2 border-b border-slate-100">
              All Registered Policies
            </p>
            <div className="space-y-1.5 max-h-[70vh] overflow-y-auto pr-1">
              {policies.map((entry) => {
                const selected = entry.document.policyId === selectedEntry?.document.policyId;
                const stat = policyAcceptanceStats.find(
                  (s) => s.policyId === entry.document.policyId
                );
                return (
                  <button
                    key={entry.document.policyId}
                    type="button"
                    onClick={() => {
                      setSelectedPolicyId(entry.document.policyId);
                      setEditingVersionId(null);
                      setPreviewMode(false);
                    }}
                    className={`w-full text-left p-3 rounded-xl border transition-colors ${
                      selected
                        ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                        : 'bg-white border-slate-100 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold leading-snug">
                        {entry.document.documentNumber}. {entry.document.title}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                        {entry.publishedVersion ? `v${entry.publishedVersion.versionNumber}` : 'Draft'}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                        Owner: {entry.document.governanceOwner}
                      </span>
                      {entry.draftVersion && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold">
                          Draft v{entry.draftVersion.versionNumber}
                        </span>
                      )}
                      {entry.document.hasPendingDecisions && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                          Pending Admin Confirmation
                        </span>
                      )}
                      {stat && stat.totalAcceptances > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-[#15803D] font-semibold">
                          {stat.totalAcceptances} accepted
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Detail & Versioning Workbench */}
          <div className="lg:col-span-8 space-y-4">
            {selectedEntry && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-500">
                        {selectedEntry.document.slug}
                      </span>
                      {selectedEntry.document.containsInternalSplit && (
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[10px]">
                          Split-Restricted (Never Public/Student)
                        </span>
                      )}
                    </div>
                    <h3 className="text-lg font-display font-bold text-[#111827]">
                      {selectedEntry.document.title}
                    </h3>
                    <p className="text-xs text-slate-600">{selectedEntry.document.summary}</p>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    {!selectedEntry.draftVersion && permission.canEdit && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleCreateNewDraftVersion()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50"
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        <span>New Draft Version</span>
                      </button>
                    )}

                    {selectedEntry.draftVersion && permission.canEdit && (
                      <button
                        type="button"
                        onClick={() => openDraftEditor(selectedEntry)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Draft v{selectedEntry.draftVersion.versionNumber}</span>
                      </button>
                    )}

                    {selectedEntry.draftVersion && permission.canPublish && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={handleOpenPublishConfirm}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Publish Draft</span>
                      </button>
                    )}

                    {selectedEntry.publishedVersion && permission.canPublish && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleRetirePublished()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Retire Active</span>
                      </button>
                    )}
                  </div>
                </div>

                {!permission.canEdit && permission.reason && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
                    {permission.reason}
                  </div>
                )}

                {/* Stats Row */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">Live Published Version</p>
                    <p className="text-sm font-bold font-mono text-[#111827] mt-0.5">
                      {selectedEntry.publishedVersion
                        ? `v${selectedEntry.publishedVersion.versionNumber}`
                        : 'None Published'}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">Recorded Acceptances</p>
                    <p className="text-sm font-bold text-[#15803D] mt-0.5">
                      {selectedStat?.currentVersionAcceptances ?? 0} current ·{' '}
                      {selectedStat?.totalAcceptances ?? 0} total
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">Pending Re-acceptance</p>
                    <p className="text-sm font-bold text-amber-700 mt-0.5">
                      {selectedStat?.pendingReacceptanceUsersEstimate ?? 0} users
                    </p>
                  </div>
                </div>

                {/* Draft Editor Workspace */}
                {editingVersionId && selectedEntry.draftVersion?.versionId === editingVersionId ? (
                  <div className="rounded-2xl border-2 border-blue-200 bg-blue-50/30 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-blue-800">
                          Editing Draft v{selectedEntry.draftVersion.versionNumber} (Live version{' '}
                          {selectedEntry.publishedVersion?.versionNumber || 'N/A'} stays active)
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewMode((v) => !v)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-blue-200 bg-white text-xs font-semibold text-blue-700"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{previewMode ? 'Back to Editor' : 'Preview Draft'}</span>
                      </button>
                    </div>

                    {previewMode ? (
                      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                        <div className="border-b border-slate-100 pb-3">
                          <span className="text-xs font-mono font-bold text-blue-700">
                            PREVIEW · v{selectedEntry.draftVersion.versionNumber} · Effective{' '}
                            {draftEffectiveDate}
                          </span>
                          <h4 className="text-base font-bold text-[#111827] mt-1">
                            {selectedEntry.document.title}
                          </h4>
                        </div>
                        {draftSections.map((sec) => (
                          <div key={sec.id} className="space-y-1.5">
                            <p className="text-sm font-bold text-[#111827]">
                              {sec.number} {sec.heading}
                            </p>
                            {sec.paragraphs.map((p, idx) => (
                              <p key={idx} className="text-xs text-slate-700 leading-relaxed">
                                {p}
                              </p>
                            ))}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="grid sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Effective Date
                            </label>
                            <input
                              type="date"
                              value={draftEffectiveDate}
                              onChange={(e) => setDraftEffectiveDate(e.target.value)}
                              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Version Change Summary
                            </label>
                            <input
                              type="text"
                              value={draftChangeSummary}
                              onChange={(e) => setDraftChangeSummary(e.target.value)}
                              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-4 text-xs">
                          <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                            <input
                              type="checkbox"
                              checked={draftRequiresReacceptance}
                              onChange={(e) => setDraftRequiresReacceptance(e.target.checked)}
                              className="w-4 h-4 accent-[#16A34A]"
                            />
                            <span>Require existing users to re-accept upon publish</span>
                          </label>
                          <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                            <input
                              type="checkbox"
                              checked={draftPendingDecision}
                              onChange={(e) => setDraftPendingDecision(e.target.checked)}
                              className="w-4 h-4 accent-amber-600"
                            />
                            <span>Flag [Pending Admin Confirmation]</span>
                          </label>
                        </div>

                        {draftPendingDecision && (
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Pending Admin Confirmation Note
                            </label>
                            <input
                              type="text"
                              value={draftPendingNotes}
                              onChange={(e) => setDraftPendingNotes(e.target.value)}
                              className="w-full px-3 py-2 text-xs rounded-xl border border-amber-200 bg-white"
                            />
                          </div>
                        )}

                        <div className="space-y-3">
                          {draftSections.map((sec, idx) => (
                            <div
                              key={sec.id}
                              className="bg-white rounded-xl border border-slate-200 p-3 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 flex-1">
                                  <input
                                    type="text"
                                    value={sec.number}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setDraftSections((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, number: val } : item
                                        )
                                      );
                                    }}
                                    className="w-16 px-2 py-1 text-xs font-mono border border-slate-200 rounded-lg"
                                  />
                                  <input
                                    type="text"
                                    value={sec.heading}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setDraftSections((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, heading: val } : item
                                        )
                                      );
                                    }}
                                    placeholder="Section heading"
                                    className="flex-1 px-2.5 py-1 text-xs font-semibold border border-slate-200 rounded-lg"
                                  />
                                </div>
                                {draftSections.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDraftSections((prev) => prev.filter((_, i) => i !== idx))
                                    }
                                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                              <textarea
                                rows={3}
                                value={sec.paragraphs.join('\n\n')}
                                onChange={(e) => {
                                  const parts = e.target.value
                                    .split(/\n{2,}/)
                                    .map((p) => p.trim())
                                    .filter(Boolean);
                                  setDraftSections((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, paragraphs: parts.length ? parts : [''] }
                                        : item
                                    )
                                  );
                                }}
                                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                              />
                            </div>
                          ))}

                          <button
                            type="button"
                            onClick={() =>
                              setDraftSections((prev) => [
                                ...prev,
                                {
                                  id: `sec_${Date.now()}`,
                                  number: `${selectedEntry.document.documentNumber}.${prev.length + 1}`,
                                  heading: 'New Section',
                                  paragraphs: ['Enter verified policy clause text here.'],
                                },
                              ])
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-blue-200 rounded-xl"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Section</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-2 pt-2">
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleSaveDraft()}
                            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                          >
                            Save Draft Changes
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingVersionId(null)}
                            className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                          >
                            Close Editor
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Published / History Readout */
                  <div className="space-y-4">
                    {selectedEntry.publishedVersion && (
                      <div className="space-y-3 border border-slate-200 rounded-2xl p-4 bg-slate-50/40">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15803D]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              Live Version {selectedEntry.publishedVersion.versionNumber} · Effective{' '}
                              {selectedEntry.publishedVersion.effectiveDate}
                            </span>
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Published by {selectedEntry.publishedVersion.publishedByName || 'Governance Baseline'}
                          </span>
                        </div>
                        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                          {selectedEntry.publishedVersion.sections.map((sec) => (
                            <div key={sec.id} className="text-xs space-y-1">
                              <p className="font-bold text-[#111827]">
                                {sec.number} {sec.heading}
                              </p>
                              {sec.paragraphs.map((p, idx) => (
                                <p key={idx} className="text-slate-600 leading-relaxed">
                                  {p}
                                </p>
                              ))}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        All Versions (Immutable History)
                      </h4>
                      <div className="space-y-1.5">
                        {selectedEntry.versions.map((ver) => (
                          <div
                            key={ver.versionId}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs p-2.5 rounded-xl border border-slate-200 bg-white"
                          >
                            <div>
                              <span className="font-mono font-bold text-[#111827] mr-2">
                                v{ver.versionNumber}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded font-semibold text-[10px] mr-2 ${
                                  ver.status === 'published'
                                    ? 'bg-emerald-100 text-[#15803D]'
                                    : ver.status === 'draft'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {ver.status.toUpperCase()}
                              </span>
                              <span className="text-slate-600">{ver.changeSummary}</span>
                            </div>
                            <span className="text-slate-500">
                              Effective {ver.effectiveDate}
                              {ver.requiresReacceptance ? ' · Re-acceptance Required' : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Explicit Publish Confirmation Modal */}
      {publishConfirmModalOpen && selectedEntry?.draftVersion && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-slate-200 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="text-base font-display font-bold text-[#111827]">
                  Confirm Live Policy Publication
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Publishing <strong>v{selectedEntry.draftVersion.versionNumber}</strong> of{' '}
                  <strong>{selectedEntry.document.title}</strong> will permanently freeze this
                  version and retire the previous live version in history.
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Effective Date
                </label>
                <input
                  type="date"
                  value={publishEffectiveDate}
                  onChange={(e) => setPublishEffectiveDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <label className="flex items-start gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={publishRequiresReacceptance}
                  onChange={(e) => setPublishRequiresReacceptance(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#16A34A]"
                />
                <span>
                  Require affected users to review and re-accept this updated version before
                  continuing.
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPublishConfirmModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleConfirmPublish()}
                className="px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold disabled:opacity-50"
              >
                {busyAction ? 'Publishing...' : 'Confirm & Publish Live'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create New Policy Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={(e) => void handleCreatePolicy(e)}
            className="bg-white rounded-2xl max-w-lg w-full p-6 border border-slate-200 space-y-4 my-auto shadow-xl"
          >
            <h4 className="text-base font-display font-bold text-[#111827]">
              Create New Draft Policy Document
            </h4>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Policy Title</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Campus Security Deposit Rules"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">URL Slug</label>
                <input
                  type="text"
                  required
                  value={newSlug}
                  onChange={(e) => setNewSlug(e.target.value)}
                  placeholder="campus-security-deposit-rules"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as PolicyCategoryId)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  {POLICY_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              {isSuperAdminRole(currentUser?.role) && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Governance Owner</label>
                  <select
                    value={newOwner}
                    onChange={(e) => setNewOwner(e.target.value as PolicyGovernanceOwner)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="tech_admin">Technical Admin</option>
                    <option value="sug_admin">ABSU SUG Admin</option>
                    <option value="joint">Joint Governance</option>
                  </select>
                </div>
              )}
            </div>

            <div className="text-xs">
              <label className="block font-semibold text-slate-700 mb-1">Summary</label>
              <input
                type="text"
                required
                value={newSummary}
                onChange={(e) => setNewSummary(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>

            <div className="flex flex-wrap gap-4 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={newAudiencePublic}
                  onChange={(e) => setNewAudiencePublic(e.target.checked)}
                />
                <span>Public / Student visible (blocks split wording)</span>
              </label>
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={newMandatorySignup}
                  onChange={(e) => setNewMandatorySignup(e.target.checked)}
                />
                <span>Mandatory Signup</span>
              </label>
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={newMandatoryBooking}
                  onChange={(e) => setNewMandatoryBooking(e.target.checked)}
                />
                <span>Mandatory Checkout</span>
              </label>
            </div>

            <div className="space-y-2 text-xs">
              <label className="block font-semibold text-slate-700">Initial Section Heading</label>
              <input
                type="text"
                required
                value={newFirstHeading}
                onChange={(e) => setNewFirstHeading(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
              <label className="block font-semibold text-slate-700">Initial Section Content</label>
              <textarea
                rows={3}
                required
                value={newFirstParagraph}
                onChange={(e) => setNewFirstParagraph(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold disabled:opacity-50"
              >
                {busyAction ? 'Creating...' : 'Create Draft Policy'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
