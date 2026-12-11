import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Landmark,
  MessageCircle,
  PhoneCall,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import { calculateDirectBookingBreakdown, formatNairaFromKobo } from '../domain/finance';
import {
  getMandatoryPoliciesForContext,
  PolicyWithVersions,
} from '../domain/policies';
import { BookingRecord } from '../domain/types';
import {
  buildStudentToAgentWhatsAppLink,
  MANDATORY_BOOKING_POLICY_TEXT,
} from '../domain/validation';

declare global {
  interface Window {
    PaystackPop?: {
      setup: (opts: Record<string, unknown>) => { openIframe: () => void };
    };
  }
}

type CheckoutStep = 'policy' | 'payment' | 'landlord-transfer' | 'success';

function formatCountdown(expiresAt?: string): string {
  if (!expiresAt) return '30:00';
  const diffMs = Math.max(0, new Date(expiresAt).getTime() - Date.now());
  const mins = Math.floor(diffMs / 60000);
  const secs = Math.floor((diffMs % 60000) / 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CheckoutModal() {
  const {
    checkoutProperty,
    setCheckoutProperty,
    checkoutRoom,
    setCheckoutRoom,
    activeReservation,
    releaseRoomReservation,
    settings,
    currentUser,
    agents,
    policies,
    openPoliciesPage,
    initializeAndVerifyBooking,
    submitDirectRentPaymentReport,
    navigateToDashboardSection,
    showToast,
  } = useMarketplace();

  const todayIso = new Date().toISOString().slice(0, 10);

  const [step, setStep] = useState<CheckoutStep>('policy');
  const [agreedPolicy, setAgreedPolicy] = useState(false);
  const [previewPolicy, setPreviewPolicy] = useState<PolicyWithVersions | null>(null);
  const [inspectionRequested, setInspectionRequested] = useState(false);
  const [preferredDate, setPreferredDate] = useState(todayIso);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [countdownLabel, setCountdownLabel] = useState('30:00');

  const mandatoryBookingPolicies = React.useMemo(
    () => getMandatoryPoliciesForContext(policies, 'booking_checkout', 'student'),
    [policies]
  );

  // Step 3: Unlocked Landlord Bank & Transfer Proof State
  const [paidBooking, setPaidBooking] = useState<BookingRecord | null>(null);
  const [amountTransferredNaira, setAmountTransferredNaira] = useState('');
  const [transferReference, setTransferReference] = useState('');
  const [transferDate, setTransferDate] = useState(todayIso);
  const [depositorName, setDepositorName] = useState('');
  const [proofFileName, setProofFileName] = useState('');
  const [generatedConfirmToken, setGeneratedConfirmToken] = useState<string | null>(null);

  useEffect(() => {
    if (checkoutProperty) {
      setStep('policy');
      setAgreedPolicy(false);
      setInspectionRequested(false);
      setPreferredDate(todayIso);
      setPaidBooking(null);
      setErrorMsg(null);
      setGeneratedConfirmToken(null);
      const rentKobo = checkoutRoom?.yearlyRentKobo || checkoutProperty.yearlyRentKobo;
      setAmountTransferredNaira(String(Math.round(rentKobo / 100)));
      setTransferReference('');
      setTransferDate(todayIso);
      setDepositorName(currentUser?.fullName || '');
      setProofFileName('');
    }
  }, [checkoutProperty?.propertyId, checkoutRoom?.roomId]);

  useEffect(() => {
    if (!activeReservation?.expiresAt) return;
    setCountdownLabel(formatCountdown(activeReservation.expiresAt));
    const timer = window.setInterval(() => {
      setCountdownLabel(formatCountdown(activeReservation.expiresAt));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeReservation?.expiresAt]);

  const paystackPublicKey =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_PAYSTACK_PUBLIC_KEY as string | undefined)
      : undefined;
  const hasPaystackKey = Boolean(
    paystackPublicKey &&
      !paystackPublicKey.includes('YOUR_') &&
      !paystackPublicKey.includes('MY_') &&
      paystackPublicKey.startsWith('pk_')
  );

  useEffect(() => {
    if (!checkoutProperty || !hasPaystackKey || window.PaystackPop) return;
    const script = document.createElement('script');
    script.src = 'https://js.paystack.co/v1/inline.js';
    script.async = true;
    document.head.appendChild(script);
  }, [checkoutProperty, hasPaystackKey]);

  if (!checkoutProperty) return null;

  const effectiveRentKobo = checkoutRoom?.yearlyRentKobo || checkoutProperty.yearlyRentKobo;
  const breakdown = calculateDirectBookingBreakdown(effectiveRentKobo, settings);

  const agentRecord = agents.find(
    (a) => a.agentId === checkoutProperty.agentId || a.ownerUid === checkoutProperty.agentUid
  );

  const livePaystackReady = Boolean(hasPaystackKey && window.PaystackPop);

  const executeBookingVerification = async (
    outcome: 'success' | 'fail',
    paystackReference?: string
  ) => {
    const acceptedPolicyVersionIds = mandatoryBookingPolicies
      .map((p) => p.publishedVersion?.versionId)
      .filter((id): id is string => Boolean(id));

    setErrorMsg(null);
    setSubmitting(true);
    const res = await initializeAndVerifyBooking({
      property: checkoutProperty,
      room: checkoutRoom || undefined,
      reservationId: activeReservation?.reservationId,
      inspectionRequested,
      inspectionDate: preferredDate || todayIso,
      agreedPolicy,
      acceptedPolicyVersionIds,
      outcome,
      paystackReference,
    });
    setSubmitting(false);

    if (!res.ok || !res.booking) {
      setErrorMsg(res.error || 'Payment verification failed.');
      return;
    }

    setPaidBooking(res.booking);
    setStep('landlord-transfer');
  };

  const handlePayWithPaystack = () => {
    if (!agreedPolicy) {
      setErrorMsg('Please agree to the Direct Booking Policy first.');
      return;
    }
    if (livePaystackReady && window.PaystackPop) {
      const ref = `ABSU-${Date.now()}`;
      const handler = window.PaystackPop.setup({
        key: paystackPublicKey,
        email: currentUser?.email || '',
        amount: breakdown.totalPayableKobo,
        currency: 'NGN',
        ref,
        metadata: {
          property_id: checkoutProperty.propertyId,
          room_id: checkoutRoom?.roomId,
          student_uid: currentUser?.uid,
          agent_commission_kobo: breakdown.agentCommissionKobo,
          infrastructure_fee_kobo: breakdown.infrastructureFeeKobo,
          inspection_fee_kobo: breakdown.inspectionFeeKobo,
        },
        callback: (response: { reference?: string }) => {
          executeBookingVerification('success', response?.reference || ref);
        },
        onClose: () => {
          setErrorMsg('Payment window closed before completion.');
        },
      });
      handler.openIframe();
      return;
    }

    executeBookingVerification('success');
  };

  const handleSubmitDirectRent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paidBooking) return;
    setErrorMsg(null);
    setSubmitting(true);
    const res = await submitDirectRentPaymentReport({
      bookingReference: paidBooking.bookingReference,
      amountTransferredNaira: Number(amountTransferredNaira),
      transferReference,
      transferDate,
      depositorName,
      proofUrl: proofFileName || undefined,
    });
    setSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.error || 'Please check your transfer details and try again.');
      return;
    }

    setGeneratedConfirmToken(res.confirmationToken || null);
  };

  const openLandlordConfirmationPage = (token: string) => {
    setCheckoutProperty(null);
    setCheckoutRoom(null);
    window.history.pushState({}, '', `/?confirmToken=${encodeURIComponent(token)}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const closeAndMaybeRelease = async () => {
    if (step === 'policy' || step === 'payment') {
      if (activeReservation?.reservationId && activeReservation.status === 'active') {
        await releaseRoomReservation(activeReservation.reservationId);
      }
    }
    setPaidBooking(null);
    setCheckoutRoom(null);
    setCheckoutProperty(null);
  };

  const finishToBookings = () => {
    setPaidBooking(null);
    setCheckoutRoom(null);
    setCheckoutProperty(null);
    navigateToDashboardSection('student-dashboard', 'bookings');
  };

  const downloadPlatformFeeReceipt = (bk: BookingRecord) => {
    const content = [
      'ABSU LODGESAFE — BOOKING CONFIRMATION & PLATFORM FEE RECEIPT',
      '==============================================================',
      `Booking Reference: ${bk.bookingReference}`,
      `Student: ${bk.studentName} (${bk.studentMatric})`,
      `Lodge: ${bk.propertyTitle}`,
      `Selected Room Unit: ${bk.roomNumber || bk.propertyRoomType || 'Standard'}`,
      `Location: ${bk.locationArea}, Uturu`,
      `Booking Date: ${bk.createdAt.slice(0, 10)}`,
      `Status: ${bk.status} (${bk.paymentStatus})`,
      '--------------------------------------------------------------',
      `Agent Fee (${settings.agentCommissionPct}%): ${formatNairaFromKobo(bk.breakdown.agentCommissionKobo)}`,
      `Inspection Fee: ${formatNairaFromKobo(bk.breakdown.infrastructureFeeKobo + bk.breakdown.inspectionFeeKobo)}`,
      `TOTAL BOOKING FEES PAID ONLINE: ${formatNairaFromKobo(bk.breakdown.totalPayableKobo)}`,
      `Annual Rent Payable Direct to Landlord: ${formatNairaFromKobo(bk.breakdown.yearlyRentKobo)}`,
      `Paystack Reference: ${bk.paystackReference || bk.bookingReference}`,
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
      `Lodge & Room: ${bk.propertyTitle} — ${bk.roomNumber || 'Room Unit'}`,
      `Verified Landlord: ${bank?.landlordName || 'Verified Landlord'}`,
      `Landlord Bank: ${bank?.bankName || 'On File'}`,
      `Account Name: ${bank?.accountName || 'On File'}`,
      `Account Number (NUBAN): ${bank?.accountNumber || 'Locked'}`,
      '--------------------------------------------------------------',
      `ANNUAL RENT PAYABLE DIRECT TO LANDLORD: ${formatNairaFromKobo(bk.breakdown.yearlyRentKobo)}`,
      `Transfer Reference Submitted: ${transferReference || bk.landlordPaymentReport?.transferReference || 'Pending Submission'}`,
      `Transfer Date: ${transferDate || bk.landlordPaymentReport?.transferDate || 'Pending'}`,
      `Verification Status: ${bk.landlordPaymentReport?.verificationStatus || 'Awaiting Direct Rent Transfer'}`,
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bk.bookingReference}-landlord-rent-invoice.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyNuban = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast('success', 'Copied to clipboard.');
    } catch {
      showToast('info', text);
    }
  };

  const agentPhone = paidBooking?.agentPhone || agentRecord?.phone || '';

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-start sm:items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-xl w-full border border-slate-200 overflow-hidden my-auto text-[#111827] shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#16A34A]">
              {step === 'policy' && 'Step 1 of 4 · Room Lock & Direct Booking Policy'}
              {step === 'payment' && 'Step 2 of 4 · Pay Platform Charges (Paystack)'}
              {step === 'landlord-transfer' && 'Step 3 of 4 · Pay Annual Rent Direct to Landlord'}
              {step === 'success' && 'Step 4 of 4 · Booking & Receipts Ready'}
            </p>
            <h2 className="text-lg font-display font-bold text-[#111827]">
              {checkoutProperty.title} {checkoutRoom ? `— ${checkoutRoom.roomNumber}` : ''}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close checkout"
            onClick={() => (step === 'success' || step === 'landlord-transfer' ? finishToBookings() : closeAndMaybeRelease())}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live 30-Minute Atomic Room Lock Bar */}
        {activeReservation && activeReservation.status !== 'confirmed' && (
          <div className="px-6 py-2.5 bg-emerald-50 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803D]">
              <Clock className="w-3.5 h-3.5" />
              {activeReservation.lockPausedForVerification
                ? 'Room lock paused while Landlord verifies your transfer'
                : `Room locked exclusively for you · Time left: ${countdownLabel}`}
            </span>
            {step === 'policy' && (
              <button
                type="button"
                onClick={closeAndMaybeRelease}
                className="text-rose-700 font-semibold underline"
              >
                Release Hold
              </button>
            )}
          </div>
        )}

        {/* STEP 1: POLICY & OPTIONAL INSPECTION */}
        {step === 'policy' && (
          <div className="p-6 space-y-4">
            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-amber-950 font-bold text-sm">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
                <span>Direct Student Accommodation Booking Rule</span>
              </div>
              <p className="text-xs sm:text-sm text-amber-950 leading-relaxed font-medium">
                {MANDATORY_BOOKING_POLICY_TEXT}
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-600">
                  Selected Room ({checkoutRoom?.roomType || checkoutProperty.category})
                </span>
                <span className="font-semibold">{checkoutRoom?.roomNumber || 'Standard Unit'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Agent Fee ({settings.agentCommissionPct}%)</span>
                <span className="font-mono font-semibold">
                  {formatNairaFromKobo(breakdown.agentCommissionKobo)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Inspection Fee (100% Platform)</span>
                <span className="font-mono font-semibold">
                  {formatNairaFromKobo(breakdown.infrastructureFeeKobo + breakdown.inspectionFeeKobo)}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-bold">
                <span>Total Platform Charges Payable Now</span>
                <span className="font-mono text-[#16A34A]">
                  {formatNairaFromKobo(breakdown.totalPayableKobo)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600 pt-1">
                <span>Annual Rent (Pay Direct to Landlord After Unlock)</span>
                <span className="font-mono font-semibold">{formatNairaFromKobo(breakdown.yearlyRentKobo)}</span>
              </div>
            </div>

            <div className="space-y-2.5">
              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 cursor-pointer hover:border-[#16A34A]">
                <input
                  type="checkbox"
                  checked={agreedPolicy}
                  onChange={(e) => setAgreedPolicy(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#16A34A]"
                />
                <span className="text-xs sm:text-sm font-semibold text-[#111827] leading-relaxed">
                  I understand I am paying ONLY the Agent Fee &amp; Inspection Fee now, will transfer Annual Rent directly to the unlocked Verified Landlord Bank Account, and agree to{' '}
                  {mandatoryBookingPolicies.length > 0 ? (
                    mandatoryBookingPolicies.map((p, idx) => (
                      <React.Fragment key={p.document.policyId}>
                        {idx > 0 && (idx === mandatoryBookingPolicies.length - 1 ? ', and ' : ', ')}
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.preventDefault();
                            setPreviewPolicy(p);
                          }}
                          className="text-[#15803D] underline hover:text-[#16A34A]"
                        >
                          {p.document.title} (v{p.publishedVersion?.versionNumber || '1.0.0'})
                        </button>
                      </React.Fragment>
                    ))
                  ) : (
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.preventDefault();
                        openPoliciesPage('student-booking-and-payment-policy');
                      }}
                      className="text-[#15803D] underline hover:text-[#16A34A]"
                    >
                      ABSU LodgeSafe Booking &amp; Refund Policies
                    </button>
                  )}
                  .
                </span>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 cursor-pointer hover:border-slate-300 bg-slate-50/70">
                <input
                  type="checkbox"
                  checked={inspectionRequested}
                  onChange={(e) => setInspectionRequested(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#16A34A]"
                />
                <span className="text-xs text-slate-700">
                  <strong>Optional:</strong> Request a physical inspection meetup as well (not compulsory—you can complete booking and move in remotely).
                </span>
              </label>

              {inspectionRequested && (
                <div>
                  <label htmlFor="opt-insp-date" className="block text-xs font-medium text-slate-700 mb-1">
                    Preferred Physical Inspection Date
                  </label>
                  <input
                    id="opt-insp-date"
                    type="date"
                    min={todayIso}
                    value={preferredDate}
                    onChange={(e) => setPreferredDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl p-3">
                {errorMsg}
              </div>
            )}

            <button
              type="button"
              disabled={!agreedPolicy}
              onClick={() => {
                setErrorMsg(null);
                setStep('payment');
              }}
              className="w-full py-3.5 px-5 min-h-[48px] bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Continue to Platform Charges Payment
            </button>
          </div>
        )}

        {/* STEP 2: PAYSTACK PAYMENT (PLATFORM CHARGES ONLY) */}
        {step === 'payment' && (
          <div className="p-6 space-y-5">
            {!livePaystackReady && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950 space-y-1">
                <p className="font-semibold">
                  Paystack Test Simulation Active (Configure VITE_PAYSTACK_PUBLIC_KEY for Live Checkout)
                </p>
                <p>
                  Only Platform Charges ({formatNairaFromKobo(breakdown.totalPayableKobo)}) are collected here. Verified Landlord Bank Details unlock immediately after payment verification.
                </p>
              </div>
            )}

            <div className="border border-slate-200 rounded-2xl p-4 space-y-2.5 text-sm bg-slate-50">
              <div className="flex justify-between">
                <span className="text-slate-600">Agent Fee ({settings.agentCommissionPct}%)</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatNairaFromKobo(breakdown.agentCommissionKobo)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Inspection Fee (100% Platform)</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatNairaFromKobo(breakdown.infrastructureFeeKobo + breakdown.inspectionFeeKobo)}
                </span>
              </div>
              <div className="flex justify-between pt-2.5 border-t border-slate-200 text-base font-bold">
                <span>Total Payable Online Now</span>
                <span className="font-mono text-[#16A34A] tabular-nums">
                  {formatNairaFromKobo(breakdown.totalPayableKobo)}
                </span>
              </div>
              <p className="text-xs text-slate-600 pt-1">
                Annual rent ({formatNairaFromKobo(breakdown.yearlyRentKobo)}) stays outside Paystack — transfer direct to the unlocked landlord bank account in Step 3.
              </p>
            </div>

            {errorMsg && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl p-3">
                {errorMsg}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={handlePayWithPaystack}
                className="flex-1 min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl disabled:opacity-50"
              >
                <CreditCard className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'Verifying Payment...'
                    : livePaystackReady
                    ? `Pay ${formatNairaFromKobo(breakdown.totalPayableKobo)} with Paystack`
                    : `Pay Platform Charges (${formatNairaFromKobo(breakdown.totalPayableKobo)})`}
                </span>
              </button>
              {!livePaystackReady && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => executeBookingVerification('fail')}
                  className="min-h-[48px] px-4 py-3 border border-rose-200 text-rose-800 bg-rose-50 text-xs font-semibold rounded-xl hover:bg-rose-100 disabled:opacity-50"
                >
                  Simulate Failed Payment
                </button>
              )}
            </div>
          </div>
        )}

        {/* STEP 3: UNLOCKED LANDLORD BANK DETAILS & DIRECT RENT TRANSFER PROOF */}
        {step === 'landlord-transfer' && paidBooking && (
          <div className="p-6 space-y-4">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs text-[#111827] space-y-1">
              <p className="font-bold text-[#15803D] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  Platform Charges Verified · Ref:{' '}
                  <span className="font-mono">{paidBooking.bookingReference}</span>
                </span>
              </p>
              <p>
                Verified Landlord Bank Details are now unlocked for{' '}
                <strong>{paidBooking.roomNumber || 'your room'}</strong>. Transfer Annual Rent directly below and submit your bank transfer reference.
              </p>
            </div>

            {paidBooking.landlordBankUnlocked && (
              <div className="border-2 border-[#16A34A]/40 bg-slate-50 rounded-2xl p-4 space-y-2 text-xs">
                <p className="font-bold text-[#15803D] flex items-center gap-1.5 uppercase tracking-wide">
                  <Landmark className="w-4 h-4" />
                  <span>Verified Landlord Bank Account (Transfer Rent Direct)</span>
                </p>
                <div className="grid sm:grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <p className="text-slate-500">Bank Name</p>
                    <p className="font-semibold text-[#111827] text-sm">
                      {paidBooking.landlordBankUnlocked.bankName}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Account Name</p>
                    <p className="font-semibold text-[#111827] text-sm">
                      {paidBooking.landlordBankUnlocked.accountName}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Account Number (NUBAN)</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="font-mono font-bold text-base text-[#111827]">
                        {paidBooking.landlordBankUnlocked.accountNumber}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyNuban(paidBooking.landlordBankUnlocked!.accountNumber)}
                        className="p-1 text-[#15803D] hover:bg-emerald-100 rounded"
                        aria-label="Copy account number"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div>
                    <p className="text-slate-500">Expected Annual Rent</p>
                    <p className="font-mono font-bold text-base text-[#15803D]">
                      {formatNairaFromKobo(paidBooking.landlordBankUnlocked.expectedRentKobo)}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {!generatedConfirmToken ? (
              <form onSubmit={handleSubmitDirectRent} className="space-y-3">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="rent-amt" className="block text-xs font-medium text-slate-700 mb-1">
                      Amount Transferred (₦)
                    </label>
                    <input
                      id="rent-amt"
                      type="number"
                      required
                      min={1000}
                      value={amountTransferredNaira}
                      onChange={(e) => setAmountTransferredNaira(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="rent-ref" className="block text-xs font-medium text-slate-700 mb-1">
                      Bank Transfer Reference / Session ID
                    </label>
                    <input
                      id="rent-ref"
                      required
                      value={transferReference}
                      onChange={(e) => setTransferReference(e.target.value)}
                      placeholder="e.g. NIP-9928374610"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="rent-date" className="block text-xs font-medium text-slate-700 mb-1">
                      Transfer Date
                    </label>
                    <input
                      id="rent-date"
                      type="date"
                      required
                      value={transferDate}
                      onChange={(e) => setTransferDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="rent-depositor" className="block text-xs font-medium text-slate-700 mb-1">
                      Sender / Depositor Name
                    </label>
                    <input
                      id="rent-depositor"
                      required
                      value={depositorName}
                      onChange={(e) => setDepositorName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="rent-proof" className="block text-xs font-medium text-slate-700 mb-1">
                    Transfer Receipt Screenshot / PDF (Optional)
                  </label>
                  <input
                    id="rent-proof"
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.pdf"
                    onChange={(e) => setProofFileName(e.target.files?.[0]?.name || '')}
                    className="w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700"
                  />
                </div>

                {errorMsg && (
                  <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl p-3">
                    {errorMsg}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 min-h-[48px] py-3 px-4 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs sm:text-sm font-bold rounded-xl disabled:opacity-50"
                  >
                    {submitting ? 'Submitting Proof...' : 'Submit Direct Rent Transfer Proof'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('success')}
                    className="min-h-[48px] py-3 px-4 border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl hover:bg-slate-50"
                  >
                    Transfer Later (Keep Lock)
                  </button>
                </div>
              </form>
            ) : (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-3 text-xs">
                <p className="font-bold text-[#15803D] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Transfer Proof Submitted · Room Lock Paused for Verification</span>
                </p>
                <p className="text-slate-700">
                  A single-use verification link was generated for <strong>{paidBooking.landlordBankUnlocked?.landlordName}</strong> (zero landlord login required):
                </p>
                <div className="bg-white border border-emerald-200 rounded-xl p-2.5 font-mono text-[11px] break-all flex items-center justify-between gap-2">
                  <span>{`${window.location.origin}/?confirmToken=${generatedConfirmToken}`}</span>
                  <button
                    type="button"
                    onClick={() => copyNuban(`${window.location.origin}/?confirmToken=${generatedConfirmToken}`)}
                    className="p-1.5 text-[#15803D] hover:bg-emerald-50 rounded shrink-0"
                    aria-label="Copy verification link"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={() => openLandlordConfirmationPage(generatedConfirmToken)}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#111827] hover:bg-slate-800 text-white font-bold rounded-xl"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Landlord Verification Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('success')}
                    className="flex-1 min-h-[44px] px-4 py-2.5 bg-[#16A34A] hover:bg-[#15803D] text-white font-bold rounded-xl"
                  >
                    Continue to Receipts
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 4: BOOKING CONFIRMATION & DUAL RECEIPTS */}
        {step === 'success' && paidBooking && (
          <div className="p-6 space-y-5">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 rounded-full bg-green-100 text-[#16A34A] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h3 className="text-2xl font-display font-bold text-[#111827]">
                {generatedConfirmToken ? 'Transfer Submitted for Confirmation' : 'Room Reserved & Bank Unlocked'}
              </h3>
              <p className="text-xs font-mono text-slate-600">
                Reference: <strong className="text-[#111827]">{paidBooking.bookingReference}</strong>
              </p>
            </div>

            <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50 text-xs space-y-1.5">
              <p className="font-bold text-sm text-[#111827] flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-[#16A34A]" />
                <span>
                  {paidBooking.propertyTitle} ({paidBooking.roomNumber || checkoutProperty.category})
                </span>
              </p>
              <p className="text-slate-600">{paidBooking.locationArea}, Uturu</p>
              <p className="text-[#15803D] font-semibold">
                Platform Charges Paid: {formatNairaFromKobo(paidBooking.breakdown.totalPayableKobo)} · Direct Rent: {formatNairaFromKobo(paidBooking.breakdown.yearlyRentKobo)}
              </p>
            </div>

            {/* Dual Separated Invoices & Receipts */}
            <div className="grid sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => downloadPlatformFeeReceipt(paidBooking)}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-slate-300 hover:border-[#16A34A] text-[#111827] text-xs font-bold rounded-xl"
              >
                <Download className="w-4 h-4 text-[#16A34A]" />
                <span>Platform Fee Receipt</span>
              </button>
              <button
                type="button"
                onClick={() => downloadDirectRentInvoice(paidBooking)}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-slate-300 hover:border-[#16A34A] text-[#111827] text-xs font-bold rounded-xl"
              >
                <Download className="w-4 h-4 text-[#16A34A]" />
                <span>Landlord Rent Invoice</span>
              </button>
            </div>

            {generatedConfirmToken && (
              <button
                type="button"
                onClick={() => openLandlordConfirmationPage(generatedConfirmToken)}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-emerald-50 border border-emerald-200 text-[#15803D] text-xs font-bold rounded-xl hover:bg-emerald-100"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Preview Single-Use Landlord Confirmation Link</span>
              </button>
            )}

            <div className="border border-slate-200 rounded-2xl p-4 space-y-2.5 text-xs">
              <p className="font-semibold text-[#111827]">
                Assigned Agent: {paidBooking.agentName}
                {agentPhone ? ` (${agentPhone})` : ''}
              </p>
              {agentPhone && (
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={`tel:${agentPhone}`}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white font-bold rounded-xl"
                  >
                    <PhoneCall className="w-4 h-4" />
                    <span>Call Agent</span>
                  </a>
                  <a
                    href={buildStudentToAgentWhatsAppLink({
                      agentPhone,
                      agentName: paidBooking.agentName,
                      lodgeTitle: paidBooking.propertyTitle,
                      bookingReference: paidBooking.bookingReference,
                      inspectionDate: paidBooking.inspectionDate,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 bg-white border border-green-300 text-[#15803D] font-bold rounded-xl hover:bg-green-50"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>WhatsApp Agent</span>
                  </a>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={finishToBookings}
              className="w-full min-h-[48px] py-3.5 px-5 bg-[#111827] hover:bg-slate-800 text-white text-sm font-bold rounded-xl"
            >
              Go to My Bookings
            </button>
          </div>
        )}
      </div>

      {previewPolicy?.publishedVersion && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden text-[#111827]">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#16A34A]" />
                <div>
                  <h3 className="text-sm font-display font-bold text-[#111827]">
                    {previewPolicy.document.title}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500">
                    Version {previewPolicy.publishedVersion.versionNumber} · Effective {previewPolicy.publishedVersion.effectiveDate}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPolicy(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close policy preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-xs text-slate-700 leading-relaxed">
              {previewPolicy.publishedVersion.sections.map((sec) => (
                <div key={sec.id} className="space-y-1.5">
                  <h4 className="text-sm font-bold text-[#111827]">
                    {sec.number}. {sec.heading}
                  </h4>
                  {sec.paragraphs.map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                  {sec.bullets && sec.bullets.length > 0 && (
                    <ul className="list-disc pl-5 space-y-1">
                      {sec.bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
            <div className="px-5 py-3 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const slug = previewPolicy.document.slug;
                  setPreviewPolicy(null);
                  setCheckoutProperty(null);
                  openPoliciesPage(slug);
                }}
                className="px-3.5 py-2 text-xs font-semibold text-[#15803D] border border-emerald-300 rounded-xl hover:bg-emerald-50"
              >
                Open Policy Centre
              </button>
              <button
                type="button"
                onClick={() => setPreviewPolicy(null)}
                className="px-4 py-2 text-xs font-bold bg-[#16A34A] text-white rounded-xl"
              >
                Return to Booking
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
