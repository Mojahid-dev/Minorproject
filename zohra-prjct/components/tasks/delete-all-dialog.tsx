"use client";

import { Loader2, Trash2 } from "lucide-react";

import { focusRing, secondaryButton } from "@/components/dashboard/shared";
import { Modal } from "@/components/resources/modal";
import { cn } from "@/lib/utils";

export function DeleteAllTasksDialog({
  count,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  count: number;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal labelledBy="delete-all-tasks-title" onClose={busy ? () => undefined : onCancel} className="max-w-md">
      <span aria-hidden="true" className="mb-4 grid size-11 place-items-center rounded-2xl bg-red-500/15 text-red-600 dark:text-red-400">
        <Trash2 size={20} />
      </span>
      <h2 id="delete-all-tasks-title" className="text-lg font-semibold tracking-tight">
        Delete all {count} {count === 1 ? "task" : "tasks"}?
      </h2>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        Every task, open and done, will be permanently removed. Your study time stays in your stats, and
        saved study plans can add their days again. This can&apos;t be undone.
      </p>
      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} disabled={busy} className={cn(secondaryButton, "disabled:opacity-50")}>
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={cn(
            "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-red-50 motion-safe:transition-colors hover:bg-red-500 disabled:opacity-60",
            focusRing,
          )}
        >
          {busy && <Loader2 size={16} aria-hidden="true" className="motion-safe:animate-spin" />}
          {busy ? "Deleting…" : "Delete all tasks"}
        </button>
      </div>
    </Modal>
  );
}
