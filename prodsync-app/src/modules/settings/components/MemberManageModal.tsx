import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, Loader2, UserMinus, X } from 'lucide-react'
import { Surface } from '@/components/shared/Surface'
import { cn } from '@/utils'
import type { ProjectRequestedRole, ProjectTeamMember } from '@/types'
import { useScrollLock } from '@/hooks/useScrollLock'
import { BoundedScrollArea } from './SettingsControls'

const ROLE_PERMISSION_SUMMARIES: Record<ProjectRequestedRole, string> = {
  'Executive Producer': 'Full project, budget, approvals & crew control',
  'Line Producer': 'Budget tracking, approvals & department coordination',
  'Production Manager': 'Project settings, schedules, budgets & crew operations',
  'Production Coordinator': 'Transport, accommodation & catering coordination',
  Director: 'Direction & Screenplay control, working timeline & shot lists',
  Writer: 'Screenplay drafts, revisions & scene breakdowns',
  '1st AD': 'Working scene control, transport logistics & scheduling',
  DOP: 'Camera assets, crew, locations, catering & reports',
  '1st AC': 'Camera equipment & crew attendance tracking',
  'Camera Operator': 'Camera operations & crew attendance',
  'Data Wrangler': 'Camera media logs & crew attendance',
  'Art Director': 'Art expenses, props, sets, locations & reports',
  'Art Assistant': 'Art expenses & crew attendance',
  'Transport Captain': 'Fleet, transport logs, locations & reports',
  Driver: 'Vehicle trips, fuel logs & crew attendance',
  Editor: 'Camera media review, locations & reports',
  Colorist: 'Camera media & crew attendance',
  'Costume Supervisor': 'Wardrobe, makeup, locations & reports',
  'Wardrobe Stylist': 'Wardrobe continuity & crew attendance',
  'Actor Coordinator': 'Cast call sheets, accommodation & locations',
  'Junior Artist Coordinator': 'Junior artist call sheets, accommodation & crew',
  'Crew Member': 'Crew attendance & shift tracking',
}

interface MemberManageModalProps {
  member: ProjectTeamMember
  roles: ProjectRequestedRole[]
  busy: boolean
  pendingAction: 'role' | 'remove' | null
  errorMessage: string | null
  onRetry: () => void
  onClose: () => void
  onSave: (role: ProjectRequestedRole) => void
  onRemove: () => void
}

