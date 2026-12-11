import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import {
  getMandatoryPoliciesForContext,
  PolicyWithVersions,
} from '../domain/policies';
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
    retryAuthCallbackVerification,
    completeOnboardingSuccessRedirect,
    requestExpiredInviteResend,
    currentUser,
    policies,
    completeAgentInviteOnboarding,
    completeAdminInviteOnboarding,
    completePasswordRecovery,
    setAuthModalOpen,
  } = useMarketplace();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [agreedOnboardingPolicies, setAgreedOnboardingPolicies] = useState(false);
  const [previewPolicy, setPreviewPolicy] = useState<PolicyWithVersions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [resendEmail, setResendEmail] = useState(() => currentUser?.email || '');
  const [resendNote, setResendNote] = useState('');
  const [resendLoading, setResendLoading] = useState(false);
  const [resendStatus, setResendStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (currentUser?.email && !resendEmail) {
      setResendEmail(currentUser.email);
    }
  }, [currentUser?.email, resendEmail]);

  const isPasswordCreated =
    authDiagnostics.passwordSetupState === 'completed' && Boolean(currentUser);

  useEffect(() => {
    if (!isPasswordCreated) return;
    const timer = window.setTimeout(() => {
      completeOnboardingSuccessRedirect();
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [isPasswordCreated, completeOnboardingSuccessRedirect]);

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
              Processing Invitation Link
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Validating your official Supabase authentication token and confirming your assigned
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
    authCallbackState !== 'error' &&
    authDiagnostics.passwordSetupState !== 'completed' &&
    authDiagnostics.passwordSetupState !== 'already_accepted'
  ) {
    return null;
  }

  const getPortalLabel = () => {
    if (!currentUser) return 'Portal';
    if (currentUser.role === 'agent') return 'Agent Dashboard';
    if (currentUser.role === 'sug_president') return 'SUG President Portal';
    if (currentUser.role === 'sug_admin') return 'SUG Admin Portal';
    if (
      currentUser.role === 'tech_admin' ||
      currentUser.role === 'tech_manager' ||
      currentUser.role === 'super_admin'
    ) {
      return 'Technician Console';
    }
    return 'Student Dashboard';
  };

  if (isPasswordCreated && currentUser) {
    const portalLabel = getPortalLabel();
    const isRecovery = activeAuthFlow === 'recovery';
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 text-[#111827]">
        <div className="max-w-md w-full bg-white border border-green-200 rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm text-center">
          <div className="w-12 h-12 rounded-2xl bg-green-50 text-[#16A34A] flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#16A34A]">
              {isRecovery ? 'Password Reset Complete' : 'Invitation Completed'}
            </p>
            <h1 className="text-2xl font-display font-bold text-[#111827]">
              Password Successfully Created
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isRecovery
                ? 'Your new password has been saved. Redirecting you to your portal...'
                : `Your account (${currentUser.email}) is now active with role "${currentUser.role}". Redirecting you to your ${portalLabel}...`}
            </p>
          </div>
          <button
            type="button"
            onClick={completeOnboardingSuccessRedirect}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl"
          >
            <span>Open {portalLabel}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  const isAlreadyAcceptedState =
    authDiagnostics.passwordSetupState === 'already_accepted' ||
    (authDiagnostics.pendingInvitationStatus === 'found_accepted' &&
      authDiagnostics.passwordSetupState !== 'ready_for_setup' &&
      authDiagnostics.passwordSetupState !== 'submitting') ||
    /already.*used|already.*accepted|already.*completed/i.test(authLinkError || '');

  if (isAlreadyAcceptedState) {
    const portalLabel = getPortalLabel();
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 text-[#111827]">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-green-50 text-[#16A34A] flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#16A34A]">
              Invitation Status
            </p>
            <h1 className="text-xl font-display font-bold text-[#111827]">
              Invitation Already Accepted
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              {currentUser
                ? `Your account (${currentUser.email}) has already completed invitation onboarding and is active with role "${currentUser.role}".`
                : 'This invitation link has already been accepted and used to activate the account. Sign in with your email and password to access your dashboard.'}
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {currentUser ? (
              <button
                type="button"
                onClick={completeOnboardingSuccessRedirect}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl"
              >
                <span>Open {portalLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  clearAuthFlow();
                  setAuthModalOpen(true);
                }}
                className="px-4 py-2.5 text-xs font-bold bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl"
              >
                Sign In with Password
              </button>
            )}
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

  const isExpiredState =
    authDiagnostics.pendingInvitationStatus === 'found_expired' ||
    /otp_expired|has expired|token.*expired|link.*expired/i.test(authLinkError || '');

  const isNetworkOrServerError =
    !isExpiredState &&
    (authCallbackState === 'error' ||
      (authDiagnostics.passwordSetupState === 'error' &&
        (!currentUser || activeAuthFlow === 'link-error')));

  const handleRequestResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setResendLoading(true);
    setResendStatus(null);
    const res = await requestExpiredInviteResend(resendEmail, resendNote);
    setResendLoading(false);
    if (res.ok) {
      setResendStatus({
        ok: true,
        message: res.ticketNumber
          ? `Resend request ${res.ticketNumber} submitted to ABSU Administration for ${resendEmail.trim().toLowerCase()}.`
          : `Resend request submitted for ${resendEmail.trim().toLowerCase()}.`,
      });
    } else {
      setResendStatus({
        ok: false,
        message:
          res.error ||
          'Unable to submit resend request automatically. Please contact your ABSU SUG Admin or Platform Technician directly.',
      });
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
        <div
          className={`max-w-lg w-full bg-white border rounded-2xl p-6 space-y-4 shadow-sm ${
            isExpiredState
              ? 'border-amber-200'
              : isNetworkOrServerError
              ? 'border-slate-300'
              : 'border-rose-200'
          }`}
        >
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
              isExpiredState
                ? 'bg-amber-50 text-amber-700'
                : isNetworkOrServerError
                ? 'bg-slate-100 text-slate-700'
                : 'bg-rose-50 text-rose-700'
            }`}
          >
            {isExpiredState ? (
              <Clock className="w-6 h-6" />
            ) : isNetworkOrServerError ? (
              <WifiOff className="w-6 h-6" />
            ) : (
              <AlertTriangle className="w-6 h-6" />
            )}
          </div>

          <div className="space-y-1.5">
            <p
              className={`text-xs font-semibold ${
                isExpiredState
                  ? 'text-amber-700'
                  : isNetworkOrServerError
                  ? 'text-slate-700'
                  : 'text-rose-700'
              }`}
            >
              {isExpiredState
                ? 'Invitation Link Expired'
                : isNetworkOrServerError
                ? 'Network or Verification Error'
                : 'Invitation Invalid or Revoked'}
            </p>
            <h1 className="text-xl font-display font-bold text-[#111827]">
              {isExpiredState
                ? 'Your Invitation Link Has Expired'
                : isNetworkOrServerError
                ? 'Could Not Complete Verification'
                : 'Unable to Verify Invitation Link'}
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              {authLinkError ||
                (isExpiredState
                  ? 'Supabase invitation links are single-use and time-limited. Ask an ABSU SUG Admin or Platform Technician to resend a fresh invitation link to your email.'
                  : isNetworkOrServerError
                  ? 'We could not complete verification with the authentication server. Check your internet connection and retry verification.'
                  : 'This invitation link is invalid, incomplete, or has been revoked by an administrator.')}
            </p>
          </div>

          {isExpiredState && (
            <form
              onSubmit={handleRequestResend}
              className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-3"
            >
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-amber-700" />
                  <span>Request Administrator to Resend Invitation</span>
                </p>
                <p className="text-[11px] text-slate-600">
                  Enter your invited email address so an authorized ABSU SUG Admin or Technician can
                  resend your onboarding link.
                </p>
              </div>
              <input
                type="email"
                required
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                placeholder="your-invited-email@example.com"
                className="w-full px-3 py-2 text-xs bg-white border border-amber-200 rounded-xl"
              />
              <input
                type="text"
                value={resendNote}
                onChange={(e) => setResendNote(e.target.value)}
                placeholder="Optional note (e.g. your full name)"
                className="w-full px-3 py-2 text-xs bg-white border border-amber-200 rounded-xl"
              />
              {resendStatus && (
                <p
                  className={`text-[11px] font-medium ${
                    resendStatus.ok ? 'text-[#15803D]' : 'text-rose-700'
                  }`}
                >
                  {resendStatus.message}
                </p>
              )}
              <button
                type="submit"
                disabled={resendLoading}
                className="px-3.5 py-2 text-xs font-bold bg-[#111827] hover:bg-slate-800 text-white rounded-xl disabled:opacity-60"
              >
                {resendLoading ? 'Submitting Request...' : 'Request Invitation Resend'}
              </button>
            </form>
          )}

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
            {isNetworkOrServerError && (
              <button
                type="button"
                onClick={() => {
                  void retryAuthCallbackVerification();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Verification</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                clearAuthFlow();
                setAuthModalOpen(true);
              }}
              className={`px-4 py-2.5 text-xs font-bold rounded-xl ${
                isNetworkOrServerError
                  ? 'bg-[#111827] hover:bg-slate-800 text-white'
                  : 'bg-[#16A34A] hover:bg-[#15803D] text-white'
              }`}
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

  const strength = validatePasswordStrength(newPassword);
  const mismatch =
    confirmPassword.length > 0 && !validatePasswordsMatch(newPassword, confirmPassword).valid;

  const isAgentInvite = activeAuthFlow === 'agent-invite';
  const isAdminInvite = activeAuthFlow === 'admin-invite';
  const isInvite = isAgentInvite || isAdminInvite;

  const mandatoryInvitePolicies = React.useMemo(() => {
    if (!isInvite) return [];
    const ctx = isAgentInvite ? 'agent_onboarding' : 'admin_onboarding';
    const role = currentUser?.role || (isAgentInvite ? 'agent' : 'sug_admin');
    return getMandatoryPoliciesForContext(policies, ctx, role);
  }, [isInvite, isAgentInvite, currentUser?.role, policies]);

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
    if (isInvite && !agreedOnboardingPolicies) {
      setError('You must review and agree to the mandatory ABSU LodgeSafe onboarding policies before activating your account.');
      return;
    }

    const acceptedPolicyVersionIds = mandatoryInvitePolicies
      .map((p) => p.publishedVersion?.versionId)
      .filter((id): id is string => Boolean(id));

    setLoading(true);
    const res =
      activeAuthFlow === 'agent-invite'
        ? await completeAgentInviteOnboarding(newPassword, confirmPassword, acceptedPolicyVersionIds)
        : activeAuthFlow === 'admin-invite'
        ? await completeAdminInviteOnboarding(newPassword, confirmPassword, acceptedPolicyVersionIds)
        : await completePasswordRecovery(newPassword, confirmPassword);
    setLoading(false);

    if (!res.ok) {
      setError(res.error || 'Could not complete password setup.');
    }
  };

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
                ? 'Your invitation has been verified. Choose a strong password to activate your account and open your Agent Dashboard.'
                : isAdminInvite
                ? 'Your administrative invitation has been verified. Choose a strong password to access your governance console.'
                : 'Choose a strong new password for your ABSU LodgeSafe account.'}
            </p>
          </div>
        </div>

        <div className="bg-green-50 border border-green-200 rounded-xl p-4 space-y-1 text-xs">
          <p className="font-semibold text-[#15803D] flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {isInvite ? 'Invitation Verified' : 'Recovery Session Verified'}
            </span>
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
            {mismatch && (
              <p className="text-[11px] mt-1 font-medium text-rose-700">
                Passwords do not match.
              </p>
            )}
          </div>

          {isInvite && mandatoryInvitePolicies.length > 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreedOnboardingPolicies}
                  onChange={(e) => {
                    setAgreedOnboardingPolicies(e.target.checked);
                    if (error) setError(null);
                  }}
                  className="mt-0.5 w-4 h-4 accent-[#16A34A]"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  <strong className="text-[#111827]">Mandatory Governance &amp; Compliance Agreement:</strong> I have read and agree to comply with{' '}
                  {mandatoryInvitePolicies.map((p, idx) => (
                    <React.Fragment key={p.document.policyId}>
                      {idx > 0 && (idx === mandatoryInvitePolicies.length - 1 ? ', and ' : ', ')}
                      <button
                        type="button"
                        onClick={() => setPreviewPolicy(p)}
                        className="font-semibold text-[#15803D] underline hover:text-[#16A34A]"
                      >
                        {p.document.title} (v{p.publishedVersion?.versionNumber || '1.0.0'})
                      </button>
                    </React.Fragment>
                  ))}
                  . <span className="text-rose-600">*</span>
                </span>
              </label>
            </div>
          )}

          {error && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="submit"
              disabled={loading || (isInvite && !agreedOnboardingPolicies)}
              className="flex-1 min-h-[48px] py-3 px-4 bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl disabled:opacity-50 disabled:cursor-not-allowed"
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

      {previewPolicy?.publishedVersion && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden">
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
            <div className="px-5 py-3 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setPreviewPolicy(null)}
                className="px-4 py-2 text-xs font-bold bg-[#16A34A] text-white rounded-xl"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
