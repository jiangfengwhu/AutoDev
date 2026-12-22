import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export interface ErrorBoundaryFallbackContext {
  error: Error;
  reset: () => void;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  scope?: 'root' | 'viewport';
  renderFallback?: (ctx: ErrorBoundaryFallbackContext) => ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    error: null,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    // Preserve full diagnostics in console for developer debugging
    console.error(
      `[ErrorBoundary:${this.props.scope ?? 'root'}] Uncaught render error:`,
      error,
      errorInfo.componentStack
    );
  }

  private handleReset = (): void => {
    this.setState({ error: null });
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  public render(): ReactNode {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    if (this.props.renderFallback) {
      return this.props.renderFallback({ error, reset: this.handleReset });
    }

    return (
      <div
        role="alert"
        data-testid="root-error-boundary"
        className="min-h-screen w-screen flex items-center justify-center bg-gradient-to-br from-[#EFF6FF] via-[#F8FAFC] to-[#E2E8F0] p-6 text-[#0F172A]"
      >
        <div className="w-full max-w-lg rounded-3xl border border-[#E2E8F0] bg-white/95 p-8 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.16)]">
          <div className="flex items-start gap-4">
            <div className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-[18px] font-bold tracking-tight text-[#0F172A]">
                AutoDev 界面发生意外异常
              </h1>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#475569]">
                页面渲染过程中遇到了未处理的错误，但您的服务端流水线与后台任务仍在正常运行。请点击下方按钮重新加载页面以恢复工作区。
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-[12px] text-[#334155] break-words">
            {error.message || 'Unknown rendering error'}
          </div>

          <div className="mt-6 flex items-center justify-end gap-3">
            <button
              type="button"
              data-testid="error-boundary-reload"
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-[#1E293B] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              <span>重新加载页面 / Reload</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
