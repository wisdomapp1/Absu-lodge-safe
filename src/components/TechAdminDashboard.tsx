import React, { useMemo, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  KeyRound,
  Landmark,
  Lock,
  LogOut,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Server,
  Settings,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  Webhook,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import {
  formatNairaFromKobo,
  generateFinancialCsv,
  summarizeFinancialLedger,
} from '../domain/finance';
import { isSuperAdminRole } from '../domain/types';

type SuperTab =
  | 'overview'
  | 'landlords_gov'
  | 'settings'
  | 'agents'
  | 'sug_admins'
  | 'lodges'
  | 'splits'
  | 'refunds'
  | 'diagnostics';

export function TechAdminDashboard() {
  const {
    currentUser,
    supabaseConfigured,
    supabaseConnected,
    realtimeConnected,
    agents,
    sugAdmins,
    bankChangeRequests,
    beneficiaryAccounts,
    commissionAllocations,
    notificationLogs,
    properties,
    bookings,
    disputes,
    settlements,
    refunds,
    paymentEvents,
    backups,
    auditLogs,
    appErrorLogs,
    settings,
    setActivePage,
    updatePlatformSettings,
    reviewBankChangeRequestAsAdmin,
    adminVerifyDirectRentPayment,
    retryNotificationLogAsAdmin,
    reviewAgentAsSuperAdmin,
    createSugAdminAsSuperAdmin,
    toggleSugAdminStatusAsSuperAdmin,
    deleteLodgeAsSuperAdmin,
    triggerProcessSplitsAsSuperAdmin,
    retrySettlementTransferAsSuperAdmin,
    processApprovedRefund,
    simulateWebhookCheck,
    createBackupSnapshot,
    logoutUser,
    showToast,
  } = useMarketplace();

  const [tab, setTab] = useState<SuperTab>('overview');
  const [newSugName, setNewSugName] = useState('');
  const [newSugEmail, setNewSugEmail] = useState('');
  const [newSugPhone, setNewSugPhone] = useState('');
  const [newSugOffice, setNewSugOffice] = useState('SUG Accommodation Admin');

  // Platform Settings Form State
  const [commPct, setCommPct] = useState(String(settings.agentCommissionPct));
  const [infraFeeNaira, setInfraFeeNaira] = useState(String(Math.round(settings.infrastructureFeeKobo / 100)));
  const [inspFeeNaira, setInspFeeNaira] = useState(String(Math.round(settings.inspectionFeeKobo / 100)));
  const [lockMins, setLockMins] = useState(String(settings.reservationWindowMinutes));
  const [gateLat, setGateLat] = useState(String(settings.absuMainGateLat));
  const [gateLng, setGateLng] = useState(String(settings.absuMainGateLng));
  const [gateLabel, setGateLabel] = useState(settings.absuMainGateLabel);

  if (!currentUser || !isSuperAdminRole(currentUser.role)) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold text-[#111827]">
          Super Admin Control Centre Restricted
        </h1>
        <p className="text-sm text-slate-600">
          Sign in as the Platform Super Admin to manage commission rules, landlord bank change approvals, direct rent verification, 40/35/25 + Infra splits, and system diagnostics.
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

  const summary = useMemo(() => summarizeFinancialLedger(bookings), [bookings]);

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

  const handleCreateSugAdmin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSugName.trim() || !newSugEmail.trim() || !newSugPhone.trim()) return;
    const res = createSugAdminAsSuperAdmin({
      fullName: newSugName,
      email: newSugEmail,
      phone: newSugPhone,
      officeTitle: newSugOffice,
    });
    if (res.ok) {
      setNewSugName('');
      setNewSugEmail('');
      setNewSugPhone('');
    } else {
      showToast('error', res.error || 'Could not create SUG Admin.');
    }
  };

  const openConfirmLink = (token: string) => {
    window.history.pushState({}, '', `/?confirmToken=${encodeURIComponent(token)}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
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

  const pendingBankChangesCount = bankChangeRequests.filter((r) => r.status === 'pending').length;

  const tabs: { id: SuperTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview & Ledger', icon: <Activity className="w-4 h-4" /> },
    {
      id: 'landlords_gov',
      label:
        pendingBankChangesCount > 0
          ? `Rent & Bank Changes (${pendingBankChangesCount})`
          : 'Rent & Bank Changes',
      icon: <Landmark className="w-4 h-4" />,
    },
    { id: 'settings', label: 'Platform Settings', icon: <Settings className="w-4 h-4" /> },
    { id: 'agents', label: 'Agents KYC', icon: <Users className="w-4 h-4" /> },
    { id: 'sug_admins', label: 'SUG Admins', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'lodges', label: 'Lodges Audit', icon: <Building2 className="w-4 h-4" /> },
    { id: 'splits', label: '48h Splits', icon: <RefreshCw className="w-4 h-4" /> },
    { id: 'refunds', label: 'Refunds', icon: <RotateCcw className="w-4 h-4" /> },
    { id: 'diagnostics', label: 'Webhooks, Notifs & Logs', icon: <Server className="w-4 h-4" /> },
  ];

  return (
    <div className="bg-slate-50 min-h-screen text-[#111827]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="bg-[#111827] text-white rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#16A34A] inline-flex items-center gap-1.5">
                <Server className="w-4 h-4" />
                <span>Super Admin Control Centre · Project jjidjcnyknoavmefrrpi</span>
              </p>
              <h1 className="text-2xl font-display font-bold mt-1">
                ABSU Lodge Super Admin &amp; Treasury Console
              </h1>
              <p className="text-xs text-slate-300 mt-1">
                Full governance: 40/35/25 Commission + 100% Platform Infrastructure Fee accounting, Landlord Bank Change approvals, Direct Rent verification fallback, pricing configuration, and diagnostics.
              </p>
            </div>
            <button
              type="button"
              onClick={logoutUser}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-rose-200 bg-slate-800 border border-rose-500/40 rounded-xl hover:bg-rose-950/60 shrink-0 self-start"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap ${
                  tab === t.id
                    ? 'bg-[#16A34A] text-white'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* OVERVIEW & SEPARATED REVENUE LEDGER */}
        {tab === 'overview' && (
          <div className="space-y-6">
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
                <p className="text-xs text-slate-500">Verified Agent Share (40% of {settings.agentCommissionPct}%)</p>
                <p className="text-2xl font-mono font-bold text-[#111827] tabular-nums mt-1">
                  {formatNairaFromKobo(summary.totalAgentEarningsKobo)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs text-slate-500">ABSU SUG Share (35% of {settings.agentCommissionPct}%)</p>
                <p className="text-2xl font-mono font-bold text-[#15803D] tabular-nums mt-1">
                  {formatNairaFromKobo(summary.totalSugAllocationKobo)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <p className="text-xs text-slate-500">Technical Team Share (25% of {settings.agentCommissionPct}%)</p>
                <p className="text-2xl font-mono font-bold text-[#111827] tabular-nums mt-1">
                  {formatNairaFromKobo(summary.totalPlatformAgentShareKobo)}
                </p>
              </div>
              <div className="bg-white border-2 border-[#16A34A] bg-green-50/50 rounded-2xl p-5">
                <p className="text-xs font-bold text-[#15803D]">
                  Platform Infrastructure Fee ({formatNairaFromKobo(settings.infrastructureFeeKobo)} × 100%)
                </p>
                <p className="text-2xl font-mono font-bold text-[#16A34A] tabular-nums mt-1">
                  {formatNairaFromKobo(summary.totalInfrastructureFeeKobo)}
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-display font-bold text-[#111827]">
                  Separated Treasury &amp; Beneficiary Accounts
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Platform Total (25% Tech Team + 100% Infrastructure):{' '}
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
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
                <h3 className="text-base font-display font-bold text-[#111827]">
                  Commission &amp; Infrastructure Allocation Ledger ({commissionAllocations.length})
                </h3>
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
                Platform Commission, Fee &amp; Campus Map Settings
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Adjust global platform fees, 30-minute reservation lock window, and ABSU Main Gate directions origin. Commission split remains fixed at 40% Agent / 35% SUG / 25% Technical Team.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Agent Commission (% of Annual Rent)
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
                  Platform Infrastructure Fee (₦ — 100% Platform)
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
                  Optional Inspection Fee (₦ — Default ₦0)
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

        {/* AGENTS KYC MANAGEMENT */}
        {tab === 'agents' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-display font-bold text-[#111827]">
              Agent Verification &amp; Disciplinary Control (Super Admin Only)
            </h2>
            <div className="space-y-4">
              {agents.map((ag) => (
                <div
                  key={ag.agentId}
                  className="border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#111827]">{ag.fullName}</span>
                      <span className="font-mono text-slate-500">({ag.absuId})</span>
                      <span
                        className={`font-bold px-2.5 py-0.5 rounded-full ${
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
                      Area: <strong>{ag.operatingArea}</strong> · Phone: {ag.phone} · Email: {ag.email} · NIN Last-4: <span className="font-mono">••••{ag.ninLast4 || '0000'}</span>
                    </p>
                    <p className="text-slate-600">
                      Payout Bank: {ag.bankName} ({ag.accountNumber}) · Doc: <span className="font-mono">{ag.idDocumentName}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => reviewAgentAsSuperAdmin(ag.agentId, 'Approved')}
                      className="px-3.5 py-2 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => reviewAgentAsSuperAdmin(ag.agentId, 'Rejected')}
                      className="px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => reviewAgentAsSuperAdmin(ag.agentId, 'Suspended')}
                      className="px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl"
                    >
                      Suspend
                    </button>
                    <button
                      type="button"
                      onClick={() => reviewAgentAsSuperAdmin(ag.agentId, 'Banned')}
                      className="px-3.5 py-2 text-xs font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl"
                    >
                      Ban
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SUG ADMINS MANAGEMENT */}
        {tab === 'sug_admins' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-display font-bold text-[#111827]">
                Authorized SUG Admin Accounts
              </h2>
              <div className="space-y-3">
                {sugAdmins.map((s) => (
                  <div
                    key={s.uid}
                    className="border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#111827]">{s.fullName}</p>
                      <p className="text-slate-600">
                        {s.officeTitle} · {s.email} · {s.phone}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleSugAdminStatusAsSuperAdmin(s.uid)}
                      className={`px-3 py-1.5 font-bold rounded-xl border ${
                        s.active
                          ? 'bg-green-50 text-[#15803D] border-green-200'
                          : 'bg-rose-50 text-rose-800 border-rose-200'
                      }`}
                    >
                      {s.active ? 'Active (Disable)' : 'Disabled (Enable)'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleCreateSugAdmin}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
            >
              <h2 className="text-base font-display font-bold text-[#111827] flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#16A34A]" />
                <span>Create New SUG Admin</span>
              </h2>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  required
                  value={newSugName}
                  onChange={(e) => setNewSugName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">SUG Email</label>
                <input
                  type="email"
                  required
                  value={newSugEmail}
                  onChange={(e) => setNewSugEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                <input
                  required
                  value={newSugPhone}
                  onChange={(e) => setNewSugPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Office Title</label>
                <input
                  required
                  value={newSugOffice}
                  onChange={(e) => setNewSugOffice(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[48px] py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl"
              >
                Create SUG Admin Account
              </button>
            </form>
          </div>
        )}

        {/* LODGES AUDIT & DELETE */}
        {tab === 'lodges' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-display font-bold text-[#111827]">
              All Marketplace Lodges (Super Admin Audit &amp; Removal)
            </h2>
            <div className="space-y-3">
              {properties.map((p) => (
                <div
                  key={p.propertyId}
                  className="border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="text-sm font-bold text-[#111827]">{p.title}</p>
                    <p className="text-slate-600">
                      Status: <strong>{p.lodgeStatus}</strong> · Agent: {p.agentName} · Landlord: {p.landlordName} ({p.landlordPhone}) · Rooms: {p.rooms?.length || p.availableRooms}
                    </p>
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
                  Splits execute at split_at = paid_at + 48 hours unless locked under refund_pending (40% Agent / 35% SUG / 25% Tech Team + 100% Infra Fee).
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
                Refunded transactions automatically yield ₦0 across Agent, SUG, Tech Team, and Infrastructure allocations.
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
                {backups.map((b) => (
                  <div key={b.backupId} className="border border-slate-200 rounded-xl p-3 text-xs flex justify-between">
                    <div>
                      <p className="font-semibold">{b.label}</p>
                      <p className="font-mono text-slate-500">
                        {b.tablesCount} tables · {b.recordsCount} records
                      </p>
                    </div>
                    <span className="font-bold text-[#15803D]">{b.status}</span>
                  </div>
                ))}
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
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
