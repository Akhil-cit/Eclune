import { useEffect } from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import AppShell from '@/components/layout/AppShell';
import ImportDialog from '@/components/playlist/ImportDialog';
import QueueDrawer from '@/components/player/QueueDrawer';
import HomePage from '@/components/pages/HomePage';
import LibraryPage from '@/components/pages/LibraryPage';
import PlaylistDetailPage from '@/components/pages/PlaylistDetailPage';
import ArtistPage from '@/components/pages/ArtistPage';
import AlbumPage from '@/components/pages/AlbumPage';
import OnlinePlaylistPage from '@/components/pages/OnlinePlaylistPage';
import InsightsPage from '@/components/pages/InsightsPage';
import { SyncPage } from '@/components/pages/SyncPage';
import SearchPage from '@/components/pages/SearchPage';
import { PageErrorBoundary } from '@/components/ui/PageErrorBoundary';
import NowPlaying from '@/components/player/NowPlaying';
import SettingsPage from '@/components/pages/SettingsPage';
import SoftwareUpdatePage from '@/components/pages/SoftwareUpdatePage';
import StudioPage from '@/components/pages/StudioPage';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useLibraryStore } from '@/stores/libraryStore';
import { useUpdateStore } from '@/stores/updateStore';
import { useDiagnosticsStore } from '@/stores/diagnosticsStore';
import { ReportProblemModal } from '@/components/diagnostics/DiagnosticsDialogs';

export default function App() {
  useKeyboardShortcuts();

  useEffect(() => {
    void useLibraryStore.getState().hydrate();
    void useUpdateStore.getState().hydrate();
    void useDiagnosticsStore.getState().hydrate();
  }, []);

  return (
    <HashRouter>
      <AppShell>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route
            path="/search"
            element={
              <PageErrorBoundary pageName="Search">
                <SearchPage />
              </PageErrorBoundary>
            }
          />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/sync" element={<PageErrorBoundary pageName="Music Sync"><SyncPage /></PageErrorBoundary>} />
          <Route path="/playlist/:id" element={<PlaylistDetailPage />} />
          <Route path="/artist/:id" element={<ArtistPage />} />
          <Route path="/album/:id" element={<AlbumPage />} />
          <Route path="/discover/playlist/:id" element={<OnlinePlaylistPage />} />
          <Route path="/insights" element={<PageErrorBoundary pageName="Insights"><InsightsPage /></PageErrorBoundary>} />
          <Route path="/now-playing" element={<NowPlaying />} />
          <Route path="/studio" element={<StudioPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/updates" element={<SoftwareUpdatePage />} />
        </Routes>
      </AppShell>
      <QueueDrawer />
      <ImportDialog />
      <ReportProblemModal />
    </HashRouter>
  );
}
