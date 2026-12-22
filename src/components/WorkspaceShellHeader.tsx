import {
  Activity,
  Archive,
  Bell,
  BellOff,
  Box,
  CheckCircle2,
  Cpu,
  FileCode2,
  GitBranch,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Unlock,
} from 'lucide-react';
import type {
  FactoryMode,
  FactoryPipelineSnapshot,
  StationLedState,
} from '../lib/factoryPipelineState';
import type { BrowserNotificationPermission } from '../lib/browserNotifications';
import {
  OPERATIONAL_ROUTES,
  type OperationalRouteId,
  type WorkspaceRouteId,
} from '../lib/workspaceRouter';

interface WorkspaceShellHeaderProps {
  activeRoute: WorkspaceRouteId;
  repoFullName: string;
  factoryMode: FactoryMode;
  snapshot: FactoryPipelineSnapshot;
  runningTasksCount: number;
  notificationPermission: BrowserNotificationPermission;
  notificationsEnabled: boolean;
  isEditUnlocked: boolean;
  onNavigate: (route: WorkspaceRouteId) => void;
  onSwitchMode: (mode: FactoryMode) => void;
  onOpenTasks: () => void;
  onToggleNotifications: () => void;
  onOpenUnlockModal: () => void;
}

const ROUTE_ICONS: Record<OperationalRouteId, typeof Cpu> = {
  environment: Cpu,
  prd: FileCode2,
  pipeline: Activity,
  quality: ShieldCheck,
  approval: CheckCircle2,
  requirements: Archive,
};

function ledToneClass(led: StationLedState): string {
  switch (led) {
    case 'running':
      return 'bg-[#2563EB]';
    case 'waiting':
      return 'bg-[#D97706]';
    case 'passed':
      return 'bg-[#10B981]';
    case 'rework':
      return 'bg-[#DC2626]';
    default:
      return 'bg-[#CBD5E1]';
  }
}

