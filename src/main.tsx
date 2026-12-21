import { createRoot } from 'react-dom/client';
import { THEME, TonConnectUIProvider } from '@tonconnect/ui-react';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

const PUBLIC_TONCONNECT_MANIFEST_URL = 'https://getwallet.pro/tonconnect-manifest.json';

const manifestUrl =
  typeof window !== 'undefined' &&
  /^https:\/\/(?:www\.)?getwallet\.pro$/i.test(window.location.origin)
    ? `${window.location.origin}/tonconnect-manifest.json`
    : PUBLIC_TONCONNECT_MANIFEST_URL;

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <TonConnectUIProvider
      manifestUrl={manifestUrl}
      uiPreferences={{ theme: THEME.LIGHT, borderRadius: 'm' }}
    >
      <App />
    </TonConnectUIProvider>
  </ErrorBoundary>
);