export function MemberManageModal({
  member,
  roles,
  busy,
  pendingAction,
  errorMessage,
  onRetry,
  onClose,
  onSave,
  onRemove,
}: MemberManageModalProps) {
  const [role, setRole] = useState<ProjectRequestedRole>(member.role)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [emailCopied, setEmailCopied] = useState(false)
  const copyTimerRef = useRef<number | null>(null)
  const roleButtonRefs = useRef<Array<HTMLButtonElement | null>>([])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  async function handleCopyEmail() {
    if (!member.email) return
    try {
      await navigator.clipboard.writeText(member.email)
      setEmailCopied(true)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        setEmailCopied(false)
      }, 2000)
    } catch {
      setEmailCopied(false)
    }
  }

  function handleRoleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    if (busy || roles.length === 0) return

    let targetIndex: number | null = null
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      targetIndex = (currentIndex + 1) % roles.length
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      targetIndex = (currentIndex - 1 + roles.length) % roles.length
    } else if (event.key === 'Home') {
      targetIndex = 0
    } else if (event.key === 'End') {
      targetIndex = roles.length - 1
    }

    if (targetIndex === null) return
    event.preventDefault()
    const nextRole = roles[targetIndex]
    setRole(nextRole)
    roleButtonRefs.current[targetIndex]?.focus()
  }

  const isRoleChanged = role !== member.role
  const isSavingRole = busy && pendingAction === 'role'
  const isRemoving = busy && pendingAction === 'remove'
  useScrollLock(true)

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex h-[100dvh] w-screen items-end justify-center px-3 py-4 sm:items-center sm:px-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Manage ${member.name}`}
    >
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-black/65 backdrop-blur-md"
        onClick={() => !busy && onClose()}
      />

      <Surface
        variant="raised"
        padding="none"
        className="relative z-10 flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800"
      >
        {/* Header */}
        <div className="shrink-0 border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-zinc-500 dark:text-zinc-400">
                TEAM
              </p>
              <h2 className="mt-1 truncate text-lg font-semibold tracking-[-0.02em] text-zinc-900 dark:text-white">
                {member.name}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                {member.email && (
                  <>
                    <span className="truncate">{member.email}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyEmail()}
                      aria-label={emailCopied ? 'Email copied' : 'Copy email'}
                      title={emailCopied ? 'Copied' : 'Copy email'}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
                        emailCopied
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:border-emerald-500/30 dark:text-emerald-400'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-500 hover:border-zinc-300 hover:text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200',
                      )}
                    >
                      {emailCopied ? (
                        <>
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      )}
                    </button>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span>{member.role}</span>
              </div>
            </div>

            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              disabled={busy}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-600 transition-colors hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Role Selection Body */}
        {!confirmRemove && (
          <div className="px-5 pt-4 pb-3">
            <p className="mb-2.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500 dark:text-zinc-400">
              ASSIGN ROLE
            </p>
            <BoundedScrollArea viewportClassName="max-h-[280px]">
              <div role="radiogroup" aria-label="Assign role" className="space-y-2 py-0.5">
                {roles.map((option, index) => {
                  const isSelected = role === option
                  return (
                    <button
                      key={option}
                      ref={element => {
                        roleButtonRefs.current[index] = element
                        if (element && option === member.role && !element.dataset.seen) {
                          element.dataset.seen = '1'
                          element.scrollIntoView({ block: 'center' })
                        }
                      }}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      tabIndex={isSelected ? 0 : -1}
                      disabled={busy}
                      onClick={() => setRole(option)}
                      onKeyDown={event => handleRoleKeyDown(event, index)}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed disabled:opacity-65',
                        isSelected
                          ? 'border-brand-500/60 bg-brand-50 dark:border-brand-500/50 dark:bg-brand-500/12'
                          : 'border-zinc-200 bg-zinc-50/70 hover:border-zinc-300 hover:bg-zinc-100/80 dark:border-zinc-800 dark:bg-zinc-900/75 dark:hover:border-zinc-700 dark:hover:bg-zinc-900',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            'text-sm font-semibold',
                            isSelected
                              ? 'text-brand-700 dark:text-brand-400'
                              : 'text-zinc-900 dark:text-zinc-100',
                          )}
                        >
                          {option}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                          {ROLE_PERMISSION_SUMMARIES[option]}
                        </p>
                      </div>
                      {isSelected && (
                        <Check
                          className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  )
                })}
              </div>
            </BoundedScrollArea>
          </div>
        )}

        {/* Inline Error Banner */}
        {errorMessage && (
          <div className="px-5 pb-3">
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-300"
            >
              <span className="min-w-0 flex-1">{errorMessage}</span>
              <button
                type="button"
                disabled={busy}
                onClick={onRetry}
                className="shrink-0 rounded-md border border-red-300 px-2.5 py-1 text-xs font-semibold hover:bg-red-100 disabled:opacity-50 dark:border-red-500/30 dark:hover:bg-red-500/20"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Action Footer */}
        <div className="shrink-0 border-t border-zinc-200 px-5 py-4 dark:border-zinc-800">
          {confirmRemove ? (
            <div className="space-y-3">
              <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                Remove <strong className="font-semibold text-zinc-900 dark:text-white">{member.name}</strong> from this project? They will immediately lose access.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmRemove(false)}
                  className="rounded-lg border border-zinc-200 bg-transparent px-4 py-2.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onRemove}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isRemoving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  <span>{isRemoving ? 'Removing...' : 'Confirm Remove'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div>
              <button
                type="button"
                disabled={busy || !isRoleChanged}
                onClick={() => onSave(role)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-500 px-4 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-brand-fg transition-colors hover:bg-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-400"
              >
                {isSavingRole && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>{isSavingRole ? 'Saving...' : 'Save role'}</span>
              </button>

              <div className="my-3 h-px bg-zinc-200 dark:bg-zinc-800" />

              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmRemove(true)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-transparent px-4 py-2.5 text-xs font-semibold text-red-600 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 disabled:cursor-not-allowed disabled:opacity-50 dark:text-red-400 dark:hover:text-red-300"
              >
                <UserMinus className="h-4 w-4" aria-hidden="true" />
                <span>Remove from project</span>
              </button>
            </div>
          )}
        </div>
      </Surface>
    </div>,
    document.body,
  )
}

