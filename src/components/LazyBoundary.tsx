import {
  Component,
  Suspense,
  createContext,
  lazy,
  useContext,
  type ComponentType,
  type ErrorInfo,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';
import { AlertTriangle, Loader2, RefreshCw, X } from 'lucide-react';

const LazyRetryContext = createContext(0);

/**
 * Wraps a dynamic import resolving a named React component export in React.lazy,
 * recreating the lazy wrapper cleanly if a previous chunk load failed and the
 * surrounding LazyBoundary triggers a retry.
 */
export function lazyNamed<
  TModule extends Record<string, unknown>,
  TKey extends keyof TModule,
>(
  importer: () => Promise<TModule>,
  exportName: TKey
): TModule[TKey] extends ComponentType<infer P> ? ComponentType<P> : never {
  type Props = TModule[TKey] extends ComponentType<infer P> ? P : never;

  let cachedRetryCount = -1;
  let failed = false;
  let CachedLazy: LazyExoticComponent<ComponentType<Props>> | null = null;

  const createLazyComponent = (): LazyExoticComponent<ComponentType<Props>> => {
    failed = false;
    return lazy(() =>
      importer()
        .then((mod) => ({
          default: mod[exportName] as ComponentType<Props>,
        }))
        .catch((err) => {
          failed = true;
          throw err;
        })
    );
  };

  function RetryableLazy(props: Props) {
    const retryCount = useContext(LazyRetryContext);
    if (!CachedLazy || (failed && cachedRetryCount !== retryCount)) {
      cachedRetryCount = retryCount;
      CachedLazy = createLazyComponent();
    }
    const Comp = CachedLazy;
    return <Comp {...(props as Props & Record<string, unknown>)} />;
  }

  RetryableLazy.displayName = `Lazy(${String(exportName)})`;

  return RetryableLazy as TModule[TKey] extends ComponentType<infer P>
    ? ComponentType<P>
    : never;
}

interface LazyErrorBoundaryProps {
  children: ReactNode;
  label?: string;
  resetKey?: string | number | boolean | null;
  variant?: 'inline' | 'modal';
  onDismiss?: () => void;
}

interface LazyErrorBoundaryState {
  error: Error | null;
  retryCount: number;
}

export class LazyErrorBoundary extends Component<
  LazyErrorBoundaryProps,
  LazyErrorBoundaryState
> {
  state: LazyErrorBoundaryState = {
    error: null,
    retryCount: 0,
  };

  static getDerivedStateFromError(error: Error): Partial<LazyErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[LazyErrorBoundary] Failed to load lazy module:', error, info);
  }

  componentDidUpdate(prevProps: LazyErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState((prev) => ({
        error: null,
        retryCount: prev.retryCount + 1,
      }));
    }
  }

  private handleRetry = () => {
    this.setState((prev) => ({
      error: null,
      retryCount: prev.retryCount + 1,
    }));
  };

  render() {
    const { error, retryCount } = this.state;
    const { children, label = '模块', variant = 'inline', onDismiss } = this.props;

    if (error) {
      const card = (
        <div
          role="alert"
          data-testid="lazy-error-fallback"
          className="mx-auto my-8 max-w-md rounded-2xl border border-[#FECACA] bg-white/95 p-6 text-center shadow-[0_10px_30px_-10px_rgba(15,23,42,0.12)]"
        >
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#FEF2F2] text-[#DC2626]">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h3 className="text-[14px] font-semibold text-[#0F172A]">
            {label}加载失败
          </h3>
          <p className="mt-1.5 text-[12px] leading-relaxed text-[#475569]">
            网络连接不稳定或资源分片暂时不可用，请点击下方按钮重新加载。
          </p>
          <div className="mt-4 flex items-center justify-center gap-2.5">
            <button
              type="button"
              data-testid="lazy-retry-btn"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2 text-[12px] font-semibold text-white shadow-[0_4px_12px_-2px_rgba(37,99,235,0.35)] hover:bg-[#1D4ED8] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>重试加载</span>
            </button>
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                className="inline-flex items-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2 text-[12px] font-semibold text-[#334155] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>关闭</span>
              </button>
            )}
          </div>
        </div>
      );

      if (variant === 'modal') {
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${label}加载失败`}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/25 p-4"
            onClick={onDismiss}
          >
            <div onClick={(e) => e.stopPropagation()}>{card}</div>
          </div>
        );
      }

      return <div className="flex min-h-[260px] items-center justify-center px-4">{card}</div>;
    }

    return (
      <LazyRetryContext.Provider value={retryCount}>
        {children}
      </LazyRetryContext.Provider>
    );
  }
}

interface LazyBoundaryProps {
  children: ReactNode;
  label?: string;
  resetKey?: string | number | boolean | null;
  variant?: 'inline' | 'modal';
  onDismiss?: () => void;
}

function LazyLoadingFallback({
  label = '模块',
  variant = 'inline',
}: {
  label?: string;
  variant?: 'inline' | 'modal';
}) {
  if (variant === 'modal') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="lazy-loading-fallback"
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/20 p-4"
      >
        <div className="inline-flex items-center gap-2.5 rounded-2xl border border-[#E2E8F0] bg-white/95 px-5 py-3.5 text-[13px] font-medium text-[#334155] shadow-[0_12px_32px_-8px_rgba(15,23,42,0.18)]">
          <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
          <span>正在加载{label}...</span>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="lazy-loading-fallback"
      className="flex min-h-[280px] w-full flex-col items-center justify-center gap-3 py-12 text-[#475569]"
    >
      <div className="inline-flex items-center gap-2.5 rounded-2xl border border-[#E2E8F0] bg-white/90 px-4 py-2.5 text-[13px] font-medium shadow-[0_4px_16px_-4px_rgba(15,23,42,0.08)]">
        <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
        <span>正在加载{label}...</span>
      </div>
    </div>
  );
}

export function LazyBoundary({
  children,
  label = '模块',
  resetKey,
  variant = 'inline',
  onDismiss,
}: LazyBoundaryProps) {
  return (
    <LazyErrorBoundary
      label={label}
      resetKey={resetKey}
      variant={variant}
      onDismiss={onDismiss}
    >
      <Suspense fallback={<LazyLoadingFallback label={label} variant={variant} />}>
        {children}
      </Suspense>
    </LazyErrorBoundary>
  );
}