export function WorkspaceShellHeader({
  activeRoute,
  repoFullName,
  factoryMode,
  snapshot,
  runningTasksCount,
  notificationPermission,
  notificationsEnabled,
  isEditUnlocked,
  onNavigate,
  onSwitchMode,
  onOpenTasks,
  onToggleNotifications,
  onOpenUnlockModal,
}: WorkspaceShellHeaderProps) {
  const notificationsActive =
    notificationPermission === 'granted' && notificationsEnabled;

  return (
    <header
      data-testid="workspace-shell-header"
      className="shrink-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-md shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
    >
      {/* Top Global Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6 border-b border-[#F1F5F9]">
        {/* Brand + Target Repository Indicator */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('environment')}
            className="inline-flex items-center gap-2 text-left cursor-pointer group shrink-0"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#0F172A] text-white font-mono text-[12px] font-bold shadow-xs group-hover:bg-[#2563EB] transition-colors">
              AD
            </span>
            <span className="text-[14px] font-bold tracking-tight text-[#0F172A]">
              AutoDev Studio
            </span>
          </button>

          <span className="hidden sm:inline text-[#CBD5E1]">|</span>

          <div
            data-testid="header-target-repo"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[11.5px] font-mono font-medium text-[#334155] min-w-0 max-w-[260px]"
            title={`目标仓库：${repoFullName}`}
          >
            <GitBranch className="h-3.5 w-3.5 text-[#059669] shrink-0" />
            <span className="truncate">{repoFullName}</span>
          </div>
        </div>

        {/* Global Operational Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Real vs Demo Mode Toggle */}
          <div
            role="group"
            aria-label="产线视图模式切换"
            className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5"
          >
            <button
              type="button"
              data-testid="mode-switch-real"
              onClick={() => onSwitchMode('real')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                factoryMode === 'real'
                  ? 'bg-[#0F172A] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  factoryMode === 'real' ? 'bg-[#34D399]' : 'bg-[#94A3B8]'
                }`}
              />
              <span>真实产线</span>
            </button>
            <button
              type="button"
              data-testid="mode-switch-demo"
              onClick={() => onSwitchMode('demo')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                factoryMode === 'demo'
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>演练演示</span>
            </button>
          </div>

          {/* Background Tasks Button */}
          <button
            type="button"
            data-testid="btn-bg-tasks"
            onClick={onOpenTasks}
            title="后台运行任务"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              runningTasksCount > 0
                ? 'border-[#93C5FD] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE]'
                : 'border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden md:inline">后台任务</span>
            <span className="font-mono tabular-nums rounded bg-black/5 px-1.5 py-0.2 text-[11px]">
              {runningTasksCount}
            </span>
          </button>

          {/* Browser Notification Toggle */}
          <button
            type="button"
            data-testid="header-toggle-notifications"
            aria-label={
              notificationsActive
                ? '关闭浏览器任务完成通知'
                : '开启浏览器任务完成通知'
            }
            aria-pressed={notificationsActive}
            onClick={onToggleNotifications}
            title={
              notificationPermission === 'unsupported'
                ? '当前浏览器不支持系统通知'
                : notificationPermission === 'denied'
                  ? '浏览器通知权限已被阻止，请在浏览器地址栏设置中允许通知'
                  : notificationsActive
                    ? '浏览器桌面通知已开启（每次任务完成时提醒，点击关闭）'
                    : '点击开启浏览器桌面通知（每次任务完成自动提醒）'
            }
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              notificationsActive
                ? 'border-[#93C5FD] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE]'
                : notificationPermission === 'denied'
                  ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2]'
                  : 'border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC]'
            }`}
          >
            {notificationsActive ? (
              <Bell className="h-3.5 w-3.5" />
            ) : (
              <BellOff className="h-3.5 w-3.5" />
            )}
          </button>

          {/* Edit-Lock Control */}
          <button
            type="button"
            data-testid="header-toggle-lock"
            aria-label={isEditUnlocked ? '管理编辑权限（已解锁）' : '解锁编辑权限'}
            aria-pressed={isEditUnlocked}
            onClick={onOpenUnlockModal}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              isEditUnlocked
                ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669] hover:bg-[#D1FAE5]'
                : 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7]'
            }`}
          >
            {isEditUnlocked ? (
              <Unlock className="h-3.5 w-3.5" />
            ) : (
              <Lock className="h-3.5 w-3.5" />
            )}
            <span>{isEditUnlocked ? '已解锁编辑' : '只读 · 解锁'}</span>
          </button>
        </div>
      </div>

      {/* Primary Routed Workspace Navigation Tabs */}
      <nav
        aria-label="研发工作台导航"
        className="flex items-center justify-between gap-2 px-4 sm:px-6 overflow-x-auto"
      >
        <div className="flex items-center gap-1 py-1.5">
          {OPERATIONAL_ROUTES.map((item) => {
            const Icon = ROUTE_ICONS[item.id];
            const isActive = activeRoute === item.id;
            const stationState = snapshot.stationStates[item.stationId];
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-tab-${item.id}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#EFF6FF] text-[#1D4ED8] ring-1 ring-inset ring-[#BFDBFE]'
                    : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{item.shortLabel}</span>
                {stationState && stationState.led !== 'idle' && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${ledToneClass(
                      stationState.led
                    )}`}
                    title={stationState.statusText}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Optional Live 3D Studio Tab */}
        <div className="flex items-center pl-2 py-1.5 border-l border-[#F1F5F9] shrink-0">
          <button
            type="button"
            data-testid="nav-tab-studio"
            aria-current={activeRoute === 'studio' ? 'page' : undefined}
            onClick={() => onNavigate('studio')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeRoute === 'studio'
                ? 'bg-[#0F172A] text-white shadow-xs'
                : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
            }`}
          >
            <Box className="h-3.5 w-3.5 shrink-0" />
            <span>Live Studio</span>
          </button>
        </div>
      </nav>
    </header>
  );
}
