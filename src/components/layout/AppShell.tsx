import { useEffect, type ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import Titlebar from './Titlebar';
import Sidebar from './Sidebar';
import PlayerBar from '@/components/player/PlayerBar';
import ImmersiveView from '@/components/player/ImmersiveView';
import { useUIStore } from '@/stores/uiStore';
import { isElectron } from '@/utils/platform';

export interface AppShellProps {
  children?: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const immersiveMode = useUIStore((s) => s.immersiveMode);
  const setImmersiveMode = useUIStore((s) => s.setImmersiveMode);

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
          {children ?? <Outlet />}
        </main>
      </div>

      {/* Fixed Bottom PlayerBar / Mobile Mini-Player */}
      <PlayerBar />
    </div>
  );
}

export default AppShell;
