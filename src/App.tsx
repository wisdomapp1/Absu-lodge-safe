import React, { useEffect, useState } from 'react';
import { AlertTriangle, ExternalLink, X } from 'lucide-react';
import { AbsuConnectPage } from './components/AbsuConnectPage';
import { AuthModal } from './components/AuthModal';
import { AgentDashboard } from './components/AgentDashboard';
import { AgentInviteSetupView } from './components/AgentInviteSetupView';
import { CheckoutModal } from './components/CheckoutModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandlordConfirmView } from './components/LandlordConfirmView';
import { LodgeDetailsView } from './components/LodgeDetailsView';
import { MarketplaceHome } from './components/MarketplaceHome';
import { Navbar } from './components/Navbar';
import { PoliciesView } from './components/PoliciesView';
import { PolicyReacceptanceModal } from './components/PolicyReacceptanceModal';
import { StudentDashboard } from './components/StudentDashboard';
import { SugAdminDashboard } from './components/SugAdminDashboard';
import { SupportChatWidget } from './components/SupportChatWidget';
import { TechAdminDashboard } from './components/TechAdminDashboard';
import { MarketplaceProvider, useMarketplace } from './context/MarketplaceContext';
import { getSupabaseDiagnostics } from './lib/supabase';

function readConfirmTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const t = params.get('confirmToken');
  return t ? t.trim() : null;
}

function AppShell() {
  const {
    activePage,
    selectedPropertyId,
    toast,
    activeAuthFlow,
    authCallbackState,
    authDiagnostics,
    supabaseConfigured,
    authReady,
    authError,
    clearAuthError,
    homeScrollRequest,
    clearHomeScrollRequest,
  } = useMarketplace();
  const [confirmToken, setConfirmToken] = useState<string | null>(() => readConfirmTokenFromUrl());
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onPopState = () => setConfirmToken(readConfirmTokenFromUrl());
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('popstate', onPopState);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
    };
  }, []);

  const homeScrollRequestRef = React.useRef(homeScrollRequest);
  homeScrollRequestRef.current = homeScrollRequest;

  useEffect(() => {
    if (activePage === 'home' && homeScrollRequestRef.current) {
      return;
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
  }, [activePage, selectedPropertyId, confirmToken, activeAuthFlow]);

  useEffect(() => {
    if (activePage !== 'home' || !homeScrollRequest) return;
    let frameId = 0;
    let attempts = 0;
    const tryScroll = () => {
      const el = document.getElementById(homeScrollRequest.sectionId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        clearHomeScrollRequest();
        return;
      }
      attempts += 1;
      if (attempts < 12) {
        frameId = window.requestAnimationFrame(tryScroll);
      } else {
        clearHomeScrollRequest();
      }
    };
    frameId = window.requestAnimationFrame(tryScroll);
    return () => window.cancelAnimationFrame(frameId);
  }, [activePage, homeScrollRequest, clearHomeScrollRequest]);

  const exitConfirmMode = () => {
    setConfirmToken(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('confirmToken');
      window.history.replaceState({}, '', url.toString());
    }
  };

  if (confirmToken) {
    return (
      <LandlordConfirmView token={confirmToken} onExitToMarketplace={exitConfirmMode} />
    );
  }

  if (
    authCallbackState === 'processing' ||
    activeAuthFlow === 'agent-invite' ||
    activeAuthFlow === 'admin-invite' ||
    activeAuthFlow === 'recovery' ||
    activeAuthFlow === 'link-error' ||
    authDiagnostics.passwordSetupState === 'completed' ||
    authDiagnostics.passwordSetupState === 'already_accepted'
  ) {
    return <AgentInviteSetupView />;
  }

  const missingProdConfig = import.meta.env.PROD && !supabaseConfigured;
  const prodDiag = missingProdConfig ? getSupabaseDiagnostics() : null;

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#111827]">
      {missingProdConfig && (
        <div
          role="alert"
          className="bg-rose-900 text-white px-4 py-3 text-xs border-b border-rose-700"
        >
          <div className="max-w-7xl mx-auto flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-200 shrink-0" />
            <span>
              <strong>Production Supabase Configuration Error:</strong> Missing or invalid{' '}
              <span className="font-mono">
                {prodDiag?.missingVars.join(', ') || 'VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY'}
              </span>
              . Configure these environment variables in Vercel and redeploy.
            </span>
          </div>
        </div>
      )}
      {mapsQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 bg-amber-50 border-b border-amber-300 text-amber-950 px-4 py-2.5 text-xs"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                <strong>Google Maps API quota exceeded</strong> — interactive map &amp; route features are temporarily paused.{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline font-semibold text-amber-900"
                >
                  <span>Check quota troubleshooting</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMapsQuotaExceeded(false)}
              aria-label="Dismiss Google Maps quota warning"
              className="p-1 rounded-lg hover:bg-amber-200/60"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {authError && (
        <div
          role="alert"
          className="bg-rose-50 border-b border-rose-200 text-rose-900 px-4 py-3 text-xs"
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
              <span className="font-medium">{authError}</span>
            </div>
            <button
              type="button"
              onClick={clearAuthError}
              aria-label="Dismiss authentication error"
              className="p-1 rounded-lg hover:bg-rose-200/60"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <Navbar />
      <main className="flex-1">
        {activePage === 'home' && <MarketplaceHome />}
        {activePage === 'lodge-details' && <LodgeDetailsView />}
        {!authReady && activePage.endsWith('-dashboard') ? (
          <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-3">
            <div className="w-8 h-8 border-2 border-[#16A34A] border-t-transparent rounded-full animate-spin mx-auto" />
            <h1 className="text-lg font-display font-bold text-[#111827]">
              Verifying Your ABSU LodgeSafe Account
            </h1>
            <p className="text-xs text-slate-600">
              Confirming authoritative role permissions before opening your dashboard...
            </p>
          </div>
        ) : (
          <>
            {activePage === 'student-dashboard' && <StudentDashboard />}
            {activePage === 'agent-dashboard' && <AgentDashboard />}
            {activePage === 'sug-dashboard' && <SugAdminDashboard />}
            {activePage === 'tech-dashboard' && <TechAdminDashboard />}
          </>
        )}
        {activePage === 'policies' && <PoliciesView />}
        {activePage === 'absu-connect' && <AbsuConnectPage />}
      </main>
      <AuthModal />
      <CheckoutModal />
      <PolicyReacceptanceModal />
      <SupportChatWidget />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none fixed bottom-20 right-4 z-30 max-w-sm px-4 py-3 rounded-2xl shadow-lg border text-xs font-semibold ${
            toast.tone === 'error'
              ? 'bg-rose-900 text-white border-rose-700'
              : toast.tone === 'success'
              ? 'bg-[#15803D] text-white border-emerald-700'
              : 'bg-[#111827] text-white border-slate-700'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MarketplaceProvider>
        <AppShell />
      </MarketplaceProvider>
    </ErrorBoundary>
  );
}
