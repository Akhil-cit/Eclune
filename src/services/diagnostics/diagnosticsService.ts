import { classifyError, redactObject, redactSensitiveText, type ErrorCategory } from './redaction';

export interface BreadcrumbEntry {
  timestamp: string;
  category: string;
  message: string;
  level: 'info' | 'warn' | 'error';
}

export interface DiagnosticReportPayload {
  id: string;
  createdAt: string;
  category: ErrorCategory;
  severity: 'error' | 'warning' | 'feedback';
  title: string;
  description: string;
  stepsToReproduce?: string;
  errorName?: string;
  errorMessage?: string;
  stackTrace?: string;
  environment?: Record<string, unknown>;
  playbackContext?: Record<string, unknown>;
  breadcrumbs?: BreadcrumbEntry[];
  recentLogs?: string[];
  status: 'pending-upload' | 'exported' | 'sent';
}

const MAX_BREADCRUMBS = 100;
const breadcrumbs: BreadcrumbEntry[] = [];
let initialized = false;

export function addBreadcrumb(category: string, message: string, level: 'info' | 'warn' | 'error' = 'info'): void {
  breadcrumbs.push({
    timestamp: new Date().toISOString(),
    category,
    message: redactSensitiveText(message).slice(0, 300),
    level,
  });
  if (breadcrumbs.length > MAX_BREADCRUMBS) {
    breadcrumbs.shift();
  }
}

export function getBreadcrumbs(): BreadcrumbEntry[] {
  return [...breadcrumbs];
}

export function clearBreadcrumbs(): void {
  breadcrumbs.length = 0;
}

export function captureError(
  error: unknown,
  options?: {
    category?: ErrorCategory;
    context?: string;
    fatal?: boolean;
  }
): { category: ErrorCategory; message: string; stack?: string } {
  const category = classifyError(error, options?.category);
  const message = redactSensitiveText(
    error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown error'
  );
  const stack = error instanceof Error && error.stack ? redactSensitiveText(error.stack) : undefined;
  addBreadcrumb(category, `${options?.context ? `${options.context}: ` : ''}${message}`, 'error');

  try {
    const api = window.electronAPI as
      | (typeof window.electronAPI & {
          logDiagnostic?: (level: 'INFO' | 'WARN' | 'ERROR', scope: string, msg: string, detail?: string) => void;
        })
      | undefined;
    api?.logDiagnostic?.('ERROR', `renderer.${category}`, `${options?.context ?? 'error'}: ${message}`, stack);
  } catch {
    // ignore IPC errors during crash capture
  }

  return { category, message, stack };
}

export function initRendererErrorHandlers(onFatalError?: (summary: { message: string; stack?: string }) => void): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('error', (event) => {
    const captured = captureError(event.error ?? event.message, {
      category: 'ui-render',
      context: 'window.onerror',
    });
    if (onFatalError && event.error) {
      onFatalError({ message: captured.message, stack: captured.stack });
    }
  });

  window.addEventListener('unhandledrejection', (event) => {
    captureError(event.reason, {
      context: 'unhandledrejection',
    });
  });

  addBreadcrumb('lifecycle', 'Renderer diagnostics initialized');
}

export async function buildDiagnosticBundle(input: {
  category: ErrorCategory;
  severity: 'error' | 'warning' | 'feedback';
  title: string;
  description: string;
  stepsToReproduce?: string;
  error?: { name?: string; message?: string; stack?: string };
  includeDeviceInfo: boolean;
  includeRecentLogs: boolean;
  includePlaybackState: boolean;
  playbackContext?: Record<string, unknown>;
}): Promise<DiagnosticReportPayload> {
  const api = window.electronAPI as
    | (typeof window.electronAPI & {
        getDiagnosticSnapshot?: () => Promise<{
          environment: Record<string, unknown>;
          recentLogs: string[];
        }>;
      })
    | undefined;

  let environment: Record<string, unknown> | undefined;
  let recentLogs: string[] | undefined;

  if (api?.getDiagnosticSnapshot) {
    try {
      const snap = await api.getDiagnosticSnapshot();
      if (input.includeDeviceInfo) environment = redactObject(snap.environment);
      if (input.includeRecentLogs) recentLogs = snap.recentLogs.map(redactSensitiveText);
    } catch {
      // Fallback to browser navigator info
    }
  }

  if (input.includeDeviceInfo && !environment) {
    environment = {
      platform: navigator.platform,
      language: navigator.language,
      appVersion: '0.2.0',
    };
  }

  return {
    id: `diag-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    category: input.category,
    severity: input.severity,
    title: redactSensitiveText(input.title),
    description: redactSensitiveText(input.description),
    stepsToReproduce: input.stepsToReproduce ? redactSensitiveText(input.stepsToReproduce) : undefined,
    errorName: input.error?.name,
    errorMessage: input.error?.message ? redactSensitiveText(input.error.message) : undefined,
    stackTrace: input.error?.stack ? redactSensitiveText(input.error.stack) : undefined,
    environment,
    playbackContext: input.includePlaybackState ? redactObject(input.playbackContext) : undefined,
    breadcrumbs: input.includeRecentLogs ? getBreadcrumbs() : undefined,
    recentLogs,
    status: 'pending-upload',
  };
}
