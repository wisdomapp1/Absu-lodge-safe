// Source: Google Maps Platform Code Assist
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Global Case A Google Maps quota-exceeded & auth failure guard
(function installMapsQuotaGuard() {
  if (typeof window === 'undefined') return;
  const emitQuotaExceeded = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };

  (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
    emitQuotaExceeded();
  };

  const origError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      const joined = args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ');
      if (
        joined.includes('OverQuotaMapError') ||
        joined.includes('QuotaExceededError') ||
        joined.includes('RESOURCE_EXHAUSTED')
      ) {
        emitQuotaExceeded();
      }
    } catch {
      // Ignore inspection errors
    }
    origError(...args);
  };
})();

createRoot(document.getElementById('root')!).render(<App />);
