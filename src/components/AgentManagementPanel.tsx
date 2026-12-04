import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Mail,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import { AgentInvitationRecord, AgentInvitationStatus } from '../domain/types';
import { validateEmailAddress, validateNigerianWhatsApp } from '../domain/validation';

const STATUS_FILTERS: { id: 'all' | AgentInvitationStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'expired', label: 'Expired' },
  { id: 'suspended', label: 'Suspended' },
  { id: 'revoked', label: 'Revoked' },
];

export function AgentManagementPanel() {
  const {
    currentUser,
    agents,
    agentInvitations,
    isLoadingAgentInvitations,
    fetchAgentInvitationsAsAdmin,
    inviteAgentAsAdmin,
    manageAgentInvitationAsAdmin,
  } = useMarketplace();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | AgentInvitationStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmAction, setConfirmAction] = useState<{
    invitation: AgentInvitationRecord;
    action: 'suspend' | 'revoke';
  } | null>(null);

  useEffect(() => {
    void fetchAgentInvitationsAsAdmin();
  }, [currentUser?.uid, currentUser?.isDemo]);

  const filteredInvitations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return agentInvitations.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.fullName.toLowerCase().includes(q) ||
        inv.email.toLowerCase().includes(q) ||
        inv.whatsappNumber.toLowerCase().includes(q) ||
        (inv.referenceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [agentInvitations, statusFilter, searchQuery]);

  const counts = useMemo(
    () => ({
      pending: agentInvitations.filter((i) => i.status === 'pending').length,
      accepted: agentInvitations.filter((i) => i.status === 'accepted').length,
      expired: agentInvitations.filter((i) => i.status === 'expired').length,
      suspended: agentInvitations.filter((i) => i.status === 'suspended').length,
      revoked: agentInvitations.filter((i) => i.status === 'revoked').length,
    }),
    [agentInvitations]
  );

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (fullName.trim().length < 2) {
      setFormError('Agent Full Name is required.');
      return;
    }
    const emailCheck = validateEmailAddress(email);
    if (!emailCheck.valid) {
      setFormError(emailCheck.error || 'Valid email is required.');
      return;
    }
    const waCheck = validateNigerianWhatsApp(whatsappNumber);
    if (!waCheck.valid) {
      setFormError(waCheck.error || 'Valid Nigerian WhatsApp number is required.');
      return;
    }

    setSubmitting(true);
    const res = await inviteAgentAsAdmin({
      fullName,
      email,
      whatsappNumber,
      referenceNumber: referenceNumber || undefined,
    });
    setSubmitting(false);

    if (!res.ok) {
      setFormError(res.error || 'Unable to send agent invitation.');
      return;
    }

    setFormSuccess(
      `Supabase invitation email dispatched to ${res.invitation?.email || emailCheck.normalized}.`
    );
    setFullName('');
    setEmail('');
    setWhatsappNumber('');
    setReferenceNumber('');
  };

  const handleAction = async (
    invitationId: string,
    action: 'resend' | 'suspend' | 'reactivate' | 'revoke'
  ) => {
    setBusyInviteId(invitationId);
    setFormError(null);
    const res = await manageAgentInvitationAsAdmin(invitationId, action);
    setBusyInviteId(null);
    if (!res.ok) {
      setFormError(res.error || `Failed to ${action} agent invitation.`);
    }
    setConfirmAction(null);
  };

  const findLinkedAgentProfile = (inv: AgentInvitationRecord) => {
    return agents.find(
      (ag) =>
        (inv.agentUserId && ag.ownerUid === inv.agentUserId) ||
        ag.email.toLowerCase() === inv.email.toLowerCase()
    );
  };

  return (
    <div className="space-y-6">
      {currentUser?.isDemo && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-amber-950">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Sandbox Preview Session Active</p>
            <p className="mt-0.5 text-amber-900">
              Live agent invitations require a real authenticated Supabase SUG Admin, SUG President,
              or Technician / Super Admin session so the <span className="font-mono">invite-agent</span>{' '}
              Edge Function can call{' '}
              <span className="font-mono">supabase.auth.admin.inviteUserByEmail()</span>.
            </p>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Invite New Agent Form */}
        <form
          onSubmit={handleInviteSubmit}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4 self-start"
        >
          <div>
            <h2 className="text-lg font-display font-bold text-[#111827] flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-[#16A34A]" />
              <span>Invite New Agent</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Agents cannot register publicly. Submitting sends an official Supabase Auth invitation
              email and locks the <span className="font-mono">agent</span> role server-side.
            </p>
          </div>

          <div>
            <label
              htmlFor="invite-agent-name"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Agent Full Name <span className="text-rose-600">*</span>
            </label>
            <input
              id="invite-agent-name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Chukwuemeka Nwosu"
              className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
            />
          </div>

          <div>
            <label
              htmlFor="invite-agent-email"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Agent Email Address <span className="text-rose-600">*</span>
            </label>
            <input
              id="invite-agent-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="agent@uturulodges.ng"
              className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
            />
          </div>

          <div>
            <label
              htmlFor="invite-agent-whatsapp"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Agent WhatsApp Number <span className="text-rose-600">*</span>
            </label>
            <input
              id="invite-agent-whatsapp"
              type="tel"
              required
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              placeholder="0806 774 3102 or +234..."
              className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
            />
          </div>

          <div>
            <label
              htmlFor="invite-agent-ref"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Agent Identification / Reference Number (Optional)
            </label>
            <input
              id="invite-agent-ref"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="e.g. ABSU-AGT-2026-014"
              className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
            />
          </div>

          {formError && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {formSuccess && (
            <div className="bg-green-50 border border-green-200 rounded-xl p-3 text-xs text-[#15803D] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formSuccess}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] py-3 px-4 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            <Mail className="w-4 h-4" />
            <span>{submitting ? 'Sending Invitation...' : 'Send Official Agent Invitation'}</span>
          </button>
        </form>

        {/* Invited Agents Directory & Status Controls */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-display font-bold text-[#111827]">
                Invited Agents &amp; Access Control
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                Pending: <strong>{counts.pending}</strong> · Accepted:{' '}
                <strong className="text-[#15803D]">{counts.accepted}</strong> · Expired:{' '}
                <strong>{counts.expired}</strong> · Suspended/Revoked:{' '}
                <strong className="text-rose-700">{counts.suspended + counts.revoked}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => void fetchAgentInvitationsAsAdmin()}
              disabled={isLoadingAgentInvitations}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoadingAgentInvitations ? 'animate-spin' : ''}`}
              />
              <span>{isLoadingAgentInvitations ? 'Loading...' : 'Refresh'}</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search agent name, email, WhatsApp, or ref..."
                aria-label="Search agent invitations"
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                  statusFilter === f.id
                    ? 'bg-[#111827] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredInvitations.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-2xl p-8 text-center space-y-1">
              <p className="text-sm font-semibold text-[#111827]">
                No agent invitations in this view
              </p>
              <p className="text-xs text-slate-500">
                {searchQuery
                  ? 'Try clearing your search query or switching status filter.'
                  : 'Use "Invite New Agent" to authorize an agent via official Supabase email invitation.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredInvitations.map((inv) => {
                const isBusy = busyInviteId === inv.invitationId;
                const linkedAgent = findLinkedAgentProfile(inv);
                return (
                  <div
                    key={inv.invitationId}
                    className="border border-slate-200 rounded-2xl p-4 space-y-3 text-xs"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#111827]">{inv.fullName}</span>
                          {inv.referenceNumber && (
                            <span className="font-mono text-slate-500">
                              ({inv.referenceNumber})
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded font-bold uppercase text-[11px] ${
                              inv.status === 'accepted'
                                ? 'bg-green-50 text-[#15803D]'
                                : inv.status === 'pending'
                                ? 'bg-amber-50 text-amber-800'
                                : inv.status === 'expired'
                                ? 'bg-slate-100 text-slate-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {inv.status}
                          </span>
                          {linkedAgent && (
                            <span
                              className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                                linkedAgent.status === 'Approved'
                                  ? 'bg-emerald-50 text-[#15803D]'
                                  : linkedAgent.status === 'Pending Approval'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              KYC: {linkedAgent.status}
                            </span>
                          )}
                        </div>
                        <p className="text-slate-700 break-all">
                          Email: <span className="font-mono">{inv.email}</span> · WhatsApp:{' '}
                          <span className="font-mono">{inv.whatsappNumber}</span>
                        </p>
                        <p className="text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>
                            Invited by <strong>{inv.invitedByName}</strong>
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Clock className="w-3 h-3" />
                            Invited {inv.invitedAt.slice(0, 10)} · Sent{' '}
                            {inv.lastSentAt.slice(0, 16).replace('T', ' ')}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500">
                            Expires {inv.expiresAt.slice(0, 10)}
                          </span>
                          {inv.acceptedAt && (
                            <span className="text-[#15803D] font-mono tabular-nums">
                              Accepted {inv.acceptedAt.slice(0, 16).replace('T', ' ')}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2 shrink-0">
                        {(inv.status === 'pending' || inv.status === 'expired') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAction(inv.invitationId, 'resend')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-[#15803D] bg-green-50 border border-green-200 rounded-xl hover:bg-green-100 disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                            <span>Resend</span>
                          </button>
                        )}
                        {(inv.status === 'pending' || inv.status === 'accepted') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmAction({ invitation: inv, action: 'suspend' })}
                            className="px-3 py-1.5 font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 disabled:opacity-50"
                          >
                            Suspend
                          </button>
                        )}
                        {inv.status === 'suspended' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAction(inv.invitationId, 'reactivate')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-[#15803D] bg-green-50 border border-green-200 rounded-xl hover:bg-green-100 disabled:opacity-50"
                          >
                            <UserCheck className="w-3 h-3" />
                            <span>Reactivate</span>
                          </button>
                        )}
                        {inv.status !== 'revoked' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmAction({ invitation: inv, action: 'revoke' })}
                            className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100 disabled:opacity-50"
                          >
                            <Ban className="w-3 h-3" />
                            <span>Revoke Access</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Dialog for Suspend / Revoke */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="agent-confirm-title"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="agent-confirm-title" className="text-base font-display font-bold text-[#111827]">
                    {confirmAction.action === 'revoke'
                      ? 'Revoke Agent Access?'
                      : 'Suspend Agent Account?'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {confirmAction.invitation.fullName} ({confirmAction.invitation.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                onClick={() => setConfirmAction(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {confirmAction.action === 'revoke'
                ? 'Revoking access permanently disables this agent invitation and blocks login in Supabase Auth. This history remains logged for audit compliance.'
                : 'Suspending pauses this agent account and blocks dashboard access until reactivated by an administrator.'}
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyInviteId === confirmAction.invitation.invitationId}
                onClick={() =>
                  void handleAction(confirmAction.invitation.invitationId, confirmAction.action)
                }
                className={`px-4 py-2.5 text-xs font-bold text-white rounded-xl disabled:opacity-60 ${
                  confirmAction.action === 'revoke'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-amber-700 hover:bg-amber-800'
                }`}
              >
                {busyInviteId === confirmAction.invitation.invitationId
                  ? 'Applying...'
                  : confirmAction.action === 'revoke'
                  ? 'Confirm Revoke Access'
                  : 'Confirm Suspend Agent'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
