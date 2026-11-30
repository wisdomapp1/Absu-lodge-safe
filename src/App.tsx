import React, { useEffect, useState } from 'react';
import { AlertTriangle, ExternalLink, MessageCircle, X } from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { AgentDashboard } from './components/AgentDashboard';
import { CheckoutModal } from './components/CheckoutModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandlordConfirmView } from './components/LandlordConfirmView';
import { LodgeDetailsView } from './components/LodgeDetailsView';
import { MarketplaceHome } from './components/MarketplaceHome';
import { Navbar } from './components/Navbar';
import { PoliciesView } from './components/PoliciesView';
import { StudentDashboard } from './components/StudentDashboard';
import { SugAdminDashboard } from './components/SugAdminDashboard';
import { TechAdminDashboard } from './components/TechAdminDashboard';
import { MarketplaceProvider, useMarketplace } from './context/MarketplaceContext';

function readConfirmTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const t = params.get('confirmToken');
  return t ? t.trim() : null;
}

function AppShell() {
  const { activePage, selectedPropertyId, toast } = useMarketplace();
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

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
  }, [activePage, selectedPropertyId, confirmToken]);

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

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#111827]">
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

      <Navbar />
      <main className="flex-1">
        {activePage === 'home' && <MarketplaceHome />}
        {activePage === 'lodge-details' && <LodgeDetailsView />}
        {activePage === 'student-dashboard' && <StudentDashboard />}
        {activePage === 'agent-dashboard' && <AgentDashboard />}
        {activePage === 'sug-dashboard' && <SugAdminDashboard />}
        {activePage === 'tech-dashboard' && <TechAdminDashboard />}
        {activePage === 'policies' && <PoliciesView />}
      </main>
      <AuthModal />
      <CheckoutModal />

      {/* Floating WhatsApp Support Contact Button */}
      <a
        href="https://wa.me/2348091120045?text=Hello%20ABSU%20LodgeSafe%20Support%2C%20I%20need%20help%20with%20a%20direct%20lodge%20booking%20in%20Uturu."
        target="_blank"
        rel="noopener noreferrer"
        aria-label="WhatsApp ABSU LodgeSafe Support"
        className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-[#16A34A] text-white text-xs font-semibold shadow-lg hover:bg-[#15803D] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A]"
      >
        <MessageCircle className="w-4 h-4 shrink-0" />
        <span className="hidden sm:inline">WhatsApp Support</span>
      </a>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 right-4 z-50 max-w-sm px-4 py-3 rounded-2xl shadow-lg border text-xs font-semibold ${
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
