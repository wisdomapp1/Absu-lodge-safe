import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import {
  validatePasswordStrength,
  validatePasswordsMatch,
} from '../domain/validation';

export function AgentInviteSetupView() {
  const {
    activeAuthFlow,
    authCallbackState,
    authLinkError,
    authDiagnostics,
    authReady,
    clearAuthFlow,
    currentUser,
    completeAgentInviteOnboarding,
    completeAdminInviteOnboarding,
    completePasswordRecovery,
    setAuthModalOpen,
  } = useMarketplace();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!authReady || authCallbackState === 'processing') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 text-[#111827]">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4 shadow-sm text-center">
          <div className="w-10 h-10 border-2 border-[#16A34A] border-t-transparent rounded-full animate-spin mx-auto" />
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#16A34A]">
              ABSU LodgeSafe Authentication
            </p>
            <h1 className="text-xl font-display font-bold text-[#111827]">
              Verifying Your Invitation Link
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Validating your official Supabase authentication token and loading your assigned
              account permissions...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (
    (!activeAuthFlow || activeAuthFlow === 'student-verify') &&
    authCallbackState !== 'invalid' &&
    authCallbackState !== 'error'
  ) {
    return null;
  }

  const strength = validatePasswordStrength(newPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
      setError(pwCheck.error || 'Password is too weak.');
      return;
    }
    const matchCheck = validatePasswordsMatch(newPassword, confirmPassword);
    if (!matchCheck.valid) {
      setError(matchCheck.error || 'Passwords do not match.');
      return;
    }

    setLoading(true);
    const res =
      activeAuthFlow === 'agent-invite'
        ? await completeAgentInviteOnboarding(newPassword, confirmPassword)
        : activeAuthFlow === 'admin-invite'
        ? await completeAdminInviteOnboarding(newPassword, confirmPassword)
        : await completePasswordRecovery(newPassword, confirmPassword);
    setLoading(false);

    if (!res.ok) {
      setError(res.error || 'Could not complete password setup.');
    }
  };

  if (
    activeAuthFlow === 'link-error' ||
    authCallbackState === 'invalid' ||
    authCallbackState === 'error' ||
    !currentUser
  ) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 text-[#111827]">
        <div className="max-w-lg w-full bg-white border border-rose-200 rounded-2xl p-6 space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-rose-700">
              Verification or Invitation Session Invalid
            </p>
            <h1 className="text-xl font-display font-bold text-[#111827]">
              Unable to Verify Invitation Link
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              {authLinkError ||
                'This Supabase invitation or recovery link is invalid, incomplete, or has expired. Ask an ABSU SUG Admin or Platform Technician to resend your official invitation link, or sign in if you already completed password setup.'}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-[11px] text-slate-700 space-y-1.5">
            <p className="font-semibold text-slate-900">Safe Auth Diagnostics</p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              <span>Callback Detected:</span>
              <span className="font-mono font-semibold">
                {authDiagnostics.callbackDetected ? 'Yes' : 'No'} ({authDiagnostics.callbackType})
              </span>
              <span>Processing Status:</span>
              <span className="font-mono font-semibold">{authDiagnostics.processingStatus}</span>
              <span>Session Status:</span>
              <span className="font-mono font-semibold">
                {authDiagnostics.sessionFound ? 'Found' : 'Missing'}
              </span>
              <span>Authenticated User ID:</span>
              <span className="font-mono font-semibold break-all">
                {authDiagnostics.authenticatedUserId || 'Missing'}
              </span>
              <span>Server Role:</span>
              <span className="font-mono font-semibold">
                {authDiagnostics.serverRole || 'Unresolved'}
              </span>
              <span>Invitation Record:</span>
              <span className="font-mono font-semibold">
                {authDiagnostics.pendingInvitationStatus}
              </span>
              <span>Setup State:</span>
              <span className="font-mono font-semibold">{authDiagnostics.passwordSetupState}</span>
            </div>
            {authDiagnostics.lastError && (
              <p className="pt-1 border-t border-slate-200 text-rose-700 break-words">
                Detail: {authDiagnostics.lastError}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                clearAuthFlow();
                setAuthModalOpen(true);
              }}
              className="px-4 py-2.5 text-xs font-bold bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl"
            >
              Open Sign In
            </button>
            <button
              type="button"
              onClick={clearAuthFlow}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Marketplace</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isAgentInvite = activeAuthFlow === 'agent-invite';
  const isAdminInvite = activeAuthFlow === 'admin-invite';
  const isInvite = isAgentInvite || isAdminInvite;

  const adminRoleTitle =
    currentUser.role === 'sug_president'
      ? 'SUG President'
      : currentUser.role === 'sug_admin'
      ? 'SUG Admin'
      : 'Technician / Super Admin';

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 text-[#111827]">
      <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#16A34A] inline-flex items-center gap-1.5">
              {isInvite ? <ShieldCheck className="w-4 h-4" /> : <KeyRound className="w-4 h-4" />}
              <span>
                {isAgentInvite
                  ? 'Official ABSU SUG Agent Invitation'
                  : isAdminInvite
                  ? `Official ABSU LodgeSafe ${adminRoleTitle} Invitation`
                  : 'ABSU LodgeSafe Password Recovery'}
              </span>
            </p>
            <h1 className="text-2xl font-display font-bold text-[#111827]">
              {isAgentInvite
                ? 'Set Your Agent Password'
                : isAdminInvite
                ? `Set Your ${adminRoleTitle} Password`
                : 'Create a New Password'}
            </h1>
            <p className="text-xs text-slate-600">
              {isAgentInvite
                ? 'Complete your invited agent onboarding by choosing a strong password. You will be redirected directly to your Agent Dashboard.'
                : isAdminInvite
                ? 'Complete your official administrative invitation by choosing a strong password. Your server-assigned role will take you straight to your governance console.'
                : 'Choose a strong new password for your ABSU LodgeSafe account.'}
            </p>
          </div>
        </div>

        <div className="bg-green-50 border border-green-200 rounded-xl p-4 space-y-1 text-xs">
          <p className="font-semibold text-[#15803D] flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>Authenticated Invitation Details</span>
          </p>
          <p className="text-[#111827]">
            Full Name: <strong>{currentUser.fullName}</strong>
          </p>
          <p className="text-slate-700">
            Registered Email: <strong className="font-mono">{currentUser.email}</strong>
          </p>
          <p className="text-slate-700">
            Assigned Role:{' '}
            <strong className="font-mono text-[#15803D]">{currentUser.role}</strong>
            {currentUser.officeTitle ? ` · ${currentUser.officeTitle}` : ''}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="setup-new-password"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              New Password <span className="text-rose-600">*</span>
            </label>
            <div className="relative">
              <input
                id="setup-new-password"
                type={showPw ? 'text' : 'password'}
                required
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Minimum 8 characters (letters + digits)"
                className="w-full px-3 py-2.5 pr-10 text-sm border border-slate-200 rounded-xl"
              />
              <button
                type="button"
                aria-label={showPw ? 'Hide password' : 'Show password'}
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {newPassword && (
              <p
                className={`text-[11px] mt-1 font-medium ${
                  strength.score === 'strong'
                    ? 'text-[#15803D]'
                    : strength.valid
                    ? 'text-amber-700'
                    : 'text-rose-700'
                }`}
              >
                {strength.valid
                  ? `Password strength: ${strength.score.toUpperCase()}`
                  : strength.error}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="setup-confirm-password"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Confirm Password <span className="text-rose-600">*</span>
            </label>
            <input
              id="setup-confirm-password"
              type={showPw ? 'text' : 'password'}
              required
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Re-enter your password"
              className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
            />
          </div>

          {error && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 min-h-[48px] py-3 px-4 bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl disabled:opacity-50"
            >
              {loading
                ? 'Completing Setup...'
                : isAgentInvite
                ? 'Complete Setup & Open Agent Dashboard'
                : isAdminInvite
                ? `Complete Setup & Open ${adminRoleTitle} Portal`
                : 'Save New Password'}
            </button>
            <button
              type="button"
              onClick={clearAuthFlow}
              className="px-4 py-3 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
