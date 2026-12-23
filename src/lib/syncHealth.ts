import { useCallback, useState } from 'react';

export interface SyncHealthState {
  lastSuccessAt: number | null;
  consecutiveFailures: number;
  lastErrorMessage: string | null;
  lastFailedSource: string | null;
  isDegraded: boolean;
}

const DEGRADED_FAILURE_THRESHOLD = 2;

export function formatSyncError(err: unknown, fallback = '网络连接失败'): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === 'string' && err.trim()) {
    return err.trim();
  }
  return fallback;
}

export function useSyncHealth() {
  const [health, setHealth] = useState<SyncHealthState>({
    lastSuccessAt: null,
    consecutiveFailures: 0,
    lastErrorMessage: null,
    lastFailedSource: null,
    isDegraded: false,
  });

  const recordSyncSuccess = useCallback(() => {
    const now = Date.now();
    setHealth((prev) => {
      if (
        prev.consecutiveFailures === 0 &&
        !prev.isDegraded &&
        prev.lastSuccessAt !== null &&
        now - prev.lastSuccessAt < 1000
      ) {
        return prev;
      }
      return {
        lastSuccessAt: now,
        consecutiveFailures: 0,
        lastErrorMessage: null,
        lastFailedSource: null,
        isDegraded: false,
      };
    });
  }, []);

  const recordSyncFailure = useCallback((source: string, error: unknown) => {
    const message = formatSyncError(error);
    console.warn(`[SyncHealth] Request failed (${source}):`, error);
    setHealth((prev) => {
      const nextFailures = prev.consecutiveFailures + 1;
      return {
        lastSuccessAt: prev.lastSuccessAt,
        consecutiveFailures: nextFailures,
        lastErrorMessage: message,
        lastFailedSource: source,
        isDegraded: nextFailures >= DEGRADED_FAILURE_THRESHOLD,
      };
    });
  }, []);

  return {
    syncHealth: health,
    recordSyncSuccess,
    recordSyncFailure,
  };
}
