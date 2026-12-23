import { FACTORY_STATIONS, type FactoryStationId } from './factoryPipelineState';

export interface DockShortcutKeyEventLike {
  key: string;
  code?: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  target?: EventTarget | null;
}

export function isEditableEventTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  };
  const tagName = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  if (el.isContentEditable === true) {
    return true;
  }
  if (typeof el.getAttribute === 'function') {
    const attr = el.getAttribute('contenteditable');
    if (attr === '' || attr === 'true' || attr === 'plaintext-only') {
      return true;
    }
  }
  if (typeof el.closest === 'function') {
    if (el.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]')) {
      return true;
    }
  }
  return false;
}

/**
 * WCAG 2.2 SC 2.1.4 guarded dock collapse shortcut:
 * Requires Alt+H without Ctrl/Meta, outside editable elements, and when enabled.
 */
export function shouldToggleDockForKeyEvent(
  event: DockShortcutKeyEventLike,
  shortcutEnabled: boolean
): boolean {
  if (!shortcutEnabled) return false;
  if (!event.altKey || event.ctrlKey || event.metaKey) return false;
  if (isEditableEventTarget(event.target)) return false;
  return event.code === 'KeyH' || event.key === 'h' || event.key === 'H';
}

export function prefersReducedMotionMatch(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function subscribeReducedMotionChange(
  onChange: (matches: boolean) => void
): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
  const handler = (e: MediaQueryListEvent) => {
    onChange(e.matches);
  };
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }
  if (typeof mql.addListener === 'function') {
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }
  return () => {};
}

export function formatVillageSummaryText(params: {
  activePipelinesCount: number;
  activeStationId: FactoryStationId;
  workingStageLabel?: string;
  weatherText: string;
  tempText: string;
}): string {
  const stationMeta = FACTORY_STATIONS[params.activeStationId];
  const stationTitle = stationMeta ? stationMeta.title : params.activeStationId;
  const stageSuffix = params.workingStageLabel ? `（${params.workingStageLabel}）` : '';
  return `自动研发村实时状态：${params.activePipelinesCount} 条流水线运转中，当前活跃工位为 ${stationTitle} ${params.activeStationId}${stageSuffix}，天气 ${params.weatherText} ${params.tempText}。`;
}
