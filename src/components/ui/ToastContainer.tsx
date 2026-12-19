import { useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useApp, type ToastItem } from '../../state/AppContext';

function ToastRow({
  toast,
  onDismiss,
}: {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}) {
  const [actionPending, setActionPending] = useState(false);

  const icon =
    toast.type === 'success' ? (
      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
    ) : toast.type === 'error' ? (
      <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
    ) : (
      <Info className="w-4 h-4 text-sky-500 shrink-0" />
    );

  const handleAction = async () => {
    if (actionPending || !toast.onAction) return;
    setActionPending(true);
    try {
      await toast.onAction();
    } finally {
      onDismiss(toast.id);
    }
  };

  return (
    <div
      role="status"
      className="pointer-events-auto flex items-center gap-2.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white/95 dark:bg-[#18181b]/95 backdrop-blur-md px-3.5 py-2.5 shadow-lg text-xs text-zinc-800 dark:text-zinc-100"
    >
      {icon}
      <span className="flex-1 leading-snug">{toast.message}</span>
      {toast.actionLabel && toast.onAction ? (
        <button
          type="button"
          disabled={actionPending}
          onClick={() => void handleAction()}
          className="shrink-0 rounded-md px-2 py-1 text-[11px] font-medium bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90 disabled:opacity-50 transition-opacity"
        >
          {actionPending ? 'Working…' : toast.actionLabel}
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
        className="shrink-0 rounded p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function ToastContainer() {
  const { toasts, dismissToast } = useApp();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-88 max-w-[calc(100vw-2rem)]"
    >
      {toasts.map((toast) => (
        <ToastRow key={toast.id} toast={toast} onDismiss={dismissToast} />
      ))}
    </div>
  );
}
