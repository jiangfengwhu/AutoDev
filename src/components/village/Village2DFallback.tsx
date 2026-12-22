import {
  Activity,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Cpu,
  FileText,
  Layers,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import {
  FACTORY_STATIONS,
  type FactoryPipelineSnapshot,
  type FactoryStationId,
  type StationLedState,
} from '../../lib/factoryPipelineState';

export type VillageFallbackReason =
  | 'webgl-unavailable'
  | 'webgl-context-lost'
  | 'webgl-init-error'
  | 'viewport-render-error';

interface Village2DFallbackProps {
  reason: VillageFallbackReason;
  detail?: string | null;
  snapshot: FactoryPipelineSnapshot;
  runningTasksCount?: number;
  onSelectStation: (stationId: FactoryStationId) => void;
  onSelectBackgroundTasks: () => void;
  onRetry3D?: () => void;
}

const STATION_ORDER: FactoryStationId[] = [
  'ST-00',
  'ST-01',
  'ST-02',
  'ST-03',
  'ST-04',
  'ST-05',
];

const STATION_ICONS: Record<FactoryStationId, typeof Server> = {
  'ST-00': Server,
  'ST-01': FileText,
  'ST-02': Cpu,
  'ST-03': ShieldCheck,
  'ST-04': CheckCircle2,
  'ST-05': Archive,
};

function getStationState(
  snapshot: FactoryPipelineSnapshot,
  stationId: FactoryStationId
): { led: StationLedState; statusText: string } {
  return snapshot.stationStates[stationId] ?? { led: 'idle', statusText: '' };
}

function getLedBadgeStyle(led: StationLedState): {
  label: string;
  dotClass: string;
  pillClass: string;
} {
  switch (led) {
    case 'running':
      return {
        label: '运行中',
        dotClass: 'bg-[#2563EB]',
        pillClass: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
      };
    case 'waiting':
      return {
        label: '待核验',
        dotClass: 'bg-[#D97706]',
        pillClass: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
      };
    case 'passed':
      return {
        label: '已就绪',
        dotClass: 'bg-[#059669]',
        pillClass: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
      };
    case 'rework':
      return {
        label: '返工中',
        dotClass: 'bg-[#DC2626]',
        pillClass: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
      };
    default:
      return {
        label: '待命',
        dotClass: 'bg-[#94A3B8]',
        pillClass: 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]',
      };
  }
}

function getReasonCopy(reason: VillageFallbackReason): {
  title: string;
  description: string;
  actionLabel: string;
} {
  switch (reason) {
    case 'webgl-context-lost':
      return {
        title: '3D 渲染上下文已暂时中断（WebGL Context Lost）',
        description:
          '图形驱动重置或系统资源回收导致 3D 视口暂停。已自动切换至 2D 站台工作台，所有六个业务视图与后台任务均可正常操作；上下文恢复后 3D 场景将自动继续。',
        actionLabel: '尝试恢复 3D 视图',
      };
    case 'webgl-init-error':
      return {
        title: '3D 场景初始化失败，已切换至 2D 站台模式',
        description:
          '当前环境初始化 WebGL 渲染器时出现异常。您仍可直接通过下方站台卡片或底部控制栏打开全部六个部门工作台。',
        actionLabel: '重试 3D 视图',
      };
    case 'viewport-render-error':
      return {
        title: '3D 视口组件异常，已隔离并切换至 2D 模式',
        description:
          '3D 视口渲染出现异常，但已被局部错误边界隔离，底部导航栏与所有业务弹窗仍保持可用。',
        actionLabel: '恢复 3D 视口',
      };
    case 'webgl-unavailable':
    default:
      return {
        title: '当前浏览器未启用 WebGL，已自动切换至 2D 站台模式',
        description:
          '在无头浏览器、远程桌面或禁用硬件加速的环境中，您可以通过下方 2D 站台网格或底部导航栏正常访问全部六个业务视图与后台任务。',
        actionLabel: '重新检测 3D',
      };
  }
}

