import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Home, Lock, ShieldCheck } from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import { formatNairaFromKobo } from '../domain/finance';
import { LandlordConfirmationTokenRecord } from '../domain/types';
import { validateSingleUseLandlordToken } from '../domain/validation';

interface LandlordConfirmViewProps {
  token: string;
  onExitToMarketplace: () => void;
}

export function LandlordConfirmView({ token, onExitToMarketplace }: LandlordConfirmViewProps) {
  const { confirmationTokens, confirmLandlordPaymentByToken } = useMarketplace();
  const [loading, setLoading] = useState(true);
  const [record, setRecord] = useState<LandlordConfirmationTokenRecord | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/landlord-confirm/${encodeURIComponent(token)}`);
        const data = await res.json();
        if (!cancelled && res.ok && data?.confirmation) {
          setRecord(data.confirmation);
          if (!data.valid && data.reason) setErrorMsg(data.reason);
          setLoading(false);
          return;
        }
      } catch {
        // Fallback to client context store
      }

      if (!cancelled) {
        const local = confirmationTokens.find((t) => t.token === token) || null;
        setRecord(local);
        if (!local) {
          setErrorMsg('Confirmation token does not exist or has expired.');
        } else {
          const v = validateSingleUseLandlordToken(local);
          if (!v.valid && v.reason) setErrorMsg(v.reason);
        }
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, confirmationTokens]);

  const handleDecision = async (decision: 'confirmed' | 'disputed') => {
    if (!record) return;
    setSubmitting(true);
    setErrorMsg(null);
    const result = await confirmLandlordPaymentByToken(token, decision, note);
    setSubmitting(false);
    if (!result.ok) {
      setErrorMsg(result.error || 'Could not process confirmation.');
      return;
    }
    if (result.tokenRecord) {
      setRecord(result.tokenRecord);
    } else {
      setRecord({
        ...record,
        usedAt: new Date().toISOString(),
        decision,
        decisionNote: note || undefined,
      });
    }
  };

  const isConsumed = Boolean(record?.usedAt);

  return (
    <div className="min-h-screen bg-slate-50 text-[#111827] py-10 px-4">
      <div className="max-w-xl mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 bg-[#111827] text-white flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-emerald-400 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>ABSU LodgeSafe · Single-Use Landlord Verification</span>
            </p>
            <h1 className="text-lg font-display font-bold mt-1">
              Confirm Student Annual Rent Transfer
            </h1>
          </div>
          <button
            type="button"
            onClick={onExitToMarketplace}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded-xl shrink-0"
          >
            <Home className="w-3.5 h-3.5" />
            <span>Marketplace</span>
          </button>
        </div>

        <div className="p-6 space-y-5">
          {loading ? (
            <p className="text-sm text-slate-600">Verifying single-use landlord confirmation link...</p>
          ) : !record ? (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-900 space-y-2">
              <p className="font-bold">Invalid Verification Link</p>
              <p>{errorMsg || 'This verification link could not be found.'}</p>
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-600 leading-relaxed">
                Hello <strong>{record.landlordName}</strong> — no website login or password is required. Please verify your bank alert against the transfer reference below and confirm once.
              </p>

              <dl className="bg-slate-50 border border-slate-200 rounded-2xl p-4 grid sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-slate-500">Booking Reference</dt>
                  <dd className="font-mono font-bold text-[#111827] mt-0.5">
                    {record.bookingReference}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Lodge &amp; Room</dt>
                  <dd className="font-bold text-[#111827] mt-0.5">
                    {record.propertyTitle} · {record.roomNumber}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Student Name</dt>
                  <dd className="font-semibold text-[#111827] mt-0.5">{record.studentName}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Depositor Name</dt>
                  <dd className="font-semibold text-[#111827] mt-0.5">{record.depositorName}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Expected Annual Rent</dt>
                  <dd className="font-mono font-bold text-[#15803D] tabular-nums mt-0.5">
                    {formatNairaFromKobo(record.expectedRentKobo)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Amount Reported Transferred</dt>
                  <dd className="font-mono font-bold text-[#111827] tabular-nums mt-0.5">
                    {formatNairaFromKobo(record.amountTransferredKobo)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Bank Transfer Reference</dt>
                  <dd className="font-mono font-bold text-[#111827] mt-0.5">
                    {record.transferReference}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Transfer Date</dt>
                  <dd className="font-mono text-[#111827] mt-0.5">{record.transferDate}</dd>
                </div>
              </dl>

              {isConsumed ? (
                <div
                  className={`rounded-2xl p-4 border text-sm space-y-1.5 ${
                    record.decision === 'confirmed'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}
                >
                  <p className="font-bold flex items-center gap-2">
                    {record.decision === 'confirmed' ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 text-[#16A34A]" />
                        <span>Rent Payment Confirmed — Room Marked Occupied</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-5 h-5 text-amber-700" />
                        <span>Issue Reported — Escalated to ABSU Lodge Admin</span>
                      </>
                    )}
                  </p>
                  <p className="text-xs">
                    Single-use link consumed on {record.usedAt?.slice(0, 16).replace('T', ' ')} UTC. Replay submissions are permanently blocked.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {errorMsg && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 flex items-center gap-2">
                      <Lock className="w-4 h-4 shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="landlord-note"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Optional Note (e.g. bank alert confirmation timestamp or mismatch note)
                    </label>
                    <input
                      id="landlord-note"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Optional note for student & admin..."
                      className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleDecision('confirmed')}
                      className="min-h-[48px] px-4 py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl disabled:opacity-50"
                    >
                      {submitting ? 'Confirming...' : 'Confirm Rent Payment Received'}
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleDecision('disputed')}
                      className="min-h-[48px] px-4 py-3 bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100 text-xs font-bold rounded-xl disabled:opacity-50"
                    >
                      Report Issue / Not Received
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
