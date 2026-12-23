import {
  createContext,
  useContext,
  useId,
  useMemo,
  useRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

interface TabsContextValue {
  value: string;
  onValueChange: (value: string) => void;
  getTabId: (tabValue: string) => string;
  getPanelId: (tabValue: string) => string;
}

const TabsContext = createContext<TabsContextValue | null>(null);

function useTabsContext(componentName: string): TabsContextValue {
  const ctx = useContext(TabsContext);
  if (!ctx) {
    throw new Error(`${componentName} must be used within a <Tabs> component.`);
  }
  return ctx;
}

export interface TabsProps<T extends string = string> {
  value: T;
  onValueChange: (value: T) => void;
  idPrefix?: string;
  className?: string;
  children: ReactNode;
}

export function Tabs<T extends string = string>({
  value,
  onValueChange,
  idPrefix,
  className,
  children,
}: TabsProps<T>) {
  const generatedId = useId();
  const baseId = idPrefix ?? generatedId;

  const ctx = useMemo<TabsContextValue>(
    () => ({
      value,
      onValueChange: (next) => onValueChange(next as T),
      getTabId: (tabValue) => `${baseId}-tab-${tabValue}`,
      getPanelId: (tabValue) => `${baseId}-panel-${tabValue}`,
    }),
    [baseId, onValueChange, value]
  );

  return (
    <TabsContext.Provider value={ctx}>
      {className ? <div className={className}>{children}</div> : children}
    </TabsContext.Provider>
  );
}

export interface TabListProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'role'> {
  children: ReactNode;
}

export function TabList({
  children,
  onKeyDown,
  ...rest
}: TabListProps) {
  const { onValueChange } = useTabsContext('TabList');
  const listRef = useRef<HTMLDivElement | null>(null);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;

    const listEl = listRef.current;
    if (!listEl) return;

    const tabs = Array.from(
      listEl.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]:not([disabled]):not([aria-disabled="true"])'
      )
    );
    if (tabs.length === 0) return;

    const currentIndex = tabs.indexOf(
      document.activeElement as HTMLButtonElement
    );
    if (currentIndex === -1) return;

    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = tabs.length - 1;
    }

    if (nextIndex === null) return;

    e.preventDefault();
    const nextTab = tabs[nextIndex];
    nextTab.focus();
    const nextValue = nextTab.dataset.tabValue;
    if (nextValue !== undefined) {
      onValueChange(nextValue);
    }
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-orientation="horizontal"
      onKeyDown={handleKeyDown}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface TabProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    'role' | 'aria-selected' | 'aria-controls' | 'tabIndex' | 'value'
  > {
  value: string;
  children: ReactNode;
}

export function Tab({
  value,
  children,
  onClick,
  type = 'button',
  ...rest
}: TabProps) {
  const { value: activeValue, onValueChange, getTabId, getPanelId } =
    useTabsContext('Tab');
  const selected = activeValue === value;

  return (
    <button
      type={type}
      role="tab"
      id={getTabId(value)}
      data-tab-value={value}
      aria-selected={selected}
      aria-controls={getPanelId(value)}
      tabIndex={selected ? 0 : -1}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) {
          onValueChange(value);
        }
      }}
      {...rest}
    >
      {children}
    </button>
  );
}

export interface TabPanelProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'role' | 'aria-labelledby'> {
  value: string;
  keepMounted?: boolean;
  children: ReactNode;
}

export function TabPanel({
  value,
  keepMounted = false,
  children,
  tabIndex = 0,
  ...rest
}: TabPanelProps) {
  const { value: activeValue, getTabId, getPanelId } =
    useTabsContext('TabPanel');
  const active = activeValue === value;

  if (!active && !keepMounted) {
    return null;
  }

  return (
    <div
      role="tabpanel"
      id={getPanelId(value)}
      aria-labelledby={getTabId(value)}
      tabIndex={tabIndex}
      hidden={!active}
      {...rest}
    >
      {children}
    </div>
  );
}