export function Village2DFallback({
  reason,
  detail,
  snapshot,
  runningTasksCount = 0,
  onSelectStation,
  onSelectBackgroundTasks,
  onRetry3D,
}: Village2DFallbackProps) {
  const copy = getReasonCopy(reason);

  return (
    <div
      data-testid="village-2d-fallback"
      data-fallback-reason={reason}
      className="absolute inset-0 z-10 overflow-y-auto bg-gradient-to-br from-[#DCEEFF] via-[#EFF6FF] to-[#E2E8F0] px-6 pt-36 pb-32"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        {/* Status Banner */}
        <div className="rounded-2xl border border-[#BFDBFE] bg-white/95 p-5 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.12)]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0 flex-1">
              <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#D97706] border border-[#FDE68A]">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] font-bold text-[#0F172A]">
                  {copy.title}
                </h2>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[#475569]">
                  {copy.description}
                </p>
                {detail && (
                  <p className="mt-1.5 font-mono text-[11px] text-[#64748B] break-words">
                    诊断信息：{detail}
                  </p>
                )}
              </div>
            </div>

            {onRetry3D && (
              <button
                type="button"
                data-testid="village-fallback-retry-3d"
                onClick={onRetry3D}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#0F172A] px-3.5 py-2 text-[12px] font-semibold text-white shadow-sm hover:bg-[#1E293B] transition-colors cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{copy.actionLabel}</span>
              </button>
            )}
          </div>
        </div>

        {/* 2D Station Grid (ST-00 .. ST-05) */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {STATION_ORDER.map((stationId) => {
            const meta = FACTORY_STATIONS[stationId];
            const Icon = STATION_ICONS[stationId];
            const stationState = getStationState(snapshot, stationId);
            const badge = getLedBadgeStyle(stationState.led);
            const isActive = snapshot.activeStationId === stationId;

            return (
              <button
                key={stationId}
                type="button"
                data-testid={`fallback-station-${stationId}`}
                onClick={() => onSelectStation(stationId)}
                className={`group flex flex-col items-start rounded-2xl border bg-white/95 p-4 text-left shadow-[0_8px_24px_-6px_rgba(15,23,42,0.1)] transition-all hover:-translate-y-0.5 hover:border-[#3B82F6] hover:shadow-[0_14px_30px_-8px_rgba(37,99,235,0.2)] cursor-pointer ${
                  isActive
                    ? 'border-[#93C5FD] ring-2 ring-[#2563EB]/20'
                    : 'border-[#E2E8F0]'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#F1F5F9] text-[#0F172A] group-hover:bg-[#EFF6FF] group-hover:text-[#2563EB] transition-colors">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="font-mono text-[11px] font-bold text-[#64748B]">
                      {stationId} · {meta.departmentCode}
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${badge.pillClass}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} />
                    <span>{badge.label}</span>
                  </span>
                </div>

                <div className="mt-3 text-[14.5px] font-bold text-[#0F172A] group-hover:text-[#1D4ED8] transition-colors">
                  {meta.title}
                </div>
                <div className="mt-0.5 text-[12px] font-medium text-[#475569]">
                  {meta.roleSubtitle}
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-[#64748B]">
                  {meta.departmentMission}
                </p>
              </button>
            );
          })}
        </div>

        {/* Background Tasks Quick Trigger */}
        <div className="flex items-center justify-between rounded-2xl border border-[#E2E8F0] bg-white/95 px-5 py-3.5 shadow-[0_8px_24px_-8px_rgba(15,23,42,0.08)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#F1F5F9] text-[#0F172A]">
              <Layers className="h-4.5 w-4.5" />
            </span>
            <div>
              <div className="flex items-center gap-2 text-[13.5px] font-bold text-[#0F172A]">
                <span>后台作业与异步任务中心</span>
                {runningTasksCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EFF6FF] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1D4ED8]">
                    <Activity className="h-3 w-3" />
                    {runningTasksCount} 运行中
                  </span>
                )}
              </div>
              <p className="text-[12px] text-[#64748B]">
                查看实时后台分析、PR 合并、预览与生产部署任务进度
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="fallback-background-tasks"
            onClick={onSelectBackgroundTasks}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-[12px] font-semibold text-[#0F172A] hover:border-[#2563EB] hover:text-[#2563EB] transition-colors cursor-pointer"
          >
            <span>打开后台任务</span>
          </button>
        </div>
      </div>
    </div>
  );
}
