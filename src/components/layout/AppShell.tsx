import { useEffect, type ReactNode } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { Download, X } from 'lucide-react';
import Titlebar from './Titlebar';
import Sidebar from './Sidebar';
import PlayerBar from '@/components/player/PlayerBar';
import ImmersiveView from '@/components/player/ImmersiveView';
import { CrashRecoveryBanner } from '@/components/diagnostics/DiagnosticsDialogs';
import { useUIStore } from '@/stores/uiStore';
import { useUpdateStore } from '@/stores/updateStore';
import { isElectron } from '@/utils/platform';

export interface AppShellProps {
  children?: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const navigate = useNavigate();
  const immersiveMode = useUIStore((s) => s.immersiveMode);
  const setImmersiveMode = useUIStore((s) => s.setImmersiveMode);
  const updateStatus = useUpdateStore((s) => s.status);
  const latestVersion = useUpdateStore((s) => s.latestVersion);
  const skippedVersion = useUpdateStore((s) => s.skippedVersion);
  const snoozedUntil = useUpdateStore((s) => s.snoozedUntil);
  const sessionPromptDismissed = useUpdateStore((s) => s.sessionPromptDismissed);
  const dismissSessionPrompt = useUpdateStore((s) => s.dismissSessionPrompt);
  const installAndRestart = useUpdateStore((s) => s.installAndRestart);

  const showUpdateBanner =
    !sessionPromptDismissed &&
    (updateStatus === 'available' || updateStatus === 'ready') &&
    (!latestVersion || skippedVersion !== latestVersion) &&
    (!snoozedUntil || Date.now() > snoozedUntil);

  useEffect(() => {
    const handleNavKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          window.history.back();
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          window.history.forward();
        }
      }
    };
    const handleMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        window.history.back();
      } else if (e.button === 4) {
        e.preventDefault();
        window.history.forward();
      }
    };
    window.addEventListener('keydown', handleNavKey);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('keydown', handleNavKey);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  useEffect(() => {
    if (!immersiveMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setImmersiveMode(false);
        if (isElectron()) {
          const api = window.electronAPI as
            | (typeof window.electronAPI & { setFullscreen?: (flag: boolean) => Promise<void> })
            | undefined;
          void api?.setFullscreen?.(false);
        }
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [immersiveMode, setImmersiveMode]);

  if (immersiveMode) {
    return <ImmersiveView />;
  }

  return (
    <div className="h-dvh w-screen flex flex-col bg-[#0a0a0a] text-white overflow-hidden pt-[env(safe-area-inset-top)]">
      <Titlebar />

      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        <Sidebar />

        <main className="relative flex-1 min-w-0 h-full overflow-y-auto pb-[calc(140px+env(safe-area-inset-bottom))] md:pb-20 z-10">
          <CrashRecoveryBanner />
          {showUpdateBanner && (
            <div
              data-testid="update-available-banner"
              className="mx-4 mt-3 mb-1 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 px-4 py-2.5 flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Download className="w-4 h-4 text-emerald-400 shrink-0" />
                <p className="text-xs text-white truncate">
                  {updateStatus === 'ready'
                    ? `Eclune v${latestVersion ?? ''} is downloaded and ready to install.`
                    : `Eclune v${latestVersion ?? ''} is available.`}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    updateStatus === 'ready' ? void installAndRestart() : navigate('/updates')
                  }
                  className="px-3 py-1 rounded-lg bg-white text-[#0a0a0a] text-xs font-medium hover:bg-white/90 cursor-pointer"
                >
                  {updateStatus === 'ready' ? 'Restart & Update' : 'View Update'}
                </button>
                <button
                  type="button"
                  onClick={dismissSessionPrompt}
                  className="p-1 rounded-lg text-white/50 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Dismiss update banner"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {children ?? <Outlet />}
        </main>
      </div>

      {/* Fixed Bottom PlayerBar / Mobile Mini-Player */}
      <PlayerBar />
    </div>
  );
}

export default AppShell;
