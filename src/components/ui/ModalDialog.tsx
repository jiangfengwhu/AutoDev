import { useRef, type ReactNode, type RefObject } from 'react';
import * as Dialog from '@radix-ui/react-dialog';

export interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  /** Accessible dialog title rendered inside a visually hidden Dialog.Title. */
  title?: string;
  /** Alias or fallback accessible label when title is not provided. */
  ariaLabel?: string;
  /** Optional accessible description rendered inside a visually hidden Dialog.Description. */
  description?: string;
  /** Optional ref to focus when the dialog opens (wired into Radix onOpenAutoFocus). */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Optional data-testid applied to Dialog.Content. */
  testId?: string;
  /** Z-index Tailwind class applied to both overlay and dialog container (default: 'z-50'). */
  zIndexClassName?: string;
  /** Tailwind classes applied to Dialog.Overlay (backdrop scrim). */
  overlayClassName?: string;
  /** Tailwind classes applied to the fixed flex-centering container around Dialog.Content. */
  containerClassName?: string;
  /** Tailwind classes applied to Dialog.Content (the modal panel). */
  contentClassName?: string;
  children: ReactNode;
}

export function ModalDialog({
  open,
  onClose,
  title,
  ariaLabel,
  description,
  initialFocusRef,
  testId,
  zIndexClassName = 'z-50',
  overlayClassName = 'bg-[#0F172A]/25',
  containerClassName = 'p-4',
  contentClassName = '',
  children,
}: ModalDialogProps) {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const accessibleTitle = title ?? ariaLabel ?? '对话框';
  const describedByProps = description ? {} : { 'aria-describedby': undefined };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className={`fixed inset-0 ${zIndexClassName} ${overlayClassName}`}
        />
        <div
          className={`fixed inset-0 ${zIndexClassName} flex items-center justify-center pointer-events-none ${containerClassName}`}
        >
          <Dialog.Content
            data-testid={testId}
            aria-modal="true"
            {...describedByProps}
            onOpenAutoFocus={(event) => {
              const active = document.activeElement;
              if (
                active instanceof HTMLElement &&
                active !== document.body &&
                !(event.currentTarget instanceof Node && event.currentTarget.contains(active))
              ) {
                previousFocusRef.current = active;
              }
              if (initialFocusRef?.current) {
                event.preventDefault();
                initialFocusRef.current.focus();
              }
            }}
            onCloseAutoFocus={(event) => {
              const target = previousFocusRef.current;
              previousFocusRef.current = null;
              if (target && target.isConnected) {
                event.preventDefault();
                target.focus();
              }
            }}
            className={`pointer-events-auto focus:outline-none ${contentClassName}`}
          >
            <Dialog.Title className="sr-only">{accessibleTitle}</Dialog.Title>
            {description && (
              <Dialog.Description className="sr-only">
                {description}
              </Dialog.Description>
            )}
            {children}
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
