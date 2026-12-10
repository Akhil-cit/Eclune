import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Bug, RotateCcw } from 'lucide-react';
import { captureError } from '@/services/diagnostics/diagnosticsService';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
  errorStack?: string;
}

export class RootErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
    errorStack: undefined,
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected application error occurred.',
      errorStack: error.stack,
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    captureError(error, {
      category: 'ui-render',
      context: `RootErrorBoundary (${info.componentStack?.split('\n')[1]?.trim() ?? 'App'})`,
      fatal: true,
    });
  }

  private handleReload = (): void => {
    this.setState({ hasError: false, errorMessage: '', errorStack: undefined });
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          data-testid="root-error-boundary"
          className="h-dvh w-screen bg-[#0a0a0a] text-white flex flex-col items-center justify-center px-6 text-center space-y-5"
        >
          <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/25 flex items-center justify-center">
            <AlertTriangle className="w-7 h-7 text-red-400" />
          </div>
          <div className="space-y-2 max-w-lg">
            <h1 className="text-xl font-semibold">Eclune encountered an unexpected error</h1>
            <p className="text-sm text-white/60">
              Your library, playlists, and local data are safe. You can recover the interface or export a redacted diagnostic report.
            </p>
            <p className="text-xs font-mono text-red-300/80 bg-white/[0.04] border border-white/[0.08] rounded-xl p-3 break-words">
              {this.state.errorMessage}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-[#0a0a0a] text-sm font-medium hover:bg-white/90 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Recover App
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/[0.12] text-white text-sm font-medium hover:bg-white/[0.1] transition-colors cursor-pointer"
            >
              <Bug className="w-4 h-4" />
              Full Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
