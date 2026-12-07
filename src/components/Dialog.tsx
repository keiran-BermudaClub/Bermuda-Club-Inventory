import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/**
 * A pop-up panel. Slides up from the bottom on phones, centred on larger screens.
 * Closes with the ✕ button, the Escape key, or a tap on the dimmed background.
 */
export function Dialog(props: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (props.open && !dialog.open) dialog.showModal();
    if (!props.open && dialog.open) dialog.close();
  }, [props.open]);

  return (
    <dialog
      ref={ref}
      onClose={props.onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
      aria-labelledby="dialog-title"
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-line bg-white p-0 text-ink shadow-xl backdrop:bg-ink/40 max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0"
    >
      {props.open && (
        <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">
          <div className="mb-5 flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 id="dialog-title" className="font-display text-2xl font-semibold leading-tight text-ink">
                {props.title}
              </h2>
              {props.description && <div className="mt-1 text-sm text-ink-muted">{props.description}</div>}
            </div>
            <button
              type="button"
              onClick={props.onClose}
              aria-label="Close"
              className="-mr-2 -mt-1 flex size-10 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:bg-sand-deep hover:text-ink"
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
          {props.children}
        </div>
      )}
    </dialog>
  );
}
