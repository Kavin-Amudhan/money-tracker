import React, { createContext, useContext, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: React.ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<ModalProps['size']>, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

interface OpenModalEntry {
  id: string;
  depth: number;
  order: number;
}

const ModalDepthContext = createContext(0);
const openModalStack: OpenModalEntry[] = [];
let modalOrderSeq = 0;

function getTopModalId(): string | null {
  if (openModalStack.length === 0) return null;
  let top = openModalStack[0];
  for (let i = 1; i < openModalStack.length; i++) {
    const candidate = openModalStack[i];
    if (
      candidate.depth > top.depth ||
      (candidate.depth === top.depth && candidate.order > top.order)
    ) {
      top = candidate;
    }
  }
  return top.id;
}

function findInitialFocusTarget(body: HTMLElement | null): HTMLElement | null {
  if (!body) return null;
  return (
    body.querySelector<HTMLElement>('[data-autofocus]:not([disabled])') ??
    body.querySelector<HTMLElement>('[autofocus]:not([disabled])') ??
    body.querySelector<HTMLElement>(
      'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])'
    )
  );
}

export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  size = 'md',
  children,
}: ModalProps) {
  const titleId = useId();
  const modalId = useId();
  const depth = useContext(ModalDepthContext);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    if (!openModalStack.some((entry) => entry.id === modalId)) {
      openModalStack.push({ id: modalId, depth, order: ++modalOrderSeq });
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const timer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      if (panel.contains(document.activeElement)) return;

      const target = findInitialFocusTarget(bodyRef.current);
      if (target) {
        target.focus();
      } else {
        panel.focus();
      }
    }, 10);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (getTopModalId() !== modalId) return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown, true);
      const idx = openModalStack.findIndex((entry) => entry.id === modalId);
      if (idx !== -1) {
        openModalStack.splice(idx, 1);
      }
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [isOpen, modalId, depth]);

  if (!isOpen) return null;

  return createPortal(
    <ModalDepthContext.Provider value={depth + 1}>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            onCloseRef.current();
          }
        }}
      >
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className={`w-full ${SIZE_CLASSES[size]} bg-white dark:bg-[#111114] border border-zinc-200 dark:border-[#27272a] rounded-xl shadow-2xl text-zinc-900 dark:text-zinc-100 flex flex-col max-h-[calc(100vh-2rem)] outline-none`}
        >
          <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-zinc-200 dark:border-[#27272a] shrink-0">
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 truncate"
              >
                {title}
              </h2>
              {subtitle ? (
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  {subtitle}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onCloseRef.current()}
              aria-label="Close modal"
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition-colors"
            >
              <kbd className="hidden sm:inline-block rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-1 py-0.5 text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
                ESC
              </kbd>
              <X className="w-4 h-4" />
            </button>
          </div>

          <div ref={bodyRef} className="px-5 py-4 overflow-y-auto">
            {children}
          </div>
        </div>
      </div>
    </ModalDepthContext.Provider>,
    document.body
  );
}
