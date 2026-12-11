import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  MailCheck,
  RefreshCw,
  Shield,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import { getMandatoryPoliciesForContext } from '../domain/policies';
import {
  validateEmailAddress,
  validateNigerianWhatsApp,
  validatePasswordStrength,
  validatePasswordsMatch,
} from '../domain/validation';
import { getSupabaseDiagnostics } from '../lib/supabase';

export function AuthModal() {
  const {
    authModalOpen,
    setAuthModalOpen,
    currentUser,
    authError,
    clearAuthError,
    supabaseConfigured,
    pendingVerificationEmail,
    setPendingVerificationEmail,
    signInWithGoogle,
    signInWithSupabaseEmail,
    requestPasswordReset,
    switchDemoRole,
    registerStudentAccount,
    resendStudentVerificationEmail,
    logoutUser,
    policies,
    openPoliciesPage,
  } = useMarketplace();

  const [tab, setTab] = useState<'signin' | 'student-reg' | 'agent-signin'>('signin');

  // General Sign In state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  // Forgot Password inline state (shared for Sign In & Agent Sign In)
  const [forgotMode, setForgotMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetLoading, setResetLoading] = useState(false);

  // Student Registration Form (Exact 5 required fields, WhatsApp as primary contact)
  const [stuFullName, setStuFullName] = useState('');
  const [stuEmail, setStuEmail] = useState('');
  const [stuWhatsapp, setStuWhatsapp] = useState('');
  const [stuPassword, setStuPassword] = useState('');
  const [stuConfirmPassword, setStuConfirmPassword] = useState('');
  const [showStuPw, setShowStuPw] = useState(false);
  const [stuRegError, setStuRegError] = useState<string | null>(null);
  const [stuRegLoading, setStuRegLoading] = useState(false);
  const [stuAgreedPolicies, setStuAgreedPolicies] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendInfo, setResendInfo] = useState<string | null>(null);

  const mandatorySignupPolicies = React.useMemo(
    () => getMandatoryPoliciesForContext(policies, 'student_signup', 'student'),
    [policies]
  );

  // Agent Sign In Form (Invitation Only)
  const [agentEmail, setAgentEmail] = useState('');
  const [agentPassword, setAgentPassword] = useState('');
  const [showAgentPw, setShowAgentPw] = useState(false);
  const [agentForgotMode, setAgentForgotMode] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentResetMessage, setAgentResetMessage] = useState<string | null>(null);

  if (!authModalOpen) return null;

  const passwordStrength = validatePasswordStrength(stuPassword);

  const handleGeneralSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    clearAuthError();
    setLoginLoading(true);
    const res = await signInWithSupabaseEmail(loginEmail, loginPassword, 'any');
    setLoginLoading(false);
    if (!res.ok) {
      setLoginError(res.error || 'Sign-in failed.');
    }
  };

  const handleStudentRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setStuRegError(null);
    setResendInfo(null);

    if (stuFullName.trim().length < 2) {
      setStuRegError('Full Name is required (minimum 2 characters).');
      return;
    }
    const emailCheck = validateEmailAddress(stuEmail);
    if (!emailCheck.valid) {
      setStuRegError(emailCheck.error || 'Invalid email address.');
      return;
    }
    const waCheck = validateNigerianWhatsApp(stuWhatsapp);
    if (!waCheck.valid) {
      setStuRegError(waCheck.error || 'Invalid Nigerian WhatsApp number.');
      return;
    }
    const pwCheck = validatePasswordStrength(stuPassword);
    if (!pwCheck.valid) {
      setStuRegError(pwCheck.error || 'Password is too weak.');
      return;
    }
    const matchCheck = validatePasswordsMatch(stuPassword, stuConfirmPassword);
    if (!matchCheck.valid) {
      setStuRegError(matchCheck.error || 'Passwords do not match.');
      return;
    }
    if (!stuAgreedPolicies) {
      setStuRegError('You must review and agree to the mandatory ABSU LodgeSafe policies to register.');
      return;
    }

    const acceptedPolicyVersionIds = mandatorySignupPolicies
      .map((p) => p.publishedVersion?.versionId)
      .filter((id): id is string => Boolean(id));

    setStuRegLoading(true);
    const res = await registerStudentAccount({
      fullName: stuFullName,
      email: stuEmail,
      whatsappNumber: stuWhatsapp,
      password: stuPassword,
      confirmPassword: stuConfirmPassword,
      acceptedPolicyVersionIds,
    });
    setStuRegLoading(false);

    if (!res.ok) {
      setStuRegError(res.error || 'Unable to create student account.');
      return;
    }

    if (!res.requiresEmailVerification) {
      setStuFullName('');
      setStuEmail('');
      setStuWhatsapp('');
      setStuPassword('');
      setStuConfirmPassword('');
      setStuAgreedPolicies(false);
    }
  };

  const handleResendVerification = async () => {
    if (!pendingVerificationEmail) return;
    setResendLoading(true);
    setResendInfo(null);
    const res = await resendStudentVerificationEmail(pendingVerificationEmail);
    setResendLoading(false);
    if (res.ok) {
      setResendInfo(`A fresh verification link was sent to ${pendingVerificationEmail}.`);
    } else {
      setResendInfo(res.error || 'Could not resend verification email.');
    }
  };

  const handleAgentSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAgentError(null);
    setAgentResetMessage(null);
    setAgentLoading(true);
    const res = await signInWithSupabaseEmail(agentEmail, agentPassword, 'agent');
    setAgentLoading(false);
    if (!res.ok) {
      setAgentError(res.error || 'Agent sign-in failed.');
    }
  };

  const handleForgotSubmit = async (target: 'general' | 'agent') => {
    const targetEmail = target === 'agent' ? agentEmail : resetEmail || loginEmail;
    if (target === 'agent') {
      setAgentError(null);
      setAgentResetMessage(null);
      setAgentLoading(true);
      const res = await requestPasswordReset(targetEmail);
      setAgentLoading(false);
      if (!res.ok) {
        setAgentError(res.error || 'Could not send reset email.');
      } else {
        setAgentResetMessage(`Password reset link sent to ${targetEmail.trim().toLowerCase()}.`);
      }
      return;
    }

    setResetError(null);
    setResetMessage(null);
    setResetLoading(true);
    const res = await requestPasswordReset(targetEmail);
    setResetLoading(false);
    if (!res.ok) {
      setResetError(res.error || 'Could not send reset email.');
    } else {
      setResetMessage(`Password reset link sent to ${targetEmail.trim().toLowerCase()}.`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-start sm:items-center justify-center p-4 overflow-y-auto text-[#111827]">
      <div className="bg-white rounded-2xl max-w-xl w-full border border-slate-200 overflow-hidden my-auto shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-[#16A34A]">ABSU LodgeSafe Access</p>
            <h2 className="text-lg font-display font-bold text-[#111827]">
              Sign In or Student Registration
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close authentication modal"
            onClick={() => setAuthModalOpen(false)}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {currentUser && (
            <div className="bg-green-50 border border-green-200 rounded-2xl p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#15803D]">
                  Signed in as {currentUser.role.replace('_', ' ')}
                  {currentUser.isDemo ? ' (Sandbox Demo)' : ''}
                </p>
                <p className="text-sm font-bold text-[#111827]">{currentUser.fullName}</p>
                <p className="text-xs text-slate-600">
                  {currentUser.email || currentUser.whatsappNumber || currentUser.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={logoutUser}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-800 bg-white border border-rose-200 rounded-xl hover:bg-rose-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log Out</span>
              </button>
            </div>
          )}

          {/* Segmented Mode Tabs: Sign In / Student Register / Agent Sign In (Invitation Only) */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setTab('signin');
                setLoginError(null);
              }}
              className={`py-2.5 px-2 rounded-lg transition-colors ${
                tab === 'signin' ? 'bg-white text-[#111827] shadow-sm' : 'text-slate-600'
              }`}
            >
              {import.meta.env.DEV ? 'Sign In / Demo Roles' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('student-reg');
                setStuRegError(null);
              }}
              className={`py-2.5 px-2 rounded-lg transition-colors ${
                tab === 'student-reg' ? 'bg-white text-[#111827] shadow-sm' : 'text-slate-600'
              }`}
            >
              Student Register
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('agent-signin');
                setAgentError(null);
              }}
              className={`py-2.5 px-2 rounded-lg transition-colors ${
                tab === 'agent-signin' ? 'bg-white text-[#111827] shadow-sm' : 'text-slate-600'
              }`}
            >
              Agent Sign In
            </button>
          </div>

          {/* TAB 1: SIGN IN & PRESERVED SANDBOX ROLE SWITCHER */}
          {tab === 'signin' && (
            <div className="space-y-5">
              {!supabaseConfigured && import.meta.env.PROD && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-900 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
                  <div>
                    <p className="font-bold">Production Supabase Configuration Missing</p>
                    <p className="mt-0.5">
                      Missing or invalid environment variable(s):{' '}
                      <span className="font-mono font-semibold">
                        {getSupabaseDiagnostics().missingVars.join(', ') ||
                          'VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY'}
                      </span>
                      . Configure them in Vercel Project Settings and redeploy.
                    </p>
                  </div>
                </div>
              )}

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-600 leading-relaxed">
                Sign in with your Supabase email and password for{' '}
                <strong className="text-[#111827]">
                  Students, Agents, SUG President, SUG Admins, or Technicians / Super Admins
                </strong>
                . Your dashboard is assigned securely from server-controlled role records.
              </div>

              {!forgotMode ? (
                <form onSubmit={handleGeneralSignIn} className="space-y-3">
                  <div>
                    <label
                      htmlFor="signin-email"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Email Address
                    </label>
                    <input
                      id="signin-email"
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="you@absu.edu.ng"
                      className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="signin-password"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setForgotMode(true);
                          setResetEmail(loginEmail);
                          setResetError(null);
                          setResetMessage(null);
                        }}
                        className="text-xs font-semibold text-[#16A34A] hover:underline"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="signin-password"
                        type={showLoginPw ? 'text' : 'password'}
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full px-3 py-2.5 pr-10 text-sm border border-slate-200 rounded-xl"
                      />
                      <button
                        type="button"
                        aria-label={showLoginPw ? 'Hide password' : 'Show password'}
                        onClick={() => setShowLoginPw((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showLoginPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {(loginError || authError) && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{loginError || authError}</span>
                    </div>
                  )}

                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <button
                      type="submit"
                      disabled={loginLoading}
                      className="min-h-[48px] py-2.5 px-4 bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl disabled:opacity-60"
                    >
                      {loginLoading
                        ? 'Signing In...'
                        : supabaseConfigured
                        ? 'Sign In with Supabase'
                        : 'Sign In'}
                    </button>
                    <button
                      type="button"
                      onClick={signInWithGoogle}
                      className="min-h-[48px] py-2.5 px-4 bg-[#111827] text-white text-sm font-bold rounded-xl hover:bg-slate-800"
                    >
                      Continue with Google
                    </button>
                  </div>
                </form>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#111827] flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-[#16A34A]" />
                      <span>Reset Account Password</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setForgotMode(false)}
                      className="text-xs font-semibold text-slate-600 hover:text-[#111827]"
                    >
                      Back to Sign In
                    </button>
                  </div>
                  <p className="text-xs text-slate-600">
                    Enter your registered email address and Supabase Auth will send a password reset link.
                  </p>
                  <input
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="you@absu.edu.ng"
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white"
                  />
                  {resetError && <p className="text-xs text-rose-700">{resetError}</p>}
                  {resetMessage && (
                    <p className="text-xs text-[#15803D] font-medium flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{resetMessage}</span>
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={resetLoading}
                    onClick={() => handleForgotSubmit('general')}
                    className="w-full min-h-[44px] py-2.5 px-4 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl disabled:opacity-60"
                  >
                    {resetLoading ? 'Sending Reset Link...' : 'Send Password Reset Email'}
                  </button>
                </div>
              )}

              {/* Sandbox Role Switcher is restricted to DEV builds only */}
              {import.meta.env.DEV && (
                <div className="border-t border-slate-200 pt-4 space-y-3">
                  <div>
                    <p className="text-xs font-bold text-[#15803D]">
                      Sandbox Role Switcher (ABSU Testing)
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Preview Student, Verified Agent, SUG Admin, or Super Admin dashboards in local sandbox mode (separate from real Supabase Auth).
                    </p>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => switchDemoRole('student')}
                      className="text-left p-3.5 border border-slate-200 rounded-xl hover:border-[#16A34A] hover:bg-green-50/40 transition-colors"
                    >
                      <p className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-[#16A34A]" />
                        <span>Student Demo Account</span>
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Lock rooms, pay direct rent, receipts &amp; invoices
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => switchDemoRole('agent')}
                      className="text-left p-3.5 border border-slate-200 rounded-xl hover:border-[#16A34A] hover:bg-green-50/40 transition-colors"
                    >
                      <p className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                        <UserPlus className="w-3.5 h-3.5 text-[#16A34A]" />
                        <span>Verified Agent Demo Account</span>
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Lodges &amp; rooms, landlords, 40% Agent Fee share
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => switchDemoRole('sug_admin')}
                      className="text-left p-3.5 border border-slate-200 rounded-xl hover:border-[#16A34A] hover:bg-green-50/40 transition-colors"
                    >
                      <p className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-[#16A34A]" />
                        <span>SUG Admin Demo Account</span>
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Invite agents, approve lodges, view 35% SUG share
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => switchDemoRole('super_admin')}
                      className="text-left p-3.5 border border-slate-200 rounded-xl hover:border-[#16A34A] hover:bg-green-50/40 transition-colors"
                    >
                      <p className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-[#111827]" />
                        <span>Super Admin Demo Account</span>
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Settings, Bank Changes, 48h Splits &amp; Confirmations
                      </p>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: STUDENT REGISTRATION (5 REQUIRED FIELDS ONLY, WHATSAPP AS PRIMARY CONTACT) */}
          {tab === 'student-reg' && (
            <div className="space-y-4">
              {pendingVerificationEmail ? (
                <div className="bg-green-50 border border-green-200 rounded-2xl p-5 space-y-4 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-[#16A34A] text-white flex items-center justify-center mx-auto">
                    <MailCheck className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-base font-display font-bold text-[#111827]">
                      Check Your Email to Verify Account
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      We sent a Supabase verification link to{' '}
                      <strong className="text-[#111827]">{pendingVerificationEmail}</strong>. Click
                      the link in your inbox to activate your account and open your Student Dashboard.
                    </p>
                  </div>

                  {resendInfo && (
                    <p className="text-xs font-medium text-[#15803D]">{resendInfo}</p>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
                    <button
                      type="button"
                      disabled={resendLoading}
                      onClick={handleResendVerification}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl disabled:opacity-60"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{resendLoading ? 'Resending...' : 'Resend Verification Email'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingVerificationEmail(null);
                        setTab('signin');
                      }}
                      className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50"
                    >
                      Go to Sign In
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleStudentRegister} className="space-y-3.5">
                  <p className="text-xs text-slate-600">
                    Create your verified ABSU student account. Your WhatsApp number is used as your
                    primary contact for booking updates and optional lodge inspections.
                  </p>

                  <div>
                    <label
                      htmlFor="stu-reg-name"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Full Name <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="stu-reg-name"
                      required
                      value={stuFullName}
                      onChange={(e) => setStuFullName(e.target.value)}
                      placeholder="e.g. Ngozi Chidinma Eze"
                      className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="stu-reg-email"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Email Address <span className="text-rose-600">*</span>
                      </label>
                      <input
                        id="stu-reg-email"
                        type="email"
                        required
                        value={stuEmail}
                        onChange={(e) => setStuEmail(e.target.value)}
                        placeholder="ngozi.eze@absu.edu.ng"
                        className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="stu-reg-whatsapp"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        WhatsApp Number <span className="text-rose-600">*</span>
                      </label>
                      <input
                        id="stu-reg-whatsapp"
                        type="tel"
                        required
                        value={stuWhatsapp}
                        onChange={(e) => setStuWhatsapp(e.target.value)}
                        placeholder="0803 123 4567 or +234..."
                        className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="stu-reg-password"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Password <span className="text-rose-600">*</span>
                      </label>
                      <div className="relative">
                        <input
                          id="stu-reg-password"
                          type={showStuPw ? 'text' : 'password'}
                          required
                          value={stuPassword}
                          onChange={(e) => setStuPassword(e.target.value)}
                          placeholder="Min. 8 chars (letter + digit)"
                          className="w-full px-3 py-2.5 pr-10 text-sm border border-slate-200 rounded-xl"
                        />
                        <button
                          type="button"
                          aria-label={showStuPw ? 'Hide password' : 'Show password'}
                          onClick={() => setShowStuPw((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          {showStuPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {stuPassword && (
                        <p
                          className={`text-[11px] mt-1 font-medium ${
                            passwordStrength.score === 'strong'
                              ? 'text-[#15803D]'
                              : passwordStrength.valid
                              ? 'text-amber-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {passwordStrength.valid
                            ? `Password strength: ${passwordStrength.score.toUpperCase()}`
                            : passwordStrength.error}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="stu-reg-confirm-password"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Confirm Password <span className="text-rose-600">*</span>
                      </label>
                      <input
                        id="stu-reg-confirm-password"
                        type={showStuPw ? 'text' : 'password'}
                        required
                        value={stuConfirmPassword}
                        onChange={(e) => setStuConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        id="stu-reg-policies"
                        type="checkbox"
                        checked={stuAgreedPolicies}
                        onChange={(e) => {
                          setStuAgreedPolicies(e.target.checked);
                          if (stuRegError) setStuRegError(null);
                        }}
                        className="mt-0.5 w-4 h-4 accent-[#16A34A]"
                      />
                      <span className="text-xs text-slate-700 leading-relaxed">
                        I have read and agree to the{' '}
                        {mandatorySignupPolicies.length > 0 ? (
                          mandatorySignupPolicies.map((p, idx) => (
                            <React.Fragment key={p.document.policyId}>
                              {idx > 0 && (idx === mandatorySignupPolicies.length - 1 ? ', and ' : ', ')}
                              <button
                                type="button"
                                onClick={() => {
                                  setAuthModalOpen(false);
                                  openPoliciesPage(p.document.slug);
                                }}
                                className="font-semibold text-[#15803D] underline hover:text-[#16A34A]"
                              >
                                {p.document.title} (v{p.publishedVersion?.versionNumber || '1.0.0'})
                              </button>
                            </React.Fragment>
                          ))
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setAuthModalOpen(false);
                              openPoliciesPage('terms-and-conditions');
                            }}
                            className="font-semibold text-[#15803D] underline hover:text-[#16A34A]"
                          >
                            ABSU LodgeSafe Terms &amp; Policies
                          </button>
                        )}
                        . <span className="text-rose-600">*</span>
                      </span>
                    </label>
                  </div>

                  {stuRegError && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p>{stuRegError}</p>
                        {/already exists/i.test(stuRegError) && (
                          <button
                            type="button"
                            onClick={() => {
                              setLoginEmail(stuEmail);
                              setTab('signin');
                            }}
                            className="font-bold underline text-rose-900"
                          >
                            Switch to Sign In
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={stuRegLoading || !stuAgreedPolicies}
                    className="w-full min-h-[48px] py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {stuRegLoading ? 'Creating Student Account...' : 'Create Student Account'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* TAB 3: AGENT SIGN IN (INVITATION ONLY — NO PUBLIC REGISTRATION) */}
          {tab === 'agent-signin' && (
            <div className="space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex items-start gap-3">
                <Lock className="w-5 h-5 text-[#16A34A] shrink-0 mt-0.5" />
                <div className="text-xs text-slate-700 space-y-1">
                  <p className="font-bold text-[#111827]">Invitation-Only Agent Portal</p>
                  <p>
                    Lodge Agents cannot self-register publicly. Access is granted exclusively via an
                    official email invitation sent by an authorized ABSU SUG Administrator.
                  </p>
                </div>
              </div>

              {!agentForgotMode ? (
                <form onSubmit={handleAgentSignIn} className="space-y-3">
                  <div>
                    <label
                      htmlFor="agent-signin-email"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Email Address
                    </label>
                    <input
                      id="agent-signin-email"
                      type="email"
                      required
                      value={agentEmail}
                      onChange={(e) => setAgentEmail(e.target.value)}
                      placeholder="agent@uturulodges.ng"
                      className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="agent-signin-password"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setAgentForgotMode(true);
                          setAgentError(null);
                          setAgentResetMessage(null);
                        }}
                        className="text-xs font-semibold text-[#16A34A] hover:underline"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="agent-signin-password"
                        type={showAgentPw ? 'text' : 'password'}
                        required
                        value={agentPassword}
                        onChange={(e) => setAgentPassword(e.target.value)}
                        placeholder="Enter your agent password"
                        className="w-full px-3 py-2.5 pr-10 text-sm border border-slate-200 rounded-xl"
                      />
                      <button
                        type="button"
                        aria-label={showAgentPw ? 'Hide agent password' : 'Show agent password'}
                        onClick={() => setShowAgentPw((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showAgentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {agentError && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{agentError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={agentLoading}
                    className="w-full min-h-[48px] py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl disabled:opacity-60"
                  >
                    {agentLoading ? 'Signing In...' : 'Sign In as Invited Agent'}
                  </button>
                </form>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#111827]">Reset Agent Password</h3>
                    <button
                      type="button"
                      onClick={() => setAgentForgotMode(false)}
                      className="text-xs font-semibold text-slate-600 hover:text-[#111827]"
                    >
                      Back to Agent Sign In
                    </button>
                  </div>
                  <p className="text-xs text-slate-600">
                    Enter your invited agent email address to receive a password reset link.
                  </p>
                  <input
                    type="email"
                    required
                    value={agentEmail}
                    onChange={(e) => setAgentEmail(e.target.value)}
                    placeholder="agent@uturulodges.ng"
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white"
                  />
                  {agentError && <p className="text-xs text-rose-700">{agentError}</p>}
                  {agentResetMessage && (
                    <p className="text-xs text-[#15803D] font-medium">{agentResetMessage}</p>
                  )}
                  <button
                    type="button"
                    disabled={agentLoading}
                    onClick={() => handleForgotSubmit('agent')}
                    className="w-full min-h-[44px] py-2.5 px-4 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl disabled:opacity-60"
                  >
                    {agentLoading ? 'Sending Reset Link...' : 'Send Password Reset Link'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
