import { app, crashReporter, dialog } from 'electron';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'fs';
import { basename, join } from 'path';
import os from 'os';

const MAX_LOG_BYTES = 2 * 1024 * 1024;
const MAX_LOG_FILES = 5;

export interface CrashSummary {
  detected: boolean;
  reason: string;
  timestamp: string;
  processType?: string;
  message?: string;
  stack?: string;
  minidumpCount: number;
}

export function redactText(input: string): string {
  if (!input) return '';
  let out = input;
  // Redact Authorization / Bearer / token / password / apiKey / cookie fields
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._\-~+/]+=*/gi, '$1[REDACTED]');
  out = out.replace(
    /((?:authorization|cookie|set-cookie|token|access_token|refresh_token|api[_-]?key|secret|password|passwd)\s*[:=]\s*["']?)([^\s"',;}\r\n]+)/gi,
    '$1[REDACTED]'
  );
  // Redact Windows & POSIX user home directories
  out = out.replace(/([A-Za-z]:\\Users\\)([^\\\s"']+)/gi, '$1[USER]');
  out = out.replace(/(\/Users\/)([^/\s"']+)/g, '$1[USER]');
  out = out.replace(/(\/home\/)([^/\s"']+)/g, '$1[USER]');
  // Redact email addresses
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]');
  return out;
}

function getLogsDir(): string {
  const dir = join(app.getPath('userData'), 'logs');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function getDiagnosticsDir(): string {
  const dir = join(app.getPath('userData'), 'diagnostics');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function getSessionMarkerPath(): string {
  return join(getLogsDir(), 'last-session-state.json');
}

function getActiveLogPath(): string {
  return join(getLogsDir(), 'eclune.log');
}

function rotateLogsIfNeeded(logPath: string): void {
  try {
    if (!existsSync(logPath)) return;
    const size = statSync(logPath).size;
    if (size < MAX_LOG_BYTES) return;
    for (let i = MAX_LOG_FILES - 1; i >= 1; i--) {
      const src = `${logPath}.${i}`;
      const dst = `${logPath}.${i + 1}`;
      if (existsSync(src)) {
        if (i + 1 >= MAX_LOG_FILES) {
          unlinkSync(src);
        } else {
          renameSync(src, dst);
        }
      }
    }
    renameSync(logPath, `${logPath}.1`);
  } catch {
    // Best-effort log rotation
  }
}

export function writeMainLog(level: 'INFO' | 'WARN' | 'ERROR', scope: string, message: string, detail?: unknown): void {
  try {
    const logPath = getActiveLogPath();
    rotateLogsIfNeeded(logPath);
    const ts = new Date().toISOString();
    const detailStr =
      detail instanceof Error
        ? `${detail.message}\n${detail.stack ?? ''}`
        : detail !== undefined
          ? typeof detail === 'string'
            ? detail
            : JSON.stringify(detail)
          : '';
    const line = `[${ts}] [${level}] [${scope}] ${redactText(message)}${detailStr ? ` | ${redactText(detailStr)}` : ''}\n`;
    appendFileSync(logPath, line, 'utf8');
  } catch {
    // Avoid throwing inside logger
  }
}

export function readRecentMainLogs(maxLines = 200): string[] {
  try {
    const logPath = getActiveLogPath();
    if (!existsSync(logPath)) return [];
    const content = readFileSync(logPath, 'utf8');
    const lines = content.split(/\r?\n/).filter(Boolean);
    return lines.slice(-maxLines).map(redactText);
  } catch {
    return [];
  }
}

let previousCrashSummary: CrashSummary | null = null;

export function getPreviousCrashSummary(): CrashSummary | null {
  return previousCrashSummary;
}

export function clearPreviousCrashSummary(): void {
  previousCrashSummary = null;
  try {
    const marker = getSessionMarkerPath();
    if (existsSync(marker)) {
      writeFileSync(
        marker,
        JSON.stringify({ status: 'clean', updatedAt: new Date().toISOString() }, null, 2),
        'utf8'
      );
    }
  } catch {
    // ignore
  }
}

export function markCleanShutdown(): void {
  try {
    writeFileSync(
      getSessionMarkerPath(),
      JSON.stringify({ status: 'clean', endedAt: new Date().toISOString(), version: app.getVersion() }, null, 2),
      'utf8'
    );
  } catch {
    // ignore
  }
}

function recordCrashMarker(reason: string, processType: string, err?: unknown): void {
  try {
    const message = err instanceof Error ? err.message : typeof err === 'string' ? err : 'Unexpected process exit';
    const stack = err instanceof Error ? err.stack : undefined;
    writeFileSync(
      getSessionMarkerPath(),
      JSON.stringify(
        {
          status: 'crashed',
          reason,
          processType,
          message: redactText(message),
          stack: stack ? redactText(stack) : undefined,
          timestamp: new Date().toISOString(),
          version: app.getVersion(),
        },
        null,
        2
      ),
      'utf8'
    );
  } catch {
    // ignore
  }
}

export function initDesktopCrashReporting(onRendererCrash?: (summary: CrashSummary) => void): void {
  try {
    // Local minidump capture only; never auto-upload without explicit user consent
    crashReporter.start({
      productName: 'Eclune',
      companyName: 'Eclune',
      submitURL: '',
      uploadToServer: false,
      compress: true,
      ignoreSystemCrashHandler: false,
    });
  } catch (err) {
    writeMainLog('WARN', 'crashReporter', 'Failed to initialize Electron crashReporter', err);
  }

  // Inspect previous session marker & crashDumps
  try {
    const markerPath = getSessionMarkerPath();
    let minidumpCount = 0;
    try {
      const dumpsDir = app.getPath('crashDumps');
      if (existsSync(dumpsDir)) {
        minidumpCount = readdirSync(dumpsDir).filter((f) => f.endsWith('.dmp')).length;
      }
    } catch {
      minidumpCount = 0;
    }

    if (existsSync(markerPath)) {
      const raw = JSON.parse(readFileSync(markerPath, 'utf8')) as {
        status?: string;
        reason?: string;
        processType?: string;
        message?: string;
        stack?: string;
        timestamp?: string;
      };
      if (raw.status === 'active' || raw.status === 'crashed') {
        previousCrashSummary = {
          detected: true,
          reason: raw.reason || (raw.status === 'active' ? 'Unclean shutdown or native crash' : 'Process crash'),
          processType: raw.processType || 'main',
          message: raw.message,
          stack: raw.stack,
          timestamp: raw.timestamp || new Date().toISOString(),
          minidumpCount,
        };
      }
    }

    // Mark current session as active until clean shutdown
    writeFileSync(
      markerPath,
      JSON.stringify(
        {
          status: 'active',
          startedAt: new Date().toISOString(),
          version: app.getVersion(),
        },
        null,
        2
      ),
      'utf8'
    );
  } catch (err) {
    writeMainLog('WARN', 'diagnostics', 'Failed to inspect previous session state', err);
  }

  process.on('uncaughtException', (error) => {
    writeMainLog('ERROR', 'main.uncaughtException', error.message, error);
    recordCrashMarker('uncaughtException', 'main', error);
  });

  process.on('unhandledRejection', (reason) => {
    writeMainLog('ERROR', 'main.unhandledRejection', 'Unhandled promise rejection in main process', reason);
  });

  app.on('render-process-gone', (_event, _webContents, details) => {
    if (details.reason === 'clean-exit') return;
    writeMainLog('ERROR', 'renderer.gone', `Renderer process exited: ${details.reason} (exitCode=${details.exitCode})`);
    const summary: CrashSummary = {
      detected: true,
      reason: `Renderer ${details.reason}`,
      processType: 'renderer',
      message: `Renderer process exited with reason=${details.reason}, code=${details.exitCode}`,
      timestamp: new Date().toISOString(),
      minidumpCount: 0,
    };
    previousCrashSummary = summary;
    recordCrashMarker(summary.reason, 'renderer', summary.message);
    onRendererCrash?.(summary);
  });

  app.on('child-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    writeMainLog(
      'ERROR',
      'child.gone',
      `Child process ${details.type} (${details.name ?? 'unnamed'}) exited: ${details.reason}`
    );
  });
}

export function getDiagnosticsEnvironment() {
  return {
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    chromeVersion: process.versions.chrome,
    nodeVersion: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    totalMemoryMb: Math.round(os.totalmem() / (1024 * 1024)),
    freeMemoryMb: Math.round(os.freemem() / (1024 * 1024)),
  };
}

export async function saveDiagnosticBundleToFile(jsonContent: string): Promise<string | null> {
  const defaultName = `eclune-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Export Eclune Diagnostic Bundle',
    defaultPath: join(app.getPath('documents'), defaultName),
    filters: [{ name: 'JSON Diagnostic Bundle', extensions: ['json'] }],
  });
  if (canceled || !filePath) return null;
  writeFileSync(filePath, redactText(jsonContent), 'utf8');
  return basename(filePath);
}

export function clearDesktopDiagnosticsFiles(): void {
  try {
    const logsDir = getLogsDir();
    for (const file of readdirSync(logsDir)) {
      if (file.startsWith('eclune.log')) {
        unlinkSync(join(logsDir, file));
      }
    }
    const diagDir = getDiagnosticsDir();
    for (const file of readdirSync(diagDir)) {
      unlinkSync(join(diagDir, file));
    }
    clearPreviousCrashSummary();
  } catch {
    // ignore
  }
}
