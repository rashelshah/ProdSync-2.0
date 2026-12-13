import { Loader2 } from 'lucide-react'

interface UnsavedChangesBarProps {
  visible: boolean
  isSaving: boolean
  validationError: string | null
  onDiscard: () => void
  onSave: () => void
}

export function UnsavedChangesBar({
  visible,
  isSaving,
  validationError,
  onDiscard,
  onSave,
}: UnsavedChangesBarProps) {
  if (!visible) return null

  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      className="settings-bar-enter sticky bottom-28 z-30 mt-auto md:bottom-24"
    >
      <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white/95 px-4 py-3 shadow-lg shadow-black/5 backdrop-blur-md sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-3.5 dark:border-zinc-800 dark:bg-zinc-900/95 dark:shadow-black/40">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-orange-500" aria-hidden="true" />
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              You have unsaved changes.
            </p>
          </div>
          {validationError && (
            <p className="mt-1 pl-4 text-xs font-medium text-red-600 dark:text-red-400">
              {validationError}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isSaving}
            onClick={onDiscard}
            className="rounded-lg border border-zinc-200 bg-transparent px-4 py-2 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            Discard
          </button>

          <button
            type="button"
            disabled={isSaving || Boolean(validationError)}
            onClick={onSave}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-orange-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

