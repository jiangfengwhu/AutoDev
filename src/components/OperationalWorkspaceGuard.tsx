import type { ReactNode, SyntheticEvent } from 'react';
import { Lock, Unlock } from 'lucide-react';

interface OperationalWorkspaceGuardProps {
  isEditUnlocked: boolean;
  onOpenUnlockModal: (reason?: string) => void;
  ariaLabel?: string;
  children: ReactNode;
}

export function OperationalWorkspaceGuard({
  isEditUnlocked,
  onOpenUnlockModal,
  ariaLabel,
  children,
}: OperationalWorkspaceGuardProps) {
  const isLockedEditableTarget = (target: EventTarget | null): boolean => {
    if (isEditUnlocked || !(target instanceof HTMLElement)) return false;
    if (target.closest('[data-readonly-safe="true"]')) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  };

  const guardEditInteraction = (e: SyntheticEvent) => {
    if (isLockedEditableTarget(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      onOpenUnlockModal('当前为只读锁定状态，请输入编辑密码后再进行表单编辑或提交');
    }
  };

  const guardFormSubmit = (e: SyntheticEvent) => {
    if (!isEditUnlocked) {
      e.preventDefault();
      e.stopPropagation();
      onOpenUnlockModal('当前为只读锁定状态，请输入编辑密码后再提交操作');
    }
  };

  return (
    <main
      data-testid="operational-workspace"
      data-edit-locked={isEditUnlocked ? 'false' : 'true'}
      aria-label={ariaLabel}
      onSubmitCapture={guardFormSubmit}
      onBeforeInputCapture={guardEditInteraction}
      onChangeCapture={guardEditInteraction}
      onMouseDownCapture={(e) => {
        if (isLockedEditableTarget(e.target)) {
          const el = e.target as HTMLElement;
          if (
            el.tagName === 'SELECT' ||
            (el instanceof HTMLInputElement &&
              (el.type === 'checkbox' || el.type === 'radio'))
          ) {
            e.preventDefault();
            e.stopPropagation();
            onOpenUnlockModal('当前为只读锁定状态，请输入编辑密码后再修改选项');
          }
        }
      }}
      className="flex-1 min-w-0 min-h-0 overflow-y-auto village-pavilion-surface bg-[#F6F8FA] px-4 py-5 sm:px-6 lg:px-8"
    >
      <div className="mx-auto w-full max-w-[1440px]">
        {!isEditUnlocked && (
          <div
            data-testid="readonly-lock-banner"
            className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB]/95 px-3.5 py-2 text-[12px] text-[#92400E]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Lock className="h-3.5 w-3.5 text-[#D97706] shrink-0" />
              <span className="font-medium">
                当前为只读锁定模式，可自由查看数据；所有编辑、派发、签批与重置操作需解锁后执行。
              </span>
            </div>
            <button
              type="button"
              data-testid="banner-unlock-btn"
              onClick={() => onOpenUnlockModal()}
              className="inline-flex items-center gap-1 rounded-lg bg-[#D97706] px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-[#B45309] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Unlock className="h-3 w-3" />
              <span>输入密码解锁</span>
            </button>
          </div>
        )}
        {children}
      </div>
    </main>
  );
}
