import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, X } from 'lucide-react'
import { useScrollLock } from '@/hooks/useScrollLock'
import { FORM_BTN_DANGER, FORM_BTN_PRIMARY, FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { cn } from '@/utils'

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return []
  const selector =
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
  )
}

function useModalAccessibility(
  open: boolean,
  isSubmitting: boolean,
  containerRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
) {
  useScrollLock(open)

  useEffect(() => {
    if (!open || typeof document === 'undefined') {
      return undefined
    }

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const container = containerRef.current

    const focusTimer = window.setTimeout(() => {
      if (!container) return
      const focusable = getFocusableElements(container)
      if (focusable.length > 0) {
        focusable[0]?.focus()
      } else {
        container.focus()
      }
    }, 10)

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!isSubmitting) {
          event.preventDefault()
          onClose()
        }
        return
      }

      if (event.key === 'Tab' && container) {
        const focusable = getFocusableElements(container)
        if (focusable.length === 0) {
          event.preventDefault()
          container.focus()
          return
        }

        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        const active = document.activeElement

        if (event.shiftKey) {
          if (active === first || !container.contains(active)) {
            event.preventDefault()
            last?.focus()
          }
        } else if (active === last || !container.contains(active)) {
          event.preventDefault()
          first?.focus()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(focusTimer)
      window.removeEventListener('keydown', handleKeyDown)
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus()
      }
    }
  }, [containerRef, isSubmitting, onClose, open])
}

export function FormField({
  label,
  required,
  hint,
  error,
  children,
  className,
}: {
  label: string
  required?: boolean
  hint?: string
  error?: string | null
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col', className)}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-zinc-700 dark:text-neutral-300">
          {label}
          {required ? (
            <span className="ml-0.5 text-orange-500" aria-hidden="true">
              *
            </span>
          ) : null}
        </span>
        {hint ? (
          <span className="text-[11px] text-zinc-400 dark:text-neutral-500">{hint}</span>
        ) : null}
      </div>
      {children}
      {error ? (
        <p className="mt-1 text-[11.5px] font-medium text-red-500 dark:text-red-400">{error}</p>
      ) : null}
    </div>
  )
}

export function AppModal({
  open,
  onClose,
  title,
  kicker,
  subtitle,
  children,
  footer,
  maxWidthClassName = 'max-w-lg',
  isSubmitting = false,
  disableBackdropClose = false,
  ariaLabel,
}: {
  open: boolean
  onClose: () => void
  title: string
  kicker?: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  maxWidthClassName?: string
  isSubmitting?: boolean
  disableBackdropClose?: boolean
  ariaLabel?: string
}) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement | null>(null)
  useModalAccessibility(open, isSubmitting, panelRef, onClose)

  if (!open || typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex h-[100dvh] w-screen items-center justify-center bg-black/65 px-4 py-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby={ariaLabel ? undefined : titleId}
      aria-label={ariaLabel}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting && !disableBackdropClose) {
          onClose()
        }
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={cn(
          'relative flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl outline-none dark:border-white/[0.1] dark:bg-[#0d0d10]',
          maxWidthClassName,
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-zinc-200/80 px-5 py-4 dark:border-white/[0.08]">
          <div className="min-w-0">
            {kicker ? (
              <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-zinc-500 dark:text-neutral-400">
                {kicker}
              </p>
            ) : null}
            <h2
              id={titleId}
              className={cn(
                'truncate text-[16px] font-semibold tracking-tight text-zinc-900 dark:text-neutral-100',
                kicker ? 'mt-0.5' : '',
              )}
            >
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-neutral-400">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-900 disabled:pointer-events-none disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-100"
          >
            <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 settings-scrollbar">{children}</div>

        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-zinc-200/80 bg-zinc-50/60 px-5 py-3.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

export function AppDrawer({
  open,
  onClose,
  title,
  kicker,
  subtitle,
  children,
  footer,
  maxWidthClassName = 'max-w-xl',
  isSubmitting = false,
  disableBackdropClose = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  kicker?: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  maxWidthClassName?: string
  isSubmitting?: boolean
  disableBackdropClose?: boolean
}) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement | null>(null)
  useModalAccessibility(open, isSubmitting, panelRef, onClose)

  if (!open || typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex h-[100dvh] w-screen justify-end bg-black/65 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting && !disableBackdropClose) {
          onClose()
        }
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={cn(
          'relative flex h-[100dvh] w-full flex-col overflow-hidden border-l border-zinc-200 bg-white shadow-2xl outline-none dark:border-white/[0.1] dark:bg-[#0d0d10]',
          maxWidthClassName,
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-zinc-200/80 px-5 py-4 dark:border-white/[0.08]">
          <div className="min-w-0">
            {kicker ? (
              <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-zinc-500 dark:text-neutral-400">
                {kicker}
              </p>
            ) : null}
            <h2
              id={titleId}
              className={cn(
                'truncate text-[16px] font-semibold tracking-tight text-zinc-900 dark:text-neutral-100',
                kicker ? 'mt-0.5' : '',
              )}
            >
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-neutral-400">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close drawer"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-900 disabled:pointer-events-none disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-100"
          >
            <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 settings-scrollbar">{children}</div>

        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-zinc-200/80 bg-zinc-50/60 px-5 py-3.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmAppModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  tone = 'danger',
  isSubmitting = false,
  errorMessage,
  onClose,
  onConfirm,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  tone?: 'primary' | 'danger'
  isSubmitting?: boolean
  errorMessage?: string | null
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="Confirmation"
      title={title}
      maxWidthClassName="max-w-md"
      isSubmitting={isSubmitting}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className={FORM_BTN_SECONDARY}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className={tone === 'danger' ? FORM_BTN_DANGER : FORM_BTN_PRIMARY}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            <span>{isSubmitting ? 'Working...' : confirmLabel}</span>
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-[13.5px] leading-relaxed text-zinc-600 dark:text-neutral-300">{message}</p>
        {errorMessage ? (
          <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
            {errorMessage}
          </div>
        ) : null}
      </div>
    </AppModal>
  )
}
