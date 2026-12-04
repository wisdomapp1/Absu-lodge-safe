import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileWarning,
  Landmark,
  Lock,
  LogOut,
  MessageCircle,
  PhoneCall,
  Send,
  Star,
} from 'lucide-react';
import { StudentSection, useMarketplace } from '../context/MarketplaceContext';
import { formatNairaFromKobo } from '../domain/finance';
import { STUDENT_SECTION_LABELS } from '../domain/navigation';
import { BookingRecord, DisputeReason } from '../domain/types';
import {
  buildStudentToAgentWhatsAppLink,
  INSPECTION_TIME_SLOTS,
  isInspectionConfirmationEligible,
} from '../domain/validation';
import { MySupportRequestsPanel } from './MySupportRequestsPanel';
import { NotificationsPanel } from './NotificationsPanel';

const DISPUTE_REASONS: DisputeReason[] = [
  'Agent did not show up',
  'Lodge is fake',
  'Caretaker does not know agent',
  'Lodge already taken',
  'Agent asked for extra money',
  'Property differs from advertised photographs.',
  'Landlord authorization could not be verified.',
];

export function StudentDashboard() {
  const {
    currentUser,
    bookings,
    transactions,
    disputes,
    notifications,
    properties,
    reservations,
    settings,
    studentSection: section,
    setStudentSection: setSection,
    openPropertyDetails,
    setActivePage,
    releaseRoomReservation,
    submitDirectRentPaymentReport,
    confirmLodgeAndReleaseFunds,
    submitInspectionContactInfo,
    submitRefundDispute,
    submitPropertyReview,
    profileSyncWarning,
    retryStudentProfileSync,
    setSupportWidgetOpen,
    logoutUser,
    showToast,
  } = useMarketplace();
  const [confirmTarget, setConfirmTarget] = useState<BookingRecord | null>(null);
  const [confirmChecked, setConfirmChecked] = useState(false);

  const todayIso = new Date().toISOString().slice(0, 10);

  // Direct Rent Transfer Proof Modal
  const [rentTarget, setRentTarget] = useState<BookingRecord | null>(null);
  const [rentAmountNaira, setRentAmountNaira] = useState('');
  const [rentRef, setRentRef] = useState('');
  const [rentDate, setRentDate] = useState(todayIso);
  const [rentDepositor, setRentDepositor] = useState('');
  const [rentProofFile, setRentProofFile] = useState('');

  // Optional Physical Inspection Contact Modal
  const [contactTarget, setContactTarget] = useState<BookingRecord | null>(null);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactWhatsapp, setContactWhatsapp] = useState('');
  const [contactDate, setContactDate] = useState(todayIso);
  const [contactTimeSlot, setContactTimeSlot] = useState<string>(INSPECTION_TIME_SLOTS[0]);
  const [contactMeetup, setContactMeetup] = useState('ABSU Main School Gate');
  const [contactNotes, setContactNotes] = useState('');

  // Refund Dispute Modal
  const [refundTarget, setRefundTarget] = useState<BookingRecord | null>(null);
  const [refundReason, setRefundReason] = useState<DisputeReason>(DISPUTE_REASONS[0]);
  const [refundDesc, setRefundDesc] = useState('');
  const [refundDate, setRefundDate] = useState(todayIso);
  const [refundEvidence, setRefundEvidence] = useState('');

  // Verified Review Modal
  const [reviewTarget, setReviewTarget] = useState<BookingRecord | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  const studentUid = currentUser?.uid ?? '';

  const myBookings = useMemo(
    () => (studentUid ? bookings.filter((b) => b.studentUid === studentUid) : []),
    [bookings, studentUid]
  );
  const myTransactions = useMemo(
    () => (studentUid ? transactions.filter((t) => t.studentUid === studentUid) : []),
    [transactions, studentUid]
  );
  const myActiveReservations = useMemo(
    () =>
      studentUid
        ? reservations.filter(
            (r) =>
              r.studentUid === studentUid &&
              (r.status === 'active' || r.status === 'payment_verification')
          )
        : [],
    [reservations, studentUid]
  );
  const myDisputes = useMemo(
    () => (studentUid ? disputes.filter((d) => d.studentUid === studentUid) : []),
    [disputes, studentUid]
  );
  const myNotifications = useMemo(
    () => (studentUid ? notifications.filter((n) => n.recipientUid === studentUid) : []),
    [notifications, studentUid]
  );

  if (!currentUser || currentUser.role !== 'student') {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold text-[#111827]">
          Student Dashboard Access
        </h1>
        <p className="text-sm text-slate-600">
          Sign in with an ABSU Student account to manage room reservations, unlocked landlord bank details, direct rent transfers, and receipts.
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

  const openLandlordConfirmUrl = (token: string) => {
    window.history.pushState({}, '', `/?confirmToken=${encodeURIComponent(token)}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const copyText = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      showToast('success', 'Copied to clipboard.');
    } catch {
      showToast('info', val);
    }
  };

  const handleConfirmSubmit = async () => {
    if (!confirmTarget || !confirmChecked) return;
    const res = await confirmLodgeAndReleaseFunds(confirmTarget.bookingId);
    if (res.ok) {
      setConfirmTarget(null);
      setConfirmChecked(false);
    } else {
      showToast('error', res.error || 'Confirmation failed.');
    }
  };

  const handleDirectRentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rentTarget) return;
    const res = await submitDirectRentPaymentReport({
      bookingReference: rentTarget.bookingReference,
      amountTransferredNaira: Number(rentAmountNaira),
      transferReference: rentRef,
      transferDate: rentDate,
      depositorName: rentDepositor,
      proofUrl: rentProofFile || undefined,
    });
    if (res.ok) {
      setRentTarget(null);
      setRentRef('');
      setRentProofFile('');
    } else {
      showToast('error', res.error || 'Could not submit direct rent transfer proof.');
    }
  };

  const handleRefundSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget || !refundDesc.trim()) return;
    const res = submitRefundDispute({
      bookingId: refundTarget.bookingId,
      reason: refundReason,
      description: refundDesc,
      inspectionDate: refundDate,
      evidenceFileName: refundEvidence || undefined,
    });
    if (res.ok) {
      setRefundTarget(null);
      setRefundDesc('');
      setRefundEvidence('');
    } else {
      showToast('error', res.error || 'Could not submit refund request.');
    }
  };

  const handleInspectionContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactTarget) return;
    const res = await submitInspectionContactInfo({
      bookingId: contactTarget.bookingId,
      fullName: contactName,
      phoneNumber: contactPhone,
      whatsappOrAltPhone: contactWhatsapp,
      preferredDate: contactDate,
      preferredTimeSlot: contactTimeSlot,
      campusMeetupPoint: contactMeetup,
      notesForAgent: contactNotes,
    });
    if (res.ok) {
      setContactTarget(null);
    } else {
      showToast('error', res.error || 'Could not submit optional inspection request.');
    }
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget || !reviewComment.trim()) return;
    const res = submitPropertyReview({
      propertyId: reviewTarget.propertyId,
      bookingReference: reviewTarget.bookingReference,
      rating: reviewRating,
      comment: reviewComment,
    });
    if (res.ok) {
      setReviewTarget(null);
      setReviewComment('');
    } else {
      showToast('error', res.error || 'Could not submit review.');
    }
  };

  const downloadPlatformFeeReceipt = (bk: BookingRecord) => {
    const content = [
      'ABSU LODGESAFE — BOOKING CONFIRMATION & PLATFORM FEE RECEIPT',
      '==============================================================',
      `Booking Reference: ${bk.bookingReference}`,
      `Student: ${bk.studentName} (${bk.studentMatric})`,
      `Lodge & Room: ${bk.propertyTitle} — ${bk.roomNumber || bk.propertyRoomType || 'Unit'}`,
      `Location: ${bk.locationArea}, Uturu`,
      `Agent: ${bk.agentName}${bk.agentPhone ? ` (${bk.agentPhone})` : ''}`,
      `Booking Date: ${bk.createdAt.slice(0, 10)}`,
      `Booking Status: ${bk.status}`,
      '--------------------------------------------------------------',
      `Agent Fee (${settings.agentCommissionPct}%): ${formatNairaFromKobo(bk.breakdown.agentCommissionKobo)}`,
      `  -> Agent (40%): ${formatNairaFromKobo(bk.breakdown.agentEarningsKobo)}`,
      `  -> ABSU SUG (35%): ${formatNairaFromKobo(bk.breakdown.sugAllocationKobo)}`,
      `  -> Tech Team (25%): ${formatNairaFromKobo(bk.breakdown.platformAgentShareKobo)}`,
      `Inspection Fee (100% Platform): ${formatNairaFromKobo(bk.breakdown.infrastructureFeeKobo + bk.breakdown.inspectionFeeKobo)}`,
      `TOTAL PLATFORM CHARGES PAID ONLINE: ${formatNairaFromKobo(bk.breakdown.totalPayableKobo)}`,
      `Paystack Ref: ${bk.paystackReference || bk.bookingReference}`,
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bk.bookingReference}-platform-fee-receipt.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadDirectRentInvoice = (bk: BookingRecord) => {
    const bank = bk.landlordBankUnlocked;
    const content = [
      'ABSU LODGESAFE — DIRECT LANDLORD RENT INVOICE / TRANSFER RECORD',
      '==============================================================',
      `Booking Reference: ${bk.bookingReference}`,
      `Tenant: ${bk.studentName} (${bk.studentMatric})`,
      `Lodge & Room: ${bk.propertyTitle} — ${bk.roomNumber || 'Unit'}`,
      `Verified Landlord: ${bank?.landlordName || 'Verified Landlord'}`,
      `Bank: ${bank?.bankName || 'On File'}`,
      `Account Name: ${bank?.accountName || 'On File'}`,
      `NUBAN Account Number: ${bank?.accountNumber || 'Locked'}`,
      '--------------------------------------------------------------',
      `ANNUAL RENT (DIRECT TO LANDLORD): ${formatNairaFromKobo(bk.breakdown.yearlyRentKobo)}`,
      `Transfer Ref: ${bk.landlordPaymentReport?.transferReference || 'Awaiting Student Transfer'}`,
      `Transfer Date: ${bk.landlordPaymentReport?.transferDate || 'Pending'}`,
      `Verification Status: ${bk.landlordPaymentReport?.verificationStatus || bk.status}`,
      bk.confirmedAt ? `Landlord Confirmed At: ${bk.confirmedAt}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bk.bookingReference}-landlord-rent-invoice.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-slate-50 min-h-screen text-[#111827]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <p className="text-xs font-semibold text-[#16A34A]">Student Dashboard</p>
            <h1 className="text-2xl font-display font-bold text-[#111827] mt-0.5">
              {STUDENT_SECTION_LABELS[section]}
            </h1>
          </div>
          <p className="text-xs text-slate-500">
            Use <strong className="text-[#111827]">My Dashboard</strong> above to switch sections
          </p>
        </div>

        {/* Main Viewport */}
        <main className="space-y-6">
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid sm:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500">My Room Bookings</p>
                  <p className="text-2xl font-display font-bold text-[#111827] tabular-nums mt-1">
                    {myBookings.length}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500">Active Room Locks / Holds</p>
                  <p className="text-2xl font-display font-bold text-[#16A34A] tabular-nums mt-1">
                    {myActiveReservations.length}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <p className="text-xs text-slate-500">Refund Requests</p>
                  <p className="text-2xl font-display font-bold text-[#111827] tabular-nums mt-1">
                    {myDisputes.length}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  Direct Online Room Booking Protection
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Only Platform Charges ({settings.agentCommissionPct}% Agent Fee + {formatNairaFromKobo(settings.infrastructureFeeKobo + settings.inspectionFeeKobo)} Inspection Fee) are collected online under a 48-hour hold. Once paid, Verified Landlord Bank Details unlock immediately so you can transfer Annual Rent directly and submit your reference. Physical inspection is optional.
                </p>
                <button
                  type="button"
                  onClick={() => setSection('bookings')}
                  className="px-5 py-3 min-h-[48px] text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
                >
                  Open My Bookings
                </button>
              </div>
            </div>
          )}

          {section === 'browse' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  SUG Approved Lodges Available Now
                </h2>
                <button
                  type="button"
                  onClick={() => setActivePage('home')}
                  className="text-xs font-semibold text-[#16A34A] underline"
                >
                  Open Full Marketplace Filters
                </button>
              </div>
              {(() => {
                const approvedProperties = properties.filter(
                  (p) =>
                    p.lodgeStatus === 'Approved' || p.verificationStatus === 'SUG Verified'
                );
                if (approvedProperties.length === 0) {
                  return (
                    <p className="text-sm text-slate-500 py-4">
                      No lodges available yet. Please check back later.
                    </p>
                  );
                }
                return (
                  <div className="grid sm:grid-cols-2 gap-4">
                    {approvedProperties.map((p) => (
                      <div
                        key={p.propertyId}
                        className="border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <p className="text-xs text-slate-500">
                            {p.locationArea} · {p.category} · {p.availableRooms} rooms free
                          </p>
                          <p className="text-sm font-semibold text-[#111827]">{p.title}</p>
                          <p className="text-sm font-mono font-bold text-[#16A34A] tabular-nums">
                            {formatNairaFromKobo(p.yearlyRentKobo)} / yr
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openPropertyDetails(p.propertyId)}
                          className="px-4 py-2.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl shrink-0"
                        >
                          Select Room
                        </button>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          )}

          {section === 'bookings' && (
            <div className="space-y-4">
              {myActiveReservations.length > 0 && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-2">
                  <p className="text-xs font-bold text-[#15803D] flex items-center gap-1.5">
                    <Clock className="w-4 h-4" />
                    <span>Active 30-Minute Room Locks ({myActiveReservations.length})</span>
                  </p>
                  <div className="space-y-2">
                    {myActiveReservations.map((res) => {
                      const prop = properties.find((p) => p.propertyId === res.propertyId);
                      const rm = prop?.rooms.find((r) => r.roomId === res.roomId);
                      return (
                        <div
                          key={res.reservationId}
                          className="bg-white border border-emerald-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-[#111827]">
                              {prop?.title || res.propertyId} — {rm?.roomNumber || res.roomId}
                            </p>
                            <p className="text-slate-500 font-mono">
                              {res.lockPausedForVerification
                                ? 'Paused for Landlord Verification'
                                : `Expires ${res.expiresAt.slice(11, 19)} UTC`}
                            </p>
                          </div>
                          {res.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => releaseRoomReservation(res.reservationId)}
                              className="px-3 py-1.5 text-rose-700 bg-rose-50 border border-rose-200 font-semibold rounded-lg"
                            >
                              Release Hold
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between">
                <h2 className="text-xl font-display font-bold text-[#111827]">
                  My Direct Room Bookings &amp; Landlord Transfers
                </h2>
              </div>

              {myBookings.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
                  <p className="text-base font-semibold text-[#111827]">No bookings yet</p>
                  <p className="text-sm text-slate-600">
                    Browse SUG-approved lodges, pick your room unit, and book directly online.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActivePage('home')}
                    className="px-5 py-3 min-h-[48px] text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
                  >
                    Browse Lodges
                  </button>
                </div>
              ) : (
                myBookings.map((bk) => {
                  const awaitingRentSubmit =
                    bk.status === 'Awaiting Direct Rent Transfer' ||
                    bk.status === 'Platform Charges Paid';
                  const awaitingDecision =
                    bk.paymentHoldStatus === 'held' &&
                    bk.status !== 'Refunded' &&
                    bk.status !== 'Settled' &&
                    bk.status !== 'Under SUG Review';
                  const gate = bk.inspectionRequested
                    ? isInspectionConfirmationEligible(bk.inspectionDate, bk.inspectionTimeSlot)
                    : { eligible: true, unlocksAtLabel: 'Now' };

                  return (
                    <article
                      key={bk.bookingId}
                      className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm"
                    >
                      <div className="flex flex-col sm:flex-row gap-4 justify-between">
                        <div className="flex gap-4">
                          {bk.propertyCoverUrl ? (
                            <img
                              src={bk.propertyCoverUrl}
                              alt={bk.propertyTitle}
                              referrerPolicy="no-referrer"
                              className="w-24 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-24 h-20 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                              <Building2 className="w-6 h-6" />
                            </div>
                          )}
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
                              <span>{bk.bookingReference}</span>
                              <span>·</span>
                              <span>Booked {bk.createdAt.slice(0, 10)}</span>
                              {bk.roomNumber && (
                                <>
                                  <span>·</span>
                                  <span className="font-bold text-[#111827]">{bk.roomNumber}</span>
                                </>
                              )}
                            </div>
                            <h3 className="text-base font-display font-bold text-[#111827]">
                              {bk.propertyTitle}
                            </h3>
                            <p className="text-xs text-slate-600">
                              Agent: <strong>{bk.agentName}</strong> · {bk.locationArea}, Uturu · Inspection: {bk.inspectionStatus}
                            </p>
                          </div>
                        </div>

                        <div className="sm:text-right space-y-1 shrink-0">
                          <p className="text-xs text-slate-500">Platform Charges Paid</p>
                          <p className="text-lg font-mono font-bold text-[#111827] tabular-nums">
                            {formatNairaFromKobo(bk.breakdown.totalPayableKobo)}
                          </p>
                          <p className="text-xs font-semibold text-[#16A34A]">
                            {bk.status} ({bk.paymentStatus})
                          </p>
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
                        <div>
                          <span className="text-slate-500">Annual Rent (Direct):</span>{' '}
                          <strong className="font-mono tabular-nums">
                            {formatNairaFromKobo(bk.breakdown.yearlyRentKobo)}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">Agent Fee ({settings.agentCommissionPct}%):</span>{' '}
                          <strong className="font-mono tabular-nums">
                            {formatNairaFromKobo(bk.breakdown.agentCommissionKobo)}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">Inspection Fee:</span>{' '}
                          <strong className="font-mono tabular-nums">
                            {formatNairaFromKobo(bk.breakdown.infrastructureFeeKobo + bk.breakdown.inspectionFeeKobo)}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500">Hold Status:</span>{' '}
                          <strong className="uppercase">{bk.paymentHoldStatus.replace('_', ' ')}</strong>
                        </div>
                      </div>

                      {/* Unlocked Verified Landlord Bank Account */}
                      {bk.landlordBankUnlocked && (
                        <div className="bg-slate-50 border border-emerald-200 rounded-xl p-4 text-xs space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-bold text-[#15803D] flex items-center gap-1.5">
                              <Landmark className="w-4 h-4" />
                              <span>Unlocked Verified Landlord Bank Details</span>
                            </p>
                            {awaitingRentSubmit && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRentTarget(bk);
                                  setRentAmountNaira(String(Math.round(bk.breakdown.yearlyRentKobo / 100)));
                                  setRentDepositor(currentUser.fullName);
                                  setRentDate(todayIso);
                                  setRentRef('');
                                  setRentProofFile('');
                                }}
                                className="px-3.5 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white font-bold rounded-xl"
                              >
                                Submit Direct Rent Transfer Proof
                              </button>
                            )}
                          </div>
                          <div className="grid sm:grid-cols-3 gap-2">
                            <div>
                              <span className="text-slate-500">Bank:</span>{' '}
                              <strong>{bk.landlordBankUnlocked.bankName}</strong>
                            </div>
                            <div>
                              <span className="text-slate-500">Account Name:</span>{' '}
                              <strong>{bk.landlordBankUnlocked.accountName}</strong>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-slate-500">NUBAN:</span>{' '}
                              <strong className="font-mono">{bk.landlordBankUnlocked.accountNumber}</strong>
                              <button
                                type="button"
                                onClick={() => copyText(bk.landlordBankUnlocked!.accountNumber)}
                                className="text-[#15803D] hover:underline"
                                aria-label="Copy NUBAN"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {bk.landlordPaymentReport && (
                            <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-semibold text-[#111827]">
                                  Direct Transfer Ref:{' '}
                                  <span className="font-mono">{bk.landlordPaymentReport.transferReference}</span> ·{' '}
                                  {formatNairaFromKobo(bk.landlordPaymentReport.amountTransferredKobo)}
                                </p>
                                <p className="text-slate-500">
                                  Verification: <strong className="uppercase">{bk.landlordPaymentReport.verificationStatus.replace(/_/g, ' ')}</strong>
                                </p>
                              </div>
                              {bk.confirmationToken && (
                                <button
                                  type="button"
                                  onClick={() => openLandlordConfirmUrl(bk.confirmationToken!)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#111827] text-white font-semibold rounded-lg"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  <span>Test Single-Use Landlord Link</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Agent Call & WhatsApp + Optional Inspection Scheduler */}
                      <div className="flex flex-wrap items-center justify-between gap-3 bg-green-50/60 border border-green-200 rounded-xl p-3.5 text-xs">
                        <div>
                          <p className="font-bold text-[#111827]">
                            Agent: {bk.agentName}{bk.agentPhone ? ` (${bk.agentPhone})` : ''}
                          </p>
                          <p className="text-slate-600">
                            Need keys, move-in coordination, or an optional visit? Contact your agent below.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {!bk.inspectionContact && awaitingDecision && (
                            <button
                              type="button"
                              onClick={() => {
                                setContactTarget(bk);
                                setContactName(currentUser.fullName);
                                setContactPhone(currentUser.phone);
                                setContactWhatsapp(currentUser.whatsappNumber || currentUser.phone);
                                setContactDate(bk.inspectionDate || todayIso);
                                setContactNotes('');
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 text-[#111827] font-semibold rounded-xl hover:border-[#16A34A]"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Schedule Optional Inspection</span>
                            </button>
                          )}
                          {bk.agentPhone && (
                            <>
                              <a
                                href={`tel:${bk.agentPhone}`}
                                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white font-semibold rounded-xl"
                              >
                                <PhoneCall className="w-3.5 h-3.5" />
                                <span>Call Agent</span>
                              </a>
                              <a
                                href={buildStudentToAgentWhatsAppLink({
                                  agentPhone: bk.agentPhone,
                                  agentName: bk.agentName,
                                  lodgeTitle: bk.propertyTitle,
                                  bookingReference: bk.bookingReference,
                                  inspectionDate: bk.inspectionDate,
                                })}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-green-300 text-[#15803D] font-semibold rounded-xl hover:bg-green-50"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>WhatsApp</span>
                              </a>
                            </>
                          )}
                        </div>
                      </div>

                      {bk.inspectionContact && (
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-700">
                          <strong>Optional Inspection Scheduled:</strong> {bk.inspectionContact.campusMeetupPoint} ·{' '}
                          {bk.inspectionContact.preferredTimeSlot} ({bk.inspectionDate})
                        </div>
                      )}

                      {/* Settlement Finalization & Fraud Dispute Controls */}
                      {awaitingDecision && (
                        <div className="pt-3 border-t border-slate-100 space-y-2">
                          {!gate.eligible && (
                            <p className="text-xs text-slate-600 flex items-center gap-1.5">
                              <Lock className="w-3.5 h-3.5 text-amber-600" />
                              <span>
                                <strong>Finalize Settlement</strong> unlocks at your optional inspection time ({gate.unlocksAtLabel}).
                              </span>
                            </p>
                          )}
                          <div className="flex flex-col sm:flex-row gap-3">
                            <button
                              type="button"
                              disabled={!gate.eligible}
                              onClick={() => {
                                setConfirmTarget(bk);
                                setConfirmChecked(false);
                              }}
                              className="min-h-[48px] px-5 py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              CONFIRM — Finalize Move-In &amp; Release Split Hold
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRefundTarget(bk);
                                setRefundDate(bk.inspectionDate);
                              }}
                              className="min-h-[48px] px-5 py-3 bg-rose-50 text-rose-800 border border-rose-200 text-xs font-bold rounded-xl hover:bg-rose-100"
                            >
                              REFUND — Report Fraud / Mismatch
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Dual Receipts & Verified Review Row */}
                      <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => downloadPlatformFeeReceipt(bk)}
                            className="inline-flex items-center gap-1.5 font-semibold text-[#15803D] hover:underline"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Platform Fee Receipt</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadDirectRentInvoice(bk)}
                            className="inline-flex items-center gap-1.5 font-semibold text-[#111827] hover:underline"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Landlord Rent Invoice</span>
                          </button>
                        </div>

                        {(bk.status === 'Confirmed' || bk.status === 'Settled') && (
                          <button
                            type="button"
                            onClick={() => {
                              setReviewTarget(bk);
                              setReviewRating(5);
                              setReviewComment('');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold text-[#111827] hover:border-[#16A34A]"
                          >
                            <Star className="w-3.5 h-3.5 text-amber-500" />
                            <span>Write Verified Review</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          )}

          {section === 'payments' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <h2 className="text-lg font-display font-bold text-[#111827]">
                  Receipts &amp; Direct Rent Invoices
                </h2>
                {myBookings.length === 0 ? (
                  <p className="text-xs text-slate-500">No payment receipts yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-4">Reference</th>
                          <th className="py-2 pr-4">Lodge &amp; Room</th>
                          <th className="py-2 pr-4">Platform Charges</th>
                          <th className="py-2 pr-4">Direct Rent</th>
                          <th className="py-2 text-right">Downloads</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {myBookings.map((bk) => (
                          <tr key={bk.bookingId}>
                            <td className="py-3 pr-4 font-mono">{bk.bookingReference}</td>
                            <td className="py-3 pr-4 font-medium text-[#111827]">
                              {bk.propertyTitle} ({bk.roomNumber || 'Unit'})
                            </td>
                            <td className="py-3 pr-4 font-mono tabular-nums">
                              {formatNairaFromKobo(bk.breakdown.totalPayableKobo)}
                            </td>
                            <td className="py-3 pr-4 font-mono tabular-nums">
                              {formatNairaFromKobo(bk.breakdown.yearlyRentKobo)}
                            </td>
                            <td className="py-3 text-right space-x-3">
                              <button
                                type="button"
                                onClick={() => downloadPlatformFeeReceipt(bk)}
                                className="inline-flex items-center gap-1 text-[#16A34A] font-semibold hover:underline"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Fee Receipt</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => downloadDirectRentInvoice(bk)}
                                className="inline-flex items-center gap-1 text-[#111827] font-semibold hover:underline"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Rent Invoice</span>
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
                <div>
                  <h3 className="text-base font-display font-bold text-[#111827]">
                    Verified Online Paystack Transactions ({myTransactions.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Only server-verified Paystack charge confirmations appear in this transaction ledger.
                  </p>
                </div>
                {myTransactions.length === 0 ? (
                  <p className="text-xs text-slate-500">No verified online transactions yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs font-mono">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-4">Paystack Ref</th>
                          <th className="py-2 pr-4">Booking Ref</th>
                          <th className="py-2 pr-4">Amount</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 text-right">Verified At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {myTransactions.map((tx) => (
                          <tr key={tx.transactionId}>
                            <td className="py-2.5 pr-4">{tx.paystackReference}</td>
                            <td className="py-2.5 pr-4">{tx.bookingReference}</td>
                            <td className="py-2.5 pr-4 font-bold text-[#111827] tabular-nums">
                              {formatNairaFromKobo(tx.amountKobo)}
                            </td>
                            <td className="py-2.5 pr-4 uppercase text-[#15803D] font-bold">
                              {tx.status} {tx.verifiedByServer ? '· Server Verified' : ''}
                            </td>
                            <td className="py-2.5 text-right text-slate-500">
                              {(tx.paystackVerifiedAt || tx.createdAt).slice(0, 16).replace('T', ' ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'refunds' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-display font-bold text-[#111827]">
                My Refund Requests
              </h2>
              {myDisputes.length === 0 ? (
                <p className="text-sm text-slate-600">
                  You have no active refund requests.
                </p>
              ) : (
                <div className="space-y-3">
                  {myDisputes.map((d) => (
                    <div key={d.disputeId} className="border border-slate-200 rounded-2xl p-4 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono text-slate-500">{d.bookingReference}</span>
                        <span className="font-semibold text-amber-800">{d.status}</span>
                      </div>
                      <p className="text-sm font-semibold text-[#111827]">{d.reason}</p>
                      <p className="text-xs text-slate-600">{d.description}</p>
                      {d.resolutionNote && (
                        <p className="text-xs text-[#15803D] bg-green-50 p-2.5 rounded-xl">
                          Resolution Note: {d.resolutionNote}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {section === 'notifications' && (
            <NotificationsPanel
              role="student"
              notifications={myNotifications}
              onNavigate={(target) => {
                if (target.type === 'property') {
                  openPropertyDetails(target.propertyId);
                } else {
                  setSection(target.section as StudentSection);
                }
              }}
            />
          )}

          {section === 'profile' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-display font-bold text-[#111827]">
                    ABSU Student Profile
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Your student contact &amp; account session details.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={logoutUser}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Log Out</span>
                </button>
              </div>
              {profileSyncWarning && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                  <span>{profileSyncWarning}</span>
                  <button
                    type="button"
                    onClick={() => void retryStudentProfileSync()}
                    className="px-3.5 py-2 font-bold bg-amber-600 text-white rounded-xl hover:bg-amber-700"
                  >
                    Retry Profile Sync
                  </button>
                </div>
              )}

              <dl className="grid sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Full Name</dt>
                  <dd className="font-semibold text-[#111827]">{currentUser.fullName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Email Address</dt>
                  <dd className="text-slate-800">{currentUser.email || 'Not provided'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">WhatsApp Number (Primary Contact)</dt>
                  <dd className="font-mono font-semibold text-[#15803D]">
                    {currentUser.whatsappNumber || currentUser.phone || 'Not set'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Matriculation Number</dt>
                  <dd className="font-mono font-semibold text-[#111827]">
                    {currentUser.matricNumber || 'Not provided'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Faculty / Dept</dt>
                  <dd className="text-slate-800">
                    {currentUser.faculty || 'ABSU Uturu'} · {currentUser.department || 'General'}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          {section === 'support' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <h2 className="text-lg font-display font-bold text-[#111827]">
                    SUG Student Accommodation Customer Care
                  </h2>
                  <p className="text-xs text-slate-600 max-w-2xl">
                    Ask <strong className="text-[#111827]">ABSU LodgeSafe Assistant</strong> for instant policy &amp; booking help, submit a tracked support ticket below, or email{' '}
                    <span className="font-mono">support@absulodgesafe.ng</span>.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSupportWidgetOpen(true)}
                    className="px-4 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl whitespace-nowrap"
                  >
                    Open AI Assistant
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePage('policies')}
                    className="px-4 py-2.5 text-xs font-semibold text-[#15803D] bg-green-50 border border-green-200 rounded-xl whitespace-nowrap"
                  >
                    Student &amp; Refund Policies
                  </button>
                </div>
              </div>

              <MySupportRequestsPanel
                title="My Support Requests"
                subtitle="Track escalated AI chats, view replies from Technician & SUG Support, and submit follow-ups."
              />
            </div>
          )}
        </main>
      </div>

      {/* Submit Direct Rent Transfer Proof Modal */}
      {rentTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-start sm:items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleDirectRentSubmit}
            className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200 my-auto"
          >
            <div>
              <h3 className="text-lg font-display font-bold text-[#111827]">
                Submit Direct Rent Transfer Proof
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 font-mono">
                {rentTarget.bookingReference} · {rentTarget.roomNumber} · Expected:{' '}
                {formatNairaFromKobo(rentTarget.breakdown.yearlyRentKobo)}
              </p>
            </div>
            {rentTarget.landlordBankUnlocked && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
                <p className="font-semibold text-[#15803D]">Transfer Destination:</p>
                <p>
                  {rentTarget.landlordBankUnlocked.bankName} ·{' '}
                  <strong className="font-mono">{rentTarget.landlordBankUnlocked.accountNumber}</strong> (
                  {rentTarget.landlordBankUnlocked.accountName})
                </p>
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Amount Transferred (₦)
                </label>
                <input
                  type="number"
                  required
                  min={1000}
                  value={rentAmountNaira}
                  onChange={(e) => setRentAmountNaira(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Transfer Reference / Session ID
                </label>
                <input
                  required
                  value={rentRef}
                  onChange={(e) => setRentRef(e.target.value)}
                  placeholder="NIP-..."
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Transfer Date</label>
                <input
                  type="date"
                  required
                  value={rentDate}
                  onChange={(e) => setRentDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Depositor Name</label>
                <input
                  required
                  value={rentDepositor}
                  onChange={(e) => setRentDepositor(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Receipt Screenshot / PDF (Optional)
              </label>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                onChange={(e) => setRentProofFile(e.target.files?.[0]?.name || '')}
                className="w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:bg-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRentTarget(null)}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
              >
                Submit &amp; Generate Landlord Link
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Explicit Confirmation Dialogue */}
      {confirmTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <h3 className="text-lg font-display font-bold text-[#111827]">
              CONFIRM — Finalize Room Settlement
            </h3>
            <p className="text-xs text-slate-500 font-mono">
              Booking: {confirmTarget.bookingReference} · {confirmTarget.propertyTitle} ({confirmTarget.roomNumber})
            </p>
            <div className="bg-green-50 border border-green-200 rounded-xl p-3.5 text-sm text-[#111827] leading-relaxed">
              &quot;I confirm my room allocation is accurate and authorize settlement release of the held Platform Charges (40% Agent / 35% SUG / 25% Tech Team + 100% Inspection Fee).&quot;
            </div>
            <label className="flex items-start gap-2.5 text-xs font-semibold text-[#111827] cursor-pointer">
              <input
                type="checkbox"
                checked={confirmChecked}
                onChange={(e) => setConfirmChecked(e.target.checked)}
                className="mt-0.5 accent-[#16A34A]"
              />
              <span>I confirm and authorize settlement release.</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!confirmChecked}
                onClick={handleConfirmSubmit}
                className="px-4 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl disabled:opacity-40"
              >
                Confirm &amp; Settle
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Request Refund Complaint Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-start sm:items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleRefundSubmit}
            className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200 my-auto"
          >
            <div className="flex items-center gap-2 text-rose-800">
              <FileWarning className="w-5 h-5" />
              <h3 className="text-lg font-display font-bold text-[#111827]">
                REFUND — Report Fraud or Mismatch
              </h3>
            </div>
            <p className="text-xs text-slate-500 font-mono">
              Booking: {refundTarget.bookingReference} · Platform Charges Held:{' '}
              {formatNairaFromKobo(refundTarget.breakdown.totalPayableKobo)}
            </p>
            <div>
              <label htmlFor="refund-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Select Reason
              </label>
              <select
                id="refund-reason"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value as DisputeReason)}
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white"
              >
                {DISPUTE_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="refund-date" className="block text-xs font-medium text-slate-700 mb-1">
                  Incident Date
                </label>
                <input
                  id="refund-date"
                  type="date"
                  required
                  value={refundDate}
                  onChange={(e) => setRefundDate(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label htmlFor="refund-evidence" className="block text-xs font-medium text-slate-700 mb-1">
                  Evidence Upload (Optional)
                </label>
                <input
                  id="refund-evidence"
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.mp4,.pdf"
                  onChange={(e) => setRefundEvidence(e.target.files?.[0]?.name || '')}
                  className="w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700"
                />
              </div>
            </div>
            <div>
              <label htmlFor="refund-desc" className="block text-xs font-medium text-slate-700 mb-1">
                Describe What Happened
              </label>
              <textarea
                id="refund-desc"
                required
                rows={3}
                value={refundDesc}
                onChange={(e) => setRefundDesc(e.target.value)}
                placeholder="Explain clearly what occurred..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 text-xs font-bold text-white bg-rose-700 rounded-xl hover:bg-rose-800"
              >
                Freeze Splits &amp; Request Refund
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Optional Inspection Contact Modal */}
      {contactTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-start sm:items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleInspectionContactSubmit}
            className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200 my-auto"
          >
            <div>
              <h3 className="text-lg font-display font-bold text-[#111827]">
                Schedule Optional Inspection with {contactTarget.agentName}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Booking <span className="font-mono">{contactTarget.bookingReference}</span>
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
                <input
                  required
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  WhatsApp Number
                </label>
                <input
                  required
                  value={contactWhatsapp}
                  onChange={(e) => setContactWhatsapp(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Preferred Date
                </label>
                <input
                  type="date"
                  min={todayIso}
                  required
                  value={contactDate}
                  onChange={(e) => setContactDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Preferred Time Window
                </label>
                <select
                  value={contactTimeSlot}
                  onChange={(e) => setContactTimeSlot(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  {INSPECTION_TIME_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Campus Meetup Point
                </label>
                <select
                  value={contactMeetup}
                  onChange={(e) => setContactMeetup(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  <option value="ABSU Main School Gate">ABSU Main School Gate</option>
                  <option value="ABSU Gate Junction">ABSU Gate Junction</option>
                  <option value="Okigwe Road Junction">Okigwe Road Junction</option>
                  <option value="Direct at Lodge Axis (Uturu)">Direct at Lodge Axis (Uturu)</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Notes for Agent (Optional)
              </label>
              <textarea
                rows={2}
                value={contactNotes}
                onChange={(e) => setContactNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setContactTarget(null)}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2.5 text-xs font-bold text-white bg-[#16A34A] rounded-xl hover:bg-[#15803D]"
              >
                Send to {contactTarget.agentName}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Verified Student Review Modal */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleReviewSubmit}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200"
          >
            <h3 className="text-lg font-display font-bold text-[#111827]">
              Review {reviewTarget.propertyTitle}
            </h3>
            <p className="text-xs font-mono text-slate-500">
              Verified Booking: {reviewTarget.bookingReference}
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Rating</label>
              <select
                value={reviewRating}
                onChange={(e) => setReviewRating(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
              >
                {[5, 4, 3, 2, 1].map((r) => (
                  <option key={r} value={r}>
                    {r} Stars
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Your Review</label>
              <textarea
                required
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Share your honest experience about the room, water, power, and landlord verification..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="px-4 py-2 text-xs border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-[#16A34A] rounded-xl"
              >
                Publish Review
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
