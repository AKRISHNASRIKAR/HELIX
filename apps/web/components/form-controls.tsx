'use client';

import { useFormStatus } from 'react-dom';
import { useRef, type ReactNode } from 'react';
import type { FormState } from '../lib/actions/form-state';
import { Notice, buttonClass, type ButtonVariant } from './ui';

/** Submit button that disables itself and swaps its label while pending. */
export function SubmitButton({
  children,
  pendingLabel,
  variant = 'primary',
  size = 'md',
  className = '',
  confirmMessage,
}: {
  children: ReactNode;
  pendingLabel?: string;
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  className?: string;
  /** Ask for confirmation before submitting (destructive actions), in an in-app dialog. */
  confirmMessage?: string;
}) {
  const { pending } = useFormStatus();
  const dialog = useRef<HTMLDialogElement>(null);
  const label = pending ? (
    <>
      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent opacity-80" aria-hidden />
      {pendingLabel ?? 'Working...'}
    </>
  ) : (
    children
  );

  if (!confirmMessage) {
    return (
      <button type="submit" disabled={pending} aria-disabled={pending} className={`${buttonClass(variant, size)} ${className}`}>
        {label}
      </button>
    );
  }

  // The dialog sits inside the same <form>, so its button submits that form.
  return (
    <>
      <button
        type="button"
        disabled={pending}
        aria-disabled={pending}
        aria-haspopup="dialog"
        className={`${buttonClass(variant, size)} ${className}`}
        onClick={() => dialog.current?.showModal()}
      >
        {label}
      </button>
      <dialog
        ref={dialog}
        aria-label={confirmMessage}
        className="m-auto w-[min(92vw,26rem)] rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] p-0 text-[var(--text-primary)] shadow-[var(--shadow-lg)] backdrop:bg-black/50 backdrop:backdrop-blur-sm"
        onClick={(e) => {
          // A click on the backdrop (the dialog element itself) closes it.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="flex items-start gap-3 p-5">
          <p className="flex-1 text-sm leading-relaxed">{confirmMessage}</p>
          <button
            type="button"
            aria-label="Close"
            className="-mr-1 -mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]"
            onClick={() => dialog.current?.close()}
          >
            <span aria-hidden>✕</span>
          </button>
        </div>
        <div className="flex justify-end border-t border-[var(--border)] px-5 py-3">
          <button type="submit" className={buttonClass(variant, size)} onClick={() => dialog.current?.close()}>
            {children}
          </button>
        </div>
      </dialog>
    </>
  );
}

/** Renders a server action's error / success message. */
export function FormMessage({ state }: { state: FormState }) {
  if (state.error) return <Notice tone="error">{state.error}</Notice>;
  if (state.success) return <Notice tone="success">{state.success}</Notice>;
  return null;
}
