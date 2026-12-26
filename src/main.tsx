import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { MiniPlayerApp } from './components/windows/MiniPlayerApp';
import { OverlayApp } from './components/windows/OverlayApp';
import { initSessionPersistence } from '@/services/playback/sessionPersistence';
import { initRendererErrorHandlers } from '@/services/diagnostics/diagnosticsService';
import { RootErrorBoundary } from '@/components/ui/RootErrorBoundary';
import '@/styles/globals.css';

const params = new URLSearchParams(window.location.search);
const isOverlay = params.get('overlay') === '1';
const isMini = params.get('mini') === '1';

// Wire lifecycle & listening history integration synchronously in main app window only
if (!isOverlay && !isMini) {
  initRendererErrorHandlers();
  initSessionPersistence();
  // Listening Insights (analyticsStore) is the single source of truth for On Repeat
  void import('@/stores/analyticsStore').then((m) => m.initGlobalAnalytics());
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootErrorBoundary>
      {isOverlay ? <OverlayApp /> : isMini ? <MiniPlayerApp /> : <App />}
    </RootErrorBoundary>
  </React.StrictMode>,
);
