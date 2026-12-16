import { createRoot } from 'react-dom/client';
import { THEME, TonConnectUIProvider } from '@tonconnect/ui-react';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

const manifestUrl =
  typeof window !== 'undefined'
    ? `${window.location.origin}/api/tonconnect-manifest`
    : '/api/tonconnect-manifest';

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
