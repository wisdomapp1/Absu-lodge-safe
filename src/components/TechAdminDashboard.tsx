import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Database,
  Download,
  ExternalLink,
  FileText,
  HardDrive,
  Headphones,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import {
  formatNairaFromKobo,
  generateFinancialCsv,
  summarizeFinancialLedger,
} from '../domain/finance';
import { TECH_SECTION_LABELS } from '../domain/navigation';
import {
  AdminInvitationRecord,
  AdminInvitationStatus,
  AgentProfile,
  AgentStatus,
  BootstrappedAdminAccount,
  isSugAdminRole,
  isSuperAdminRole,
} from '../domain/types';
import {
  canRoleManageAdminAccount,
  validateAdminInvitationInput,
} from '../domain/validation';
import { countUnreadSupportForViewer } from '../domain/support';
import { AgentManagementPanel } from './AgentManagementPanel';
import { SupportInboxPanel } from './SupportInboxPanel';

const ADMIN_INVITE_FILTERS: { id: 'all' | AdminInvitationStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'expired', label: 'Expired' },
  { id: 'suspended', label: 'Disabled / Suspended' },
  { id: 'revoked', label: 'Revoked' },
];

export function TechAdminDashboard() {
  const {
    currentUser,
    supabaseConfigured,
    supabaseConnected,
    realtimeConnected,
    agents,
    adminInvitations,
    bootstrappedAdmins,
    isLoadingAdminDirectory,
    fetchAdminDirectoryAsTech,
    inviteSugAdminAsTech,
    inviteTechAdminAsTech,
    manageAdminAccessAsTech,
    bankChangeRequests,
    beneficiaryAccounts,
    commissionAllocations,
    notificationLogs,
    properties,
    bookings,
    transactions,
    disputes,
    settlements,
    refunds,
    paymentEvents,
    backups,
    auditLogs,
    appErrorLogs,
    settings,
    techSection: tab,
    setTechSection,
    setActivePage,
    supportTickets,
    updatePlatformSettings,
    reviewBankChangeRequestAsAdmin,
    adminVerifyDirectRentPayment,
    retryNotificationLogAsAdmin,
    reviewAgentAsSuperAdmin,
    deleteLodgeAsSuperAdmin,
    getPrivateDocumentSignedUrl,
    triggerProcessSplitsAsSuperAdmin,
    retrySettlementTransferAsSuperAdmin,
    processApprovedRefund,
    simulateWebhookCheck,
    createBackupSnapshot,
    logoutUser,
    showToast,
  } = useMarketplace();
  const unreadSupportCount = useMemo(
    () => countUnreadSupportForViewer(supportTickets, currentUser?.role, currentUser?.uid),
    [supportTickets, currentUser]
  );
  const [signedDocViewer, setSignedDocViewer] = useState<{
    title: string;
    signedUrl: string;
  } | null>(null);

  // SUG Admin / SUG President Invitation Modal State
  const [sugModalOpen, setSugModalOpen] = useState(false);
  const [sugFullName, setSugFullName] = useState('');
  const [sugEmail, setSugEmail] = useState('');
  const [sugWhatsapp, setSugWhatsapp] = useState('');
  const [sugOfficeTitle, setSugOfficeTitle] = useState('SUG Accommodation Admin');
  const [sugTargetRole, setSugTargetRole] = useState<'sug_admin' | 'sug_president'>('sug_admin');
  const [sugFormError, setSugFormError] = useState<string | null>(null);
  const [sugSubmitting, setSugSubmitting] = useState(false);

  // Additional Technician Invitation Modal State
  const [techModalOpen, setTechModalOpen] = useState(false);
  const [techFullName, setTechFullName] = useState('');
  const [techEmail, setTechEmail] = useState('');
  const [techWhatsapp, setTechWhatsapp] = useState('');
  const [techOfficeTitle, setTechOfficeTitle] = useState('Platform Technical Operations');
  const [techFormError, setTechFormError] = useState<string | null>(null);
  const [techSubmitting, setTechSubmitting] = useState(false);

  // Directory Search / Filter / Action State
  const [adminSearch, setAdminSearch] = useState('');
  const [adminStatusFilter, setAdminStatusFilter] = useState<'all' | AdminInvitationStatus>('all');
  const [busyAdminId, setBusyAdminId] = useState<string | null>(null);
  const [confirmAdminAction, setConfirmAdminAction] = useState<{
    label: string;
    email: string;
    action: 'disable' | 'revoke' | 'disable_user';
    invitationId?: string;
    userId?: string;
  } | null>(null);

  // Agent KYC Action Confirmation State
  const [busyAgentId, setBusyAgentId] = useState<string | null>(null);
  const [confirmAgentKycAction, setConfirmAgentKycAction] = useState<{
    agent: AgentProfile;
    decision: 'Rejected' | 'Suspended' | 'Banned';
  } | null>(null);

  // Platform Settings Form State
  const [commPct, setCommPct] = useState(String(settings.agentCommissionPct));
  const [infraFeeNaira, setInfraFeeNaira] = useState(String(Math.round(settings.infrastructureFeeKobo / 100)));
  const [inspFeeNaira, setInspFeeNaira] = useState(String(Math.round(settings.inspectionFeeKobo / 100)));
  const [lockMins, setLockMins] = useState(String(settings.reservationWindowMinutes));
  const [gateLat, setGateLat] = useState(String(settings.absuMainGateLat));
  const [gateLng, setGateLng] = useState(String(settings.absuMainGateLng));
  const [gateLabel, setGateLabel] = useState(settings.absuMainGateLabel);

  useEffect(() => {
    if (currentUser && isSuperAdminRole(currentUser.role) && !currentUser.isDemo) {
      void fetchAdminDirectoryAsTech();
    }
  }, [currentUser?.uid, currentUser?.isDemo, tab]);

  const summary = useMemo(() => summarizeFinancialLedger(bookings), [bookings]);

  const sugInvitations = useMemo(() => {
    const q = adminSearch.trim().toLowerCase();
    return adminInvitations.filter((inv) => {
      if (inv.targetRole !== 'sug_admin' && inv.targetRole !== 'sug_president') return false;
      if (adminStatusFilter !== 'all' && inv.status !== adminStatusFilter) return false;
      if (!q) return true;
      return (
        inv.fullName.toLowerCase().includes(q) ||
        inv.email.toLowerCase().includes(q) ||
        inv.officeTitle.toLowerCase().includes(q) ||
        inv.whatsappNumber.toLowerCase().includes(q)
      );
    });
  }, [adminInvitations, adminSearch, adminStatusFilter]);

  const techInvitations = useMemo(
    () => adminInvitations.filter((inv) => inv.targetRole === 'tech_admin'),
    [adminInvitations]
  );

  const bootstrappedSugAccounts = useMemo(
    () => bootstrappedAdmins.filter((b) => isSugAdminRole(b.role)),
    [bootstrappedAdmins]
  );

  const bootstrappedTechAccounts = useMemo(
    () => bootstrappedAdmins.filter((b) => isSuperAdminRole(b.role)),
    [bootstrappedAdmins]
  );

  if (!currentUser || !isSuperAdminRole(currentUser.role)) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold text-[#111827]">
          Technician / Super Admin Control Centre Restricted
        </h1>
        <p className="text-sm text-slate-600">
          Sign in as an authorized Platform Technician / Super Admin to manage Agent Fee rules, landlord bank change approvals, SUG &amp; Agent invitations, 40/35/25 + Inspection Fee splits, and system diagnostics.
        </p>
        <button
          type="button"
          onClick={() => setActivePage('home')}
          className="px-5 py-3 min-h-[48px] text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
        >
          Return to Marketplace
        </button>
      </div>
    );
  }

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await updatePlatformSettings({
      agentCommissionPct: Number(commPct),
      infrastructureFeeKobo: Math.round(Number(infraFeeNaira) * 100),
      inspectionFeeKobo: Math.round(Number(inspFeeNaira) * 100),
      reservationWindowMinutes: Number(lockMins),
      absuMainGateLat: Number(gateLat),
      absuMainGateLng: Number(gateLng),
      absuMainGateLabel: gateLabel.trim() || settings.absuMainGateLabel,
    });
    if (!res.ok) {
      showToast('error', res.error || 'Could not update platform settings.');
    }
  };

  const handleInviteSugSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSugFormError(null);
    const check = validateAdminInvitationInput({
      fullName: sugFullName,
      email: sugEmail,
      whatsappNumber: sugWhatsapp,
      officeTitle: sugOfficeTitle,
      targetRole: sugTargetRole,
      allowedRoles: ['sug_admin', 'sug_president'],
    });
    if (!check.valid) {
      setSugFormError(check.error || 'Please check invitation details.');
      return;
    }

    setSugSubmitting(true);
    const res = await inviteSugAdminAsTech({
      fullName: sugFullName,
      email: sugEmail,
      whatsappNumber: sugWhatsapp,
      officeTitle: sugOfficeTitle,
      targetRole: sugTargetRole,
    });
    setSugSubmitting(false);

    if (!res.ok) {
      setSugFormError(res.error || 'Could not dispatch SUG invitation.');
      return;
    }

    setSugModalOpen(false);
    setSugFullName('');
    setSugEmail('');
    setSugWhatsapp('');
    setSugOfficeTitle('SUG Accommodation Admin');
    setSugTargetRole('sug_admin');
  };

  const handleInviteTechSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTechFormError(null);
    const check = validateAdminInvitationInput({
      fullName: techFullName,
      email: techEmail,
      whatsappNumber: techWhatsapp,
      officeTitle: techOfficeTitle,
      targetRole: 'tech_admin',
      allowedRoles: ['tech_admin'],
    });
    if (!check.valid) {
      setTechFormError(check.error || 'Please check Technician details.');
      return;
    }

    setTechSubmitting(true);
    const res = await inviteTechAdminAsTech({
      fullName: techFullName,
      email: techEmail,
      whatsappNumber: techWhatsapp,
      officeTitle: techOfficeTitle,
    });
    setTechSubmitting(false);

    if (!res.ok) {
      setTechFormError(res.error || 'Could not dispatch Technician invitation.');
      return;
    }

    setTechModalOpen(false);
    setTechFullName('');
    setTechEmail('');
    setTechWhatsapp('');
    setTechOfficeTitle('Platform Technical Operations');
  };

  const executeAdminAction = async (params: {
    action: 'resend' | 'disable' | 'enable' | 'revoke' | 'disable_user' | 'enable_user';
    invitationId?: string;
    userId?: string;
  }) => {
    const busyKey = params.invitationId || params.userId || 'admin';
    setBusyAdminId(busyKey);
    const res = await manageAdminAccessAsTech(params);
    setBusyAdminId(null);
    setConfirmAdminAction(null);
    if (!res.ok) {
      showToast('error', res.error || 'Could not update administrative access.');
    }
  };

  const executeAgentKycReview = async (agentId: string, status: AgentStatus) => {
    setBusyAgentId(agentId);
    const res = await reviewAgentAsSuperAdmin(agentId, status);
    setBusyAgentId(null);
    setConfirmAgentKycAction(null);
    if (!res.ok && res.error) {
      showToast('error', res.error);
    }
  };

  const openConfirmLink = (token: string) => {
    window.history.pushState({}, '', `/?confirmToken=${encodeURIComponent(token)}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const handleOpenPrivateDoc = async (fileName: string, storagePath?: string) => {
    if (!storagePath) {
      showToast('info', `Document reference: ${fileName} (no live bucket object attached yet).`);
      return;
    }
    const res = await getPrivateDocumentSignedUrl(storagePath);
    if (res.signedUrl) {
      setSignedDocViewer({ title: fileName, signedUrl: res.signedUrl });
    } else {
      showToast(
        'info',
        res.error || `Private object property-documents/${storagePath} requires an authenticated Supabase admin session.`
      );
    }
  };

  const downloadLedgerCsv = () => {
    const csv = generateFinancialCsv(bookings);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'absu-lodge-super-admin-ledger.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-slate-50 min-h-screen text-[#111827]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="bg-[#111827] text-white rounded-2xl px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#16A34A] inline-flex items-center gap-1.5">
              <Server className="w-4 h-4" />
              <span>Super Admin Control Centre · Project jjidjcnyknoavmefrrpi</span>
            </p>
            <h1 className="text-2xl font-display font-bold mt-0.5">
              {TECH_SECTION_LABELS[tab]}
            </h1>
          </div>
          <div className="flex items-center gap-3 self-start sm:self-auto">
            <p className="text-xs text-slate-300">
              Use <strong className="text-white">My Dashboard</strong> above to switch sections
            </p>
            <button
              type="button"
              onClick={logoutUser}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-rose-200 bg-slate-800 border border-rose-500/40 rounded-xl hover:bg-rose-950/60 shrink-0 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </div>

        {/* OVERVIEW & SEPARATED REVENUE LEDGER */}
        {tab === 'overview' && (
          <div className="space-y-6">
            {unreadSupportCount > 0 && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Headphones className="w-5 h-5 text-[#15803D] shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-[#111827]">
                      {unreadSupportCount} New or Unread Customer Support{' '}
                      {unreadSupportCount === 1 ? 'Ticket' : 'Tickets'} Waiting
                    </p>
                    <p className="text-xs text-slate-600">
                      Students, agents, or SUG Admins escalated issues requiring human review.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTechSection('support_inbox')}
                  className="px-4 py-2 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl whitespace-nowrap"
                >
                  Open Support Inbox
                </button>
              </div>
            )}
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs text-slate-500">Gross Platform Charges (Excl. Refunds)</p>
                <p className="text-2xl font-mono font-bold text-[#111827] tabular-nums mt-1">
                  {formatNairaFromKobo(summary.totalGrossBookingVolumeKobo)}
                </p>
              </div>
              <div className="bg-white border border-amber-200 bg-amber-50/40 rounded-2xl p-5">
                <p className="text-xs font-semibold text-amber-900">
                  Direct Landlord Rent Volume (Off-Platform)
                </p>
                <p className="text-2xl font-mono font-bold text-amber-800 tabular-nums mt-1">
                  {formatNairaFromKobo(summary.totalAnnualRentDirectKobo)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs text-slate-500">Verified Agent Share (40% of {settings.agentCommissionPct}% Agent Fee)</p>
                <p className="text-2xl font-mono font-bold text-[#111827] tabular-nums mt-1">
                  {formatNairaFromKobo(summary.totalAgentEarningsKobo)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs text-slate-500">ABSU SUG Share (35% of {settings.agentCommissionPct}% Agent Fee)</p>
                <p className="text-2xl font-mono font-bold text-[#15803D] tabular-nums mt-1">
                  {formatNairaFromKobo(summary.totalSugAllocationKobo)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs text-slate-500">Technical Team Share (25% of {settings.agentCommissionPct}% Agent Fee)</p>
                <p className="text-2xl font-mono font-bold text-[#111827] tabular-nums mt-1">
                  {formatNairaFromKobo(summary.totalPlatformAgentShareKobo)}
                </p>
              </div>
              <div className="bg-white border-2 border-[#16A34A] bg-green-50/50 rounded-2xl p-5">
                <p className="text-xs font-bold text-[#15803D]">
                  Inspection Fee ({formatNairaFromKobo(settings.infrastructureFeeKobo + settings.inspectionFeeKobo)} × 100%)
                </p>
                <p className="text-2xl font-mono font-bold text-[#16A34A] tabular-nums mt-1">
                  {formatNairaFromKobo(summary.totalInfrastructureFeeKobo + summary.totalInspectionFeeKobo)}
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-display font-bold text-[#111827]">
                  Separated Treasury &amp; Beneficiary Accounts
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Platform Total (25% Tech Team + 100% Inspection Fee):{' '}
                  <strong className="font-mono text-[#16A34A]">
                    {formatNairaFromKobo(summary.totalPlatformTotalKobo)}
                  </strong>{' '}
                  · Held in 48h Window:{' '}
                  <strong className="font-mono">{formatNairaFromKobo(summary.pendingHoldVolumeKobo)}</strong> · Refunded:{' '}
                  <strong className="font-mono text-rose-700">
                    {formatNairaFromKobo(summary.totalRefundedKobo)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={downloadLedgerCsv}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
              >
                <Download className="w-4 h-4" />
                <span>Export Complete Ledger CSV</span>
              </button>
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
                <h3 className="text-base font-display font-bold text-[#111827]">
                  Configured Beneficiary Payout Accounts
                </h3>
                {beneficiaryAccounts.length === 0 ? (
                  <p className="text-xs text-slate-500">No beneficiary payout accounts configured yet.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {beneficiaryAccounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2"
                      >
                        <div>
                          <p className="font-bold text-[#111827]">{acc.accountLabel}</p>
                          <p className="text-slate-600">
                            {acc.bankName} · <span className="font-mono">{acc.accountNumber}</span> ({acc.accountName})
                          </p>
                        </div>
                        <span className="text-[#15803D] font-bold uppercase">{acc.beneficiaryType}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
                <h3 className="text-base font-display font-bold text-[#111827]">
                  Agent Fee &amp; Inspection Fee Allocation Ledger ({commissionAllocations.length})
                </h3>
                {commissionAllocations.length === 0 ? (
                  <p className="text-xs text-slate-500">No fee allocations logged yet.</p>
                ) : (
                  <div className="overflow-x-auto max-h-64 overflow-y-auto">
                    <table className="w-full text-left text-xs font-mono">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-1.5 pr-2">Ref</th>
                          <th className="py-1.5 pr-2">Beneficiary</th>
                          <th className="py-1.5 pr-2 text-right">Share</th>
                          <th className="py-1.5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {commissionAllocations.slice(0, 12).map((a) => (
                          <tr key={a.allocationId}>
                            <td className="py-1.5 pr-2">{a.bookingReference}</td>
                            <td className="py-1.5 pr-2 font-sans">{a.beneficiaryName}</td>
                            <td className="py-1.5 pr-2 text-right">{a.percentageApplied}%</td>
                            <td className="py-1.5 text-right font-bold text-[#15803D]">
                              {formatNairaFromKobo(a.amountKobo)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* DIRECT RENT VERIFICATION & LANDLORD BANK CHANGE APPROVALS */}
        {tab === 'landlords_gov' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div>
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  Landlord Bank Change Approval Queue
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Locked landlord bank accounts cannot be overwritten directly by agents. Approve or reject verified bank change requests here.
                </p>
              </div>
              {bankChangeRequests.length === 0 ? (
                <p className="text-sm text-slate-500">No bank change requests queued.</p>
              ) : (
                <div className="space-y-3">
                  {bankChangeRequests.map((req) => (
                    <div
                      key={req.requestId}
                      className="border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#111827]">{req.landlordName}</span>
                          <span className="font-mono text-slate-500">({req.requestId})</span>
                          <span
                            className={`font-bold uppercase ${
                              req.status === 'approved'
                                ? 'text-[#15803D]'
                                : req.status === 'rejected'
                                ? 'text-rose-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {req.status}
                          </span>
                        </div>
                        <p className="text-slate-600">
                          Requested by Agent: <strong>{req.requestedByAgentName}</strong> · Reason: &quot;{req.reason}&quot;
                        </p>
                        <p className="font-mono text-slate-700">
                          Old: {req.oldBank.bankName} ({req.oldBank.accountNumber}) → New:{' '}
                          <strong className="text-[#15803D]">
                            {req.newBank.bankName} ({req.newBank.accountNumber} · {req.newBank.accountName})
                          </strong>
                        </p>
                      </div>

                      {req.status === 'pending' && (
                        <div className="flex gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => reviewBankChangeRequestAsAdmin(req.requestId, 'approved')}
                            className="px-4 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white font-bold rounded-xl"
                          >
                            Approve Change
                          </button>
                          <button
                            type="button"
                            onClick={() => reviewBankChangeRequestAsAdmin(req.requestId, 'rejected')}
                            className="px-4 py-2 bg-rose-50 text-rose-800 border border-rose-200 font-bold rounded-xl"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div>
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  Direct Rent Transfer Verification Fallback Queue
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Review student direct rent transfer references, inspect single-use landlord links, or mark confirmed/disputed if the landlord cannot tap their link.
                </p>
              </div>
              {bookings.filter((b) => b.landlordPaymentReport || b.status === 'Rent Payment Verification')
                .length === 0 ? (
                <p className="text-sm text-slate-500">
                  No direct rent transfer verifications pending right now.
                </p>
              ) : (
              <div className="space-y-3">
                {bookings
                  .filter((b) => b.landlordPaymentReport || b.status === 'Rent Payment Verification')
                  .map((bk) => (
                    <div
                      key={bk.bookingId}
                      className="border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                    >
                      <div className="space-y-1">
                        <p className="font-mono font-bold text-[#111827]">
                          {bk.bookingReference} · {bk.propertyTitle} ({bk.roomNumber || 'Unit'})
                        </p>
                        <p className="text-slate-600">
                          Student: <strong>{bk.studentName}</strong> · Expected Rent:{' '}
                          <strong className="font-mono">{formatNairaFromKobo(bk.breakdown.yearlyRentKobo)}</strong> · Submitted:{' '}
                          <strong className="font-mono text-[#15803D]">
                            {bk.landlordPaymentReport
                              ? `${formatNairaFromKobo(bk.landlordPaymentReport.amountTransferredKobo)} (${bk.landlordPaymentReport.transferReference})`
                              : 'Pending'}
                          </strong>
                        </p>
                        <p className="text-slate-500">
                          Booking Status: <strong>{bk.status}</strong> · Verification:{' '}
                          <strong className="uppercase">
                            {bk.landlordPaymentReport?.verificationStatus || 'N/A'}
                          </strong>
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2 shrink-0">
                        {bk.confirmationToken && (
                          <button
                            type="button"
                            onClick={() => openConfirmLink(bk.confirmationToken!)}
                            className="inline-flex items-center gap-1 px-3 py-2 border border-slate-300 rounded-xl font-semibold text-[#111827] hover:bg-slate-50"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Open Link</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            adminVerifyDirectRentPayment(
                              bk.bookingReference,
                              'confirmed',
                              'Verified via Admin Fallback'
                            )
                          }
                          className="inline-flex items-center gap-1 px-3.5 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white font-bold rounded-xl"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Admin Confirm</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            adminVerifyDirectRentPayment(
                              bk.bookingReference,
                              'disputed',
                              'Flagged by Admin for transfer mismatch'
                            )
                          }
                          className="px-3.5 py-2 bg-rose-50 text-rose-800 border border-rose-200 font-bold rounded-xl"
                        >
                          Flag Dispute
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
              )}
            </div>
          </div>
        )}

        {/* PLATFORM SETTINGS (FEES, COMMISSION, LOCK WINDOW, ABSU GATE) */}
        {tab === 'settings' && (
          <form
            onSubmit={handleSaveSettings}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 max-w-3xl"
          >
            <div>
              <h2 className="text-lg font-display font-bold text-[#111827]">
                Agent Fee, Inspection Fee &amp; Campus Map Settings
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Adjust global platform fees, 30-minute reservation lock window, and ABSU Main Gate directions origin. Agent Fee split remains fixed at 40% Agent / 35% SUG / 25% Technical Team.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Agent Fee (% of Annual Rent)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={25}
                  required
                  value={commPct}
                  onChange={(e) => setCommPct(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Inspection Fee (₦ — 100% Platform)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={infraFeeNaira}
                  onChange={(e) => setInfraFeeNaira(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Additional Inspection Add-on (₦ — Default ₦0)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={inspFeeNaira}
                  onChange={(e) => setInspFeeNaira(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Room Reservation Lock Window (Minutes)
                </label>
                <input
                  type="number"
                  min={5}
                  max={120}
                  required
                  value={lockMins}
                  onChange={(e) => setLockMins(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  ABSU Main Gate Latitude
                </label>
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={gateLat}
                  onChange={(e) => setGateLat(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  ABSU Main Gate Longitude
                </label>
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={gateLng}
                  onChange={(e) => setGateLng(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Campus Origin Landmark Label
                </label>
                <input
                  required
                  value={gateLabel}
                  onChange={(e) => setGateLabel(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-700">
              Active Split Validation: <strong>{settings.agentSharePct}%</strong> Agent /{' '}
              <strong>{settings.sugSharePct}%</strong> SUG /{' '}
              <strong>{settings.platformSharePct}%</strong> Technical Team (= 100%)
            </div>

            <button
              type="submit"
              className="min-h-[48px] px-6 py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl"
            >
              Save Platform Pricing &amp; Map Settings
            </button>
          </form>
        )}

        {/* AGENTS INVITATION & KYC MANAGEMENT */}
        {tab === 'agents' && (
          <div className="space-y-6">
            <AgentManagementPanel />
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div>
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  Agent Verification &amp; Disciplinary Control (Technician / Super Admin Only)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Review onboarded agent KYC profiles, approve verified agents, or enforce disciplinary suspension / permanent ban via <span className="font-mono">manage-agent-approval</span>.
                </p>
              </div>
              {agents.length === 0 ? (
                <div className="border border-dashed border-slate-200 rounded-2xl p-8 text-center space-y-1">
                  <p className="text-sm font-semibold text-[#111827]">No agent KYC profiles registered yet</p>
                  <p className="text-xs text-slate-500">
                    Agents appear here after accepting their Supabase Auth invitation and submitting KYC payout details.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {agents.map((ag) => {
                    const isBusy = busyAgentId === ag.agentId;
                    return (
                      <div
                        key={ag.agentId}
                        className="border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="space-y-1 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#111827]">{ag.fullName}</span>
                            <span className="font-mono text-slate-500">({ag.absuId})</span>
                            <span
                              className={`font-bold px-2 py-0.5 rounded text-[11px] uppercase ${
                                ag.status === 'Approved'
                                  ? 'bg-green-50 text-[#15803D]'
                                  : ag.status === 'Pending Approval'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {ag.status}
                            </span>
                          </div>
                          <p className="text-slate-600">
                            Area: <strong>{ag.operatingArea}</strong> · Phone:{' '}
                            <span className="font-mono">{ag.phone}</span> · Email:{' '}
                            <span className="font-mono">{ag.email}</span> · NIN Last-4:{' '}
                            <span className="font-mono">••••{ag.ninLast4 || '0000'}</span>
                          </p>
                          <p className="text-slate-600">
                            Payout Bank: {ag.bankName || 'Pending'} ({ag.accountNumber || '—'}) · Doc:{' '}
                            <span className="font-mono">{ag.idDocumentName}</span>
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void executeAgentKycReview(ag.agentId, 'Approved')}
                            className="px-3.5 py-2 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl disabled:opacity-50"
                          >
                            {isBusy ? 'Saving...' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmAgentKycAction({ agent: ag, decision: 'Rejected' })
                            }
                            className="px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmAgentKycAction({ agent: ag, decision: 'Suspended' })
                            }
                            className="px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 disabled:opacity-50"
                          >
                            Suspend
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmAgentKycAction({ agent: ag, decision: 'Banned' })
                            }
                            className="px-3.5 py-2 text-xs font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100 disabled:opacity-50"
                          >
                            Ban
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SUG ADMINISTRATION & TECHNICIAN TEAM GOVERNANCE (LIVE SUPABASE INVITATIONS) */}
        {tab === 'sug_admins' && (
          <div className="space-y-6">
            {currentUser.isDemo && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-amber-950">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Sandbox Preview Session Active</p>
                  <p className="mt-0.5 text-amber-900">
                    Live SUG President, SUG Admin, and Additional Technician invitations require a real authenticated Supabase Technician / Super Admin session so Edge Functions (<span className="font-mono">invite-sug-admin</span>, <span className="font-mono">invite-tech-admin</span>, <span className="font-mono">manage-admin-access</span>) can issue real <span className="font-mono">inviteUserByEmail()</span> invites.
                  </p>
                </div>
              </div>
            )}

            {/* Panel A: SUG President & SUG Admins Directory */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#111827] flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-[#16A34A]" />
                    <span>SUG President &amp; SUG Admins</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Invite verified SUG leadership via Supabase Auth email invitation. Enforces a single active or pending <span className="font-mono">sug_president</span> while supporting multiple active <span className="font-mono">sug_admin</span> reviewers.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isLoadingAdminDirectory}
                    onClick={() => void fetchAdminDirectoryAsTech()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isLoadingAdminDirectory ? 'animate-spin' : ''}`}
                    />
                    <span>{isLoadingAdminDirectory ? 'Syncing...' : 'Refresh'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSugFormError(null);
                      setSugModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Invite SUG President / Admin</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={adminSearch}
                    onChange={(e) => setAdminSearch(e.target.value)}
                    placeholder="Search SUG official name, email, WhatsApp, or office title..."
                    aria-label="Search SUG officials"
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ADMIN_INVITE_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAdminStatusFilter(f.id)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                        adminStatusFilter === f.id
                          ? 'bg-[#111827] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {sugInvitations.length === 0 && bootstrappedSugAccounts.length === 0 ? (
                <div className="border border-dashed border-slate-200 rounded-2xl p-8 text-center space-y-1">
                  <p className="text-sm font-semibold text-[#111827]">
                    No SUG President or SUG Admin accounts provisioned yet
                  </p>
                  <p className="text-xs text-slate-500">
                    Click &ldquo;Invite SUG President / Admin&rdquo; to dispatch a verified Supabase invitation email.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {sugInvitations.map((inv: AdminInvitationRecord) => {
                    const isBusy = busyAdminId === inv.invitationId;
                    const roleLabel =
                      inv.targetRole === 'sug_president' ? 'SUG President' : 'SUG Admin';
                    return (
                      <div
                        key={inv.invitationId}
                        className="border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#111827]">{inv.fullName}</span>
                            <span
                              className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                                inv.targetRole === 'sug_president'
                                  ? 'bg-[#111827] text-white'
                                  : 'bg-slate-100 text-slate-800'
                              }`}
                            >
                              {roleLabel} ({inv.targetRole})
                            </span>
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
                              Invite: {inv.status}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                                inv.accountActive
                                  ? 'bg-emerald-50 text-[#15803D]'
                                  : 'bg-rose-50 text-rose-800'
                              }`}
                            >
                              {inv.accountActive ? 'Active Account' : 'Disabled'}
                            </span>
                          </div>
                          <p className="text-slate-700 break-all">
                            <strong>{inv.officeTitle}</strong> · Email:{' '}
                            <span className="font-mono">{inv.email}</span> · WhatsApp:{' '}
                            <span className="font-mono">{inv.whatsappNumber}</span>
                          </p>
                          <p className="text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              Invited {inv.invitedAt.slice(0, 10)} · Sent{' '}
                              {inv.lastSentAt.slice(0, 16).replace('T', ' ')}
                            </span>
                            <span>Expires {inv.expiresAt.slice(0, 10)}</span>
                            {inv.acceptedAt && (
                              <span className="text-[#15803D]">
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
                              onClick={() =>
                                void executeAdminAction({
                                  action: 'resend',
                                  invitationId: inv.invitationId,
                                })
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-[#15803D] bg-green-50 border border-green-200 rounded-xl hover:bg-green-100 disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                              <span>Resend</span>
                            </button>
                          )}
                          {inv.accountActive && inv.status !== 'revoked' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setConfirmAdminAction({
                                  label: `${inv.fullName} (${roleLabel})`,
                                  email: inv.email,
                                  action: 'disable',
                                  invitationId: inv.invitationId,
                                  userId: inv.targetUserId,
                                })
                              }
                              className="px-3 py-1.5 font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 disabled:opacity-50"
                            >
                              Disable Account
                            </button>
                          )}
                          {!inv.accountActive && inv.status !== 'revoked' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void executeAdminAction({
                                  action: 'enable',
                                  invitationId: inv.invitationId,
                                  userId: inv.targetUserId,
                                })
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-[#15803D] bg-green-50 border border-green-200 rounded-xl hover:bg-green-100 disabled:opacity-50"
                            >
                              <UserCheck className="w-3 h-3" />
                              <span>Re-enable</span>
                            </button>
                          )}
                          {inv.status !== 'revoked' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setConfirmAdminAction({
                                  label: `${inv.fullName} (${roleLabel})`,
                                  email: inv.email,
                                  action: 'revoke',
                                  invitationId: inv.invitationId,
                                  userId: inv.targetUserId,
                                })
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100 disabled:opacity-50"
                            >
                              <Ban className="w-3 h-3" />
                              <span>Revoke</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {bootstrappedSugAccounts.map((acc: BootstrappedAdminAccount) => {
                    const isBusy = busyAdminId === acc.userId;
                    return (
                      <div
                        key={acc.userId}
                        className="border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-slate-50/50"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#111827]">{acc.fullName}</span>
                            <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-bold text-[11px]">
                              {acc.role === 'sug_president' ? 'SUG President' : 'SUG Admin'} · Existing
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                                acc.accountActive
                                  ? 'bg-emerald-50 text-[#15803D]'
                                  : 'bg-rose-50 text-rose-800'
                              }`}
                            >
                              {acc.accountActive ? 'Active Account' : 'Disabled'}
                            </span>
                          </div>
                          <p className="text-slate-600">
                            {acc.officeTitle} · <span className="font-mono">{acc.email}</span>
                            {acc.whatsappNumber ? ` · ${acc.whatsappNumber}` : ''}
                          </p>
                        </div>
                        <div className="shrink-0">
                          {acc.accountActive ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setConfirmAdminAction({
                                  label: acc.fullName,
                                  email: acc.email,
                                  action: 'disable_user',
                                  userId: acc.userId,
                                })
                              }
                              className="px-3 py-1.5 font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 disabled:opacity-50"
                            >
                              Disable Account
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void executeAdminAction({
                                  action: 'enable_user',
                                  userId: acc.userId,
                                })
                              }
                              className="px-3 py-1.5 font-semibold text-[#15803D] bg-green-50 border border-green-200 rounded-xl hover:bg-green-100 disabled:opacity-50"
                            >
                              Re-enable
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Panel B: Technician Team Access (Super Admin Only) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#111827] flex items-center gap-2">
                    <Users className="w-5 h-5 text-[#111827]" />
                    <span>Technician Team Access (Super Admin Only)</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Existing bootstrapped Technician / Super Admin accounts are preserved untouched. Additional Technicians (<span className="font-mono">tech_admin</span>) can only be invited from this authenticated Technician console.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTechFormError(null);
                    setTechModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#111827] hover:bg-slate-800 rounded-xl shrink-0"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Invite Additional Technician</span>
                </button>
              </div>

              {bootstrappedTechAccounts.length === 0 && techInvitations.length === 0 ? (
                <div className="border border-dashed border-slate-200 rounded-2xl p-6 text-center space-y-1">
                  <p className="text-sm font-semibold text-[#111827]">
                    No Technician directory entries synced in this view
                  </p>
                  <p className="text-xs text-slate-500">
                    Sign in with a live Technician / Super Admin Supabase account to inspect existing Technicians or invite additional team members.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {bootstrappedTechAccounts.map((acc) => {
                    const isSelf = acc.userId === currentUser.uid;
                    const isBusy = busyAdminId === acc.userId;
                    const manageCheck = canRoleManageAdminAccount({
                      actorRole: currentUser.role,
                      actorUid: currentUser.uid,
                      actorActive: currentUser.isActive !== false,
                      targetUid: acc.userId,
                    });
                    return (
                      <div
                        key={acc.userId}
                        className="border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#111827]">{acc.fullName}</span>
                            <span className="px-2 py-0.5 rounded bg-[#111827] text-white font-mono text-[11px]">
                              {acc.role}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px]">
                              Bootstrap Protected
                            </span>
                            {isSelf && (
                              <span className="px-2 py-0.5 rounded bg-green-50 text-[#15803D] font-bold text-[11px]">
                                Your Session
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                                acc.accountActive
                                  ? 'bg-emerald-50 text-[#15803D]'
                                  : 'bg-rose-50 text-rose-800'
                              }`}
                            >
                              {acc.accountActive ? 'Active' : 'Disabled'}
                            </span>
                          </div>
                          <p className="text-slate-600">
                            {acc.officeTitle} · <span className="font-mono">{acc.email}</span>
                          </p>
                        </div>

                        {!isSelf && manageCheck.allowed && (
                          <div className="shrink-0">
                            {acc.accountActive ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setConfirmAdminAction({
                                    label: `${acc.fullName} (${acc.role})`,
                                    email: acc.email,
                                    action: 'disable_user',
                                    userId: acc.userId,
                                  })
                                }
                                className="px-3 py-1.5 font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 disabled:opacity-50"
                              >
                                Disable
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void executeAdminAction({
                                    action: 'enable_user',
                                    userId: acc.userId,
                                  })
                                }
                                className="px-3 py-1.5 font-semibold text-[#15803D] bg-green-50 border border-green-200 rounded-xl hover:bg-green-100 disabled:opacity-50"
                              >
                                Re-enable
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {techInvitations.map((inv) => {
                    const isSelf = inv.targetUserId === currentUser.uid;
                    const isBusy = busyAdminId === inv.invitationId;
                    return (
                      <div
                        key={inv.invitationId}
                        className="border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#111827]">{inv.fullName}</span>
                            <span className="px-2 py-0.5 rounded bg-[#111827] text-white font-mono text-[11px]">
                              tech_admin
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded font-bold uppercase text-[11px] ${
                                inv.status === 'accepted'
                                  ? 'bg-green-50 text-[#15803D]'
                                  : inv.status === 'pending'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {inv.status}
                            </span>
                            {isSelf && (
                              <span className="px-2 py-0.5 rounded bg-green-50 text-[#15803D] font-bold text-[11px]">
                                Your Session
                              </span>
                            )}
                          </div>
                          <p className="text-slate-700 break-all">
                            <strong>{inv.officeTitle}</strong> ·{' '}
                            <span className="font-mono">{inv.email}</span> ·{' '}
                            <span className="font-mono">{inv.whatsappNumber}</span>
                          </p>
                          <p className="text-slate-500 font-mono tabular-nums">
                            Invited {inv.invitedAt.slice(0, 10)} · Expires{' '}
                            {inv.expiresAt.slice(0, 10)}
                            {inv.acceptedAt
                              ? ` · Accepted ${inv.acceptedAt.slice(0, 10)}`
                              : ''}
                          </p>
                        </div>

                        {!isSelf && (
                          <div className="flex flex-wrap gap-2 shrink-0">
                            {(inv.status === 'pending' || inv.status === 'expired') && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void executeAdminAction({
                                    action: 'resend',
                                    invitationId: inv.invitationId,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-[#15803D] bg-green-50 border border-green-200 rounded-xl hover:bg-green-100 disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                                <span>Resend</span>
                              </button>
                            )}
                            {inv.accountActive && inv.status !== 'revoked' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setConfirmAdminAction({
                                    label: `${inv.fullName} (tech_admin)`,
                                    email: inv.email,
                                    action: 'disable',
                                    invitationId: inv.invitationId,
                                    userId: inv.targetUserId,
                                  })
                                }
                                className="px-3 py-1.5 font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 disabled:opacity-50"
                              >
                                Disable
                              </button>
                            )}
                            {!inv.accountActive && inv.status !== 'revoked' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void executeAdminAction({
                                    action: 'enable',
                                    invitationId: inv.invitationId,
                                    userId: inv.targetUserId,
                                  })
                                }
                                className="px-3 py-1.5 font-semibold text-[#15803D] bg-green-50 border border-green-200 rounded-xl hover:bg-green-100 disabled:opacity-50"
                              >
                                Re-enable
                              </button>
                            )}
                            {inv.status !== 'revoked' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setConfirmAdminAction({
                                    label: `${inv.fullName} (tech_admin)`,
                                    email: inv.email,
                                    action: 'revoke',
                                    invitationId: inv.invitationId,
                                    userId: inv.targetUserId,
                                  })
                                }
                                className="px-3 py-1.5 font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100 disabled:opacity-50"
                              >
                                Revoke
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* LODGES AUDIT & DELETE */}
        {tab === 'lodges' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-display font-bold text-[#111827]">
              All Marketplace Lodges (Super Admin Audit &amp; Removal)
            </h2>
            {properties.length === 0 ? (
              <p className="text-sm text-slate-500">No lodges listed in marketplace yet.</p>
            ) : (
            <div className="space-y-3">
              {properties.map((p) => (
                <div
                  key={p.propertyId}
                  className="border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1.5">
                    <p className="text-sm font-bold text-[#111827]">{p.title}</p>
                    <p className="text-slate-600">
                      Status: <strong>{p.lodgeStatus}</strong> · Agent: {p.agentName} · Landlord: {p.landlordName} ({p.landlordPhone}) · Rooms: {p.rooms?.length || p.availableRooms}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#15803D]">
                        <Lock className="w-3 h-3" />
                        <span>Docs:</span>
                      </span>
                      {p.propertyDocuments && p.propertyDocuments.length > 0 ? (
                        p.propertyDocuments.map((doc) => (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() => void handleOpenPrivateDoc(doc.fileName, doc.storagePath)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 border border-emerald-200 rounded font-medium text-[#111827] hover:border-[#16A34A]"
                          >
                            <FileText className="w-3 h-3 text-[#16A34A]" />
                            <span>{doc.fileName}</span>
                          </button>
                        ))
                      ) : (
                        <span className="font-mono text-slate-500">{p.landlordAuthorizationDoc}</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteLodgeAsSuperAdmin(p.propertyId)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Fraudulent Lodge</span>
                  </button>
                </div>
              ))}
            </div>
            )}
          </div>
        )}

        {/* 48H SPLITS & SETTLEMENT TRANSFERS */}
        {tab === 'splits' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  48-Hour Payment Hold &amp; Paystack Split Transfers
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Splits execute at split_at = paid_at + 48 hours unless locked under refund_pending (40% Agent / 35% SUG / 25% Tech Team + 100% Inspection Fee).
                </p>
              </div>
              <button
                type="button"
                onClick={triggerProcessSplitsAsSuperAdmin}
                className="min-h-[48px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Trigger 48h Process Splits</span>
              </button>
            </div>

            {settlements.length === 0 ? (
              <p className="text-sm text-slate-500">No split settlement transfers logged yet.</p>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Booking Ref</th>
                    <th className="py-2 pr-3">Recipient</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {settlements.map((s) => (
                    <tr key={s.settlementId}>
                      <td className="py-2.5 pr-3">{s.bookingReference}</td>
                      <td className="py-2.5 pr-3 font-sans">{s.recipientName}</td>
                      <td className="py-2.5 pr-3 uppercase">{s.recipientType}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {formatNairaFromKobo(s.amountKobo)}
                      </td>
                      <td className="py-2.5 pr-3">{s.status}</td>
                      <td className="py-2.5 text-right">
                        {s.status === 'failed' ? (
                          <button
                            type="button"
                            onClick={() => retrySettlementTransferAsSuperAdmin(s.settlementId)}
                            className="px-2.5 py-1 bg-[#16A34A] text-white rounded-lg font-sans font-bold"
                          >
                            Retry ({s.retryCount}/3)
                          </button>
                        ) : (
                          <span className="text-[#15803D]">Verified</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </div>
        )}

        {/* PAYSTACK REFUNDS */}
        {tab === 'refunds' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div>
              <h2 className="text-lg font-display font-bold text-[#111827]">
                Paystack Refund Execution &amp; Retry Console (Super Admin Only)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Refunded transactions automatically yield ₦0 across Agent, SUG, Tech Team, and Inspection Fee allocations.
              </p>
            </div>
            {refunds.length === 0 ? (
              <p className="text-sm text-slate-500">No refund records found.</p>
            ) : (
              <div className="space-y-3">
                {refunds.map((r) => {
                  const linkedDispute = disputes.find((d) => d.bookingId === r.bookingId);
                  return (
                    <div
                      key={r.refundId}
                      className="border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                    >
                      <div className="space-y-1">
                        <p className="font-mono font-bold text-[#111827]">
                          {r.bookingReference} · {formatNairaFromKobo(r.amountKobo)} · Status:{' '}
                          <span className="uppercase">{r.status}</span>
                        </p>
                        <p className="text-slate-700">Reason: {r.reason}</p>
                        {linkedDispute && (
                          <p className="text-slate-500">SUG Case: {linkedDispute.status}</p>
                        )}
                        {r.failureReason && (
                          <p className="text-rose-700 font-semibold">{r.failureReason}</p>
                        )}
                      </div>
                      {r.status !== 'processed' && (
                        <div className="flex flex-wrap gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => processApprovedRefund(r.bookingId, 'processed')}
                            className="px-4 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white font-bold rounded-xl"
                          >
                            Execute / Retry Paystack Refund
                          </button>
                          <button
                            type="button"
                            onClick={() => processApprovedRefund(r.bookingId, 'failed')}
                            className="px-3 py-2 bg-rose-50 text-rose-800 border border-rose-200 font-semibold rounded-xl"
                          >
                            Simulate Failed Refund
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SYSTEM DIAGNOSTICS, WEBHOOKS, NOTIF DELIVERY LOGS, BACKUPS & AUDIT LOGS */}
        {tab === 'diagnostics' && (
          <div className="space-y-6">
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs text-slate-500">Supabase (jjidjcnyknoavmefrrpi)</p>
                <p className="text-lg font-display font-bold text-[#111827] mt-1">
                  {supabaseConnected
                    ? 'Connected'
                    : supabaseConfigured
                    ? 'Configured'
                    : 'Awaiting Secrets'}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs text-slate-500">Realtime Channel</p>
                <p className="text-lg font-display font-bold text-[#16A34A] mt-1">
                  {realtimeConnected ? 'Subscribed' : 'Standby'}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs text-slate-500">Paystack Mode</p>
                <p className="text-lg font-mono font-bold text-amber-800 mt-1">
                  {settings.paymentMode}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs text-slate-500">Database Backups</p>
                <p className="text-lg font-mono font-bold text-[#16A34A] mt-1">
                  {backups.length}
                </p>
              </div>
            </div>

            {/* Notification Delivery Logs (WhatsApp / SMS / Email) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="text-base font-display font-bold text-[#111827] flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#16A34A]" />
                <span>WhatsApp / SMS Notification Delivery Logs</span>
              </h2>
              {notificationLogs.length === 0 ? (
                <p className="text-xs text-slate-500">No notification delivery logs recorded yet.</p>
              ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3">Recipient</th>
                      <th className="py-2 pr-3">Channel</th>
                      <th className="py-2 pr-3">Template</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Info</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {notificationLogs.map((log) => (
                      <tr key={log.logId}>
                        <td className="py-2 pr-3 font-sans">
                          {log.recipientName} ({log.recipientPhone})
                        </td>
                        <td className="py-2 pr-3 uppercase">{log.channel}</td>
                        <td className="py-2 pr-3">{log.templateName}</td>
                        <td className="py-2 pr-3 uppercase font-bold">{log.status}</td>
                        <td className="py-2 pr-3 font-sans text-slate-500">
                          {log.lastError || `Retries: ${log.retryCount}`}
                        </td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() => retryNotificationLogAsAdmin(log.logId)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-[#111827] rounded-lg font-sans font-semibold"
                          >
                            Retry
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-display font-bold text-[#111827] flex items-center gap-2">
                  <Webhook className="w-4 h-4 text-[#16A34A]" />
                  <span>Paystack Webhook Idempotency Monitor</span>
                </h2>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => simulateWebhookCheck(false)}
                    className="px-3.5 py-2 text-xs font-bold text-white bg-[#16A34A] rounded-xl"
                  >
                    Test Signed Webhook
                  </button>
                  <button
                    type="button"
                    onClick={() => simulateWebhookCheck(true)}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-800 border border-slate-200 rounded-xl"
                  >
                    Test Duplicate Guard
                  </button>
                </div>
              </div>
              {paymentEvents.length === 0 ? (
                <p className="text-xs text-slate-500">No Paystack webhook events recorded yet.</p>
              ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3">Webhook ID</th>
                      <th className="py-2 pr-3">Booking</th>
                      <th className="py-2 pr-3">Event</th>
                      <th className="py-2 pr-3 text-right">Amount</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paymentEvents.map((evt) => (
                      <tr key={evt.eventId}>
                        <td className="py-2 pr-3">{evt.webhookId}</td>
                        <td className="py-2 pr-3">{evt.bookingReference}</td>
                        <td className="py-2 pr-3">{evt.eventType}</td>
                        <td className="py-2 pr-3 text-right">{formatNairaFromKobo(evt.amountKobo)}</td>
                        <td className="py-2">{evt.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div>
                <h2 className="text-base font-display font-bold text-[#111827]">
                  Server-Verified Paystack Transactions Ledger ({transactions.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Written exclusively after server-side Paystack verification or verified webhook confirmation (integer kobo).
                </p>
              </div>
              {transactions.length === 0 ? (
                <p className="text-xs text-slate-500">No verified online transactions logged yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3">Paystack Ref</th>
                        <th className="py-2 pr-3">Booking Ref</th>
                        <th className="py-2 pr-3 text-right">Amount</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 text-right">Verified</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {transactions.map((tx) => (
                        <tr key={tx.transactionId}>
                          <td className="py-2 pr-3">{tx.paystackReference}</td>
                          <td className="py-2 pr-3">{tx.bookingReference}</td>
                          <td className="py-2 pr-3 text-right font-bold">
                            {formatNairaFromKobo(tx.amountKobo)}
                          </td>
                          <td className="py-2 pr-3 uppercase text-[#15803D] font-bold">{tx.status}</td>
                          <td className="py-2 text-right">
                            {tx.verifiedByServer ? 'Server Verified' : 'Pending'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-display font-bold text-[#111827] flex items-center gap-2">
                    <Database className="w-4 h-4 text-[#16A34A]" />
                    <span>Backups &amp; Snapshots</span>
                  </h2>
                  <button
                    type="button"
                    onClick={createBackupSnapshot}
                    className="px-3 py-1.5 text-xs font-bold text-white bg-[#16A34A] rounded-xl"
                  >
                    Create Snapshot
                  </button>
                </div>
                {backups.length === 0 ? (
                  <p className="text-xs text-slate-500">No backup snapshots created yet.</p>
                ) : (
                  backups.map((b) => (
                    <div key={b.backupId} className="border border-slate-200 rounded-xl p-3 text-xs flex justify-between">
                      <div>
                        <p className="font-semibold">{b.label}</p>
                        <p className="font-mono text-slate-500">
                          {b.tablesCount} tables · {b.recordsCount} records
                        </p>
                      </div>
                      <span className="font-bold text-[#15803D]">{b.status}</span>
                    </div>
                  ))
                )}
                <div className="pt-2 space-y-2">
                  <h3 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <HardDrive className="w-3.5 h-3.5" />
                    <span>Secrets Status (Masked Server-Side)</span>
                  </h3>
                  <p className="text-xs font-mono text-slate-500 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>PAYSTACK_SECRET_KEY / SERVICE_ROLE_KEY: Server-Side Only</span>
                  </p>
                  {appErrorLogs.map((err) => (
                    <div key={err.id} className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs">
                      <p className="font-mono font-bold text-amber-900">[{err.level}]</p>
                      <p className="text-amber-950">{err.message}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
                <h2 className="text-base font-display font-bold text-[#111827] flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#16A34A]" />
                  <span>Immutable Audit Logs</span>
                </h2>
                {auditLogs.length === 0 ? (
                  <p className="text-xs text-slate-500">No audit events logged yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs max-h-96 overflow-y-auto">
                    {auditLogs.map((log) => (
                      <div key={log.logId} className="py-2.5">
                        <p className="font-mono font-bold text-[#111827]">{log.action}</p>
                        <p className="text-slate-600">{log.summary}</p>
                        <p className="font-mono text-slate-400">
                          {log.actorName} ({log.actorRole}) · {log.createdAt.slice(0, 16).replace('T', ' ')}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'support_inbox' && <SupportInboxPanel mode="tech_central" />}
      </div>

      {/* Modal 1: Invite SUG President or SUG Admin */}
      {sugModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-sug-modal-title"
          className="fixed inset-0 z-50 bg-black/60 flex items-start sm:items-center justify-center p-4 overflow-y-auto"
        >
          <form
            onSubmit={handleInviteSugSubmit}
            className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200 shadow-xl my-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#16A34A]">Official Governance Invitation</p>
                <h3 id="invite-sug-modal-title" className="text-lg font-display font-bold text-[#111827]">
                  Invite SUG President / SUG Admin
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close SUG invitation modal"
                onClick={() => setSugModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="sug-inv-role"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Assigned Role <span className="text-rose-600">*</span>
                </label>
                <select
                  id="sug-inv-role"
                  value={sugTargetRole}
                  onChange={(e) => {
                    const next = e.target.value as 'sug_admin' | 'sug_president';
                    setSugTargetRole(next);
                    if (next === 'sug_president' && sugOfficeTitle === 'SUG Accommodation Admin') {
                      setSugOfficeTitle('SUG President, ABSU Uturu');
                    } else if (next === 'sug_admin' && sugOfficeTitle === 'SUG President, ABSU Uturu') {
                      setSugOfficeTitle('SUG Accommodation Admin');
                    }
                  }}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  <option value="sug_admin">SUG Admin (sug_admin)</option>
                  <option value="sug_president">SUG President (sug_president)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="sug-inv-office"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Office Title <span className="text-rose-600">*</span>
                </label>
                <input
                  id="sug-inv-office"
                  required
                  value={sugOfficeTitle}
                  onChange={(e) => setSugOfficeTitle(e.target.value)}
                  placeholder="e.g. SUG Director of Welfare"
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="sug-inv-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Full Name <span className="text-rose-600">*</span>
              </label>
              <input
                id="sug-inv-name"
                required
                value={sugFullName}
                onChange={(e) => setSugFullName(e.target.value)}
                placeholder="e.g. Comr. Chinedu Okeke"
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="sug-inv-email"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Official Email Address <span className="text-rose-600">*</span>
                </label>
                <input
                  id="sug-inv-email"
                  type="email"
                  required
                  value={sugEmail}
                  onChange={(e) => setSugEmail(e.target.value)}
                  placeholder="sug.official@absu.edu.ng"
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label
                  htmlFor="sug-inv-wa"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  WhatsApp Number <span className="text-rose-600">*</span>
                </label>
                <input
                  id="sug-inv-wa"
                  type="tel"
                  required
                  value={sugWhatsapp}
                  onChange={(e) => setSugWhatsapp(e.target.value)}
                  placeholder="0803 123 4567"
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            {sugFormError && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{sugFormError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSugModalOpen(false)}
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sugSubmitting}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl disabled:opacity-60"
              >
                <Mail className="w-4 h-4" />
                <span>{sugSubmitting ? 'Sending Invitation...' : 'Send Official SUG Invitation'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 2: Invite Additional Technician (Super Admin Only) */}
      {techModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-tech-modal-title"
          className="fixed inset-0 z-50 bg-black/60 flex items-start sm:items-center justify-center p-4 overflow-y-auto"
        >
          <form
            onSubmit={handleInviteTechSubmit}
            className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200 shadow-xl my-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#16A34A]">Technician / Super Admin Provisioning</p>
                <h3 id="invite-tech-modal-title" className="text-lg font-display font-bold text-[#111827]">
                  Invite Additional Technician (tech_admin)
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close Technician invitation modal"
                onClick={() => setTechModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-600">
              Technicians cannot register publicly. This dispatches an official Supabase Auth invitation via <span className="font-mono">invite-tech-admin</span> and locks role <span className="font-mono font-bold text-[#111827]">tech_admin</span> server-side.
            </div>

            <div>
              <label
                htmlFor="tech-inv-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Full Name <span className="text-rose-600">*</span>
              </label>
              <input
                id="tech-inv-name"
                required
                value={techFullName}
                onChange={(e) => setTechFullName(e.target.value)}
                placeholder="e.g. Engr. Uchenna Okafor"
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="tech-inv-email"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Official Email Address <span className="text-rose-600">*</span>
                </label>
                <input
                  id="tech-inv-email"
                  type="email"
                  required
                  value={techEmail}
                  onChange={(e) => setTechEmail(e.target.value)}
                  placeholder="tech.ops@absu-lodgesafe.ng"
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label
                  htmlFor="tech-inv-wa"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  WhatsApp Number <span className="text-rose-600">*</span>
                </label>
                <input
                  id="tech-inv-wa"
                  type="tel"
                  required
                  value={techWhatsapp}
                  onChange={(e) => setTechWhatsapp(e.target.value)}
                  placeholder="0803 123 4567"
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="tech-inv-office"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Office / Role Title <span className="text-rose-600">*</span>
              </label>
              <input
                id="tech-inv-office"
                required
                value={techOfficeTitle}
                onChange={(e) => setTechOfficeTitle(e.target.value)}
                placeholder="e.g. Lead Backend Technician"
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
              />
            </div>

            {techFormError && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{techFormError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTechModalOpen(false)}
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={techSubmitting}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-[#111827] hover:bg-slate-800 rounded-xl disabled:opacity-60"
              >
                <Mail className="w-4 h-4" />
                <span>{techSubmitting ? 'Sending Invitation...' : 'Invite Additional Technician'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirmation Dialog: Admin Disable / Revoke */}
      {confirmAdminAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-admin-action-title"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="confirm-admin-action-title" className="text-base font-display font-bold text-[#111827]">
                    {confirmAdminAction.action === 'revoke'
                      ? 'Revoke Official Invitation?'
                      : 'Disable Official Account?'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {confirmAdminAction.label} · {confirmAdminAction.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                onClick={() => setConfirmAdminAction(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {confirmAdminAction.action === 'revoke'
                ? 'Revoking permanently invalidates this invitation and blocks access while retaining audit history.'
                : 'Disabling immediately blocks this account from signing in or calling admin Edge Functions without deleting invitation or audit history. You can re-enable later.'}
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAdminAction(null)}
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyAdminId)}
                onClick={() =>
                  void executeAdminAction({
                    action: confirmAdminAction.action,
                    invitationId: confirmAdminAction.invitationId,
                    userId: confirmAdminAction.userId,
                  })
                }
                className={`px-4 py-2.5 text-xs font-bold text-white rounded-xl disabled:opacity-60 ${
                  confirmAdminAction.action === 'revoke'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-amber-700 hover:bg-amber-800'
                }`}
              >
                {busyAdminId
                  ? 'Applying...'
                  : confirmAdminAction.action === 'revoke'
                  ? 'Confirm Revoke'
                  : 'Confirm Disable Account'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog: Agent KYC Reject / Suspend / Ban */}
      {confirmAgentKycAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-kyc-action-title"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="confirm-kyc-action-title" className="text-base font-display font-bold text-[#111827]">
                    {confirmAgentKycAction.decision} Agent KYC Profile?
                  </h3>
                  <p className="text-xs text-slate-500">
                    {confirmAgentKycAction.agent.fullName} ({confirmAgentKycAction.agent.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                onClick={() => setConfirmAgentKycAction(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Confirm changing this agent&apos;s verification status to{' '}
              <strong>{confirmAgentKycAction.decision}</strong>. Suspended or Banned agents are blocked from Supabase Auth login and property submissions.
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAgentKycAction(null)}
                className="px-4 py-2.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAgentId === confirmAgentKycAction.agent.agentId}
                onClick={() =>
                  void executeAgentKycReview(
                    confirmAgentKycAction.agent.agentId,
                    confirmAgentKycAction.decision
                  )
                }
                className="px-4 py-2.5 text-xs font-bold text-white bg-rose-700 hover:bg-rose-800 rounded-xl disabled:opacity-60"
              >
                {busyAgentId === confirmAgentKycAction.agent.agentId
                  ? 'Updating...'
                  : `Confirm ${confirmAgentKycAction.decision}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {signedDocViewer && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-[#111827] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#16A34A]" />
                <span>Private Document — {signedDocViewer.title}</span>
              </h3>
              <button
                type="button"
                onClick={() => setSignedDocViewer(null)}
                className="text-xs font-semibold text-slate-600 hover:text-[#111827]"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Temporary signed URL valid for 120 seconds from private bucket property-documents.
            </p>
            <a
              href={signedDocViewer.signedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#16A34A] text-white text-xs font-bold rounded-xl"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Open Signed Document</span>
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
