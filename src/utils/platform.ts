export function isElectron(): boolean {
  return typeof window !== 'undefined' && Boolean(window.electronAPI);
}

export async function openExternalSafe(url: string): Promise<boolean> {
  if (!url) return false;
  try {
    if (isElectron() && window.electronAPI?.openExternal) {
      return await window.electronAPI.openExternal(url);
    }
    if (typeof window !== 'undefined') {
      const opened = window.open(url, '_blank', 'noopener,noreferrer');
      return Boolean(opened);
    }
  } catch {
    // ignore external open errors
  }
  return false;
}
