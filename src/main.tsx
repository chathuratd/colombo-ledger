import { createRoot } from 'react-dom/client';
import { AuthGate } from './components/AuthGate.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary wholePage>
    <AuthGate />
  </ErrorBoundary>,
);

// It keeps the page that is shown when the app is opened without a connection.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // The app works without it.
    });
  });
}
