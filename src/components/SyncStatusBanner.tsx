import { RefreshCw, WifiOff } from 'lucide-react';
import type { SyncHealthState } from '../lib/syncHealth';

interface SyncStatusBannerProps {
  health: SyncHealthState;
  retrying: boolean;
  onRetry: () => void;
}

function formatLastSyncTime(timestamp: number | null): string {
  if (!timestamp) return '尚未完成首次同步';
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `上次同步 ${hh}:${mm}:${ss}`;
}

export function SyncStatusBanner({
  health,
  retrying,
  onRetry,
}: SyncStatusBannerProps) {
  if (!health.isDegraded) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="sync-status-banner"
      className="pointer-events-auto fixed top-4 left-1/2 -translate-x-1/2 z-40 w-[min(92vw,540px)]"
    >
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#FCA5A5] bg-[#FEF2F2]/96 px-4 py-2.5 text-[#991B1B] shadow-[0_14px_34px_-10px_rgba(185,28,28,0.28)] backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FEE2E2] text-[#DC2626]">
            <WifiOff className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-[12.5px] font-bold leading-tight text-[#7F1D1D]">
              实时数据同步异常（后端暂不可达）
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[#991B1B]/90">
              <span data-testid="sync-last-success">
                {formatLastSyncTime(health.lastSuccessAt)}
              </span>
              {health.lastErrorMessage && (
                <span className="truncate max-w-[220px] font-mono opacity-80">
                  · {health.lastErrorMessage}
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="sync-retry-button"
          disabled={retrying}
          onClick={onRetry}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#DC2626] px-3 py-1.5 text-[11.5px] font-semibold text-white shadow-sm hover:bg-[#B91C1C] disabled:opacity-60 transition-colors cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
          <span>{retrying ? '重试中…' : '立即重试 / Retry Now'}</span>
        </button>
      </div>
    </div>
  );
}
