import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotionConfig } from 'motion/react'
import { Loader2, X } from 'lucide-react'
import { isModalOpen, useScrollLock } from '@/hooks/useScrollLock'
import { FORM_BTN_DANGER, FORM_BTN_PRIMARY, FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { backdropTransition, drawerPanelVariants, modalPanelVariants, MOTION_DURATIONS, PRODSYNC_EASE } from '@/lib/motion'
import { cn } from '@/utils'

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return []
  const selector =
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useModalAccessibility(
  open: boolean,
  isSubmitting: boolean,
  containerRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
  /** Sits next to the page instead of over it, so the page keeps its scrolling, its keyboard and its focus. */
  beside = false,
) {
  useScrollLock(open && !beside)

  const onCloseRef = useRef(onClose)
  const isSubmittingRef = useRef(isSubmitting)

  useEffect(() => {
    onCloseRef.current = onClose
    isSubmittingRef.current = isSubmitting
  }, [onClose, isSubmitting])

  useEffect(() => {
    if (!open || typeof document === 'undefined') {
      return undefined
    }

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const container = containerRef.current

    const focusTimer = window.setTimeout(() => {
      if (!container) return
      const focusable = getFocusableElements(container)
      const preferred = focusable.find(element => element.dataset.autofocus !== undefined) ?? focusable[0]
      if (preferred) {
        preferred.focus()
      } else {
        container.focus()
      }
    }, 10)

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Esc belongs to a menu or dialog first, and then to the panel on top.
        if (beside && (event.defaultPrevented || isModalOpen() || container?.parentElement !== Array.from(document.querySelectorAll('[data-side-panel]')).pop())) return
        if (!isSubmittingRef.current) {
          event.preventDefault()
          onCloseRef.current()
        }
        return
      }

      if (event.key === 'Tab' && container && !beside) {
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
      // Whoever has already moved on to something on the page stays there.
      const active = document.activeElement
      if (beside && active !== document.body && !container?.contains(active)) return
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus({ preventScroll: beside })
      }
    }
  }, [beside, containerRef, open])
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
        <span className="text-xs font-medium text-[color:var(--app-text-secondary)]">
          {label}
          {required ? (
            <span className="ml-0.5 text-[color:var(--app-accent)]" aria-hidden="true">
              *
            </span>
          ) : null}
        </span>
        {hint ? (
          <span className="text-[11px] text-[color:var(--app-muted)]">{hint}</span>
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
  panelClassName,
  bodyClassName,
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
  panelClassName?: string
  bodyClassName?: string
  isSubmitting?: boolean
  disableBackdropClose?: boolean
  ariaLabel?: string
}) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement | null>(null)
  useModalAccessibility(open, isSubmitting, panelRef, onClose)

  if (typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div
          key="app-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, pointerEvents: 'none' }}
          transition={backdropTransition}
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
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            variants={modalPanelVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onAnimationComplete={() => {
              if (open && typeof window !== 'undefined') {
                window.dispatchEvent(new Event('resize'))
              }
            }}
            className={cn(
              'relative flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] shadow-2xl outline-none',
              maxWidthClassName,
              panelClassName,
            )}
          >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[color:var(--app-border)] px-5 py-4">
          <div className="min-w-0">
            {kicker ? (
              <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                {kicker}
              </p>
            ) : null}
            <h2
              id={titleId}
              className={cn(
                'truncate text-[16px] font-semibold tracking-tight text-[color:var(--app-text)]',
                kicker ? 'mt-0.5' : '',
              )}
            >
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-[12.5px] text-[color:var(--app-muted)]">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[color:var(--app-muted)] transition-colors hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)] disabled:pointer-events-none disabled:opacity-40"
          >
            <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div
          className={cn(
            'min-h-0 flex-1 overflow-y-auto px-5 py-4 settings-scrollbar',
            bodyClassName,
          )}
        >
          {children}
        </div>

        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-5 py-3.5">
            {footer}
          </div>
        ) : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  )
}

const WIDE = '(min-width: 768px)'
const watchWide = (changed: () => void) => {
  const media = window.matchMedia(WIDE)
  media.addEventListener('change', changed)
  return () => media.removeEventListener('change', changed)
}

/** Slides a panel out the way it came in, however it was closed. Most panels are taken off the page in the same moment they close,
 *  so the finished element is put back, just to be seen leaving. */
function useSlideOut(open: boolean, panelRef: React.RefObject<HTMLDivElement | null>) {
  const reducedMotion = useReducedMotionConfig()
  useLayoutEffect(() => {
    const panel = panelRef.current
    const shell = panel?.parentElement
    if (!open || !panel || !shell || reducedMotion) return undefined
    // Taking an element off the page resets its scrolling, sometimes before the clean-up below runs.
    const scrolled = new Map<Element, number>()
    const remember = (event: Event) => { if (event.target instanceof Element) scrolled.set(event.target, event.target.scrollTop) }
    panel.addEventListener('scroll', remember, { capture: true, passive: true })
    return () => {
      panel.removeEventListener('scroll', remember, { capture: true })
      queueMicrotask(() => {
        if (shell.isConnected || document.querySelector('[data-side-panel]')) return
        shell.removeAttribute('data-side-panel')
        shell.inert = true
        document.body.append(shell)
        for (const [element, top] of scrolled) element.scrollTop = top
        const leaving = panel.animate({ transform: 'translateX(100%)', opacity: 0.94 }, { duration: MOTION_DURATIONS.drawer * 1000, easing: `cubic-bezier(${PRODSYNC_EASE.join()})`, fill: 'forwards' })
        leaving.onfinish = leaving.oncancel = () => shell.remove()
      })
    }
  }, [open, panelRef, reducedMotion])
}

/** A side panel. It lies over the edge of the page, which stays put, visible and usable. On phones it fills the screen.
 *  Someone can open another item while it is open, so give it a key per item when it holds a form. */
export function AppDrawer({
  open,
  onClose,
  title,
  kicker,
  subtitle,
  headerMeta,
  children,
  footer,
  isSubmitting = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  kicker?: string
  subtitle?: string
  headerMeta?: ReactNode
  children: ReactNode
  footer?: ReactNode
  isSubmitting?: boolean
}) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const beside = useSyncExternalStore(watchWide, () => window.matchMedia(WIDE).matches, () => true)
  // Going from one item to the next swaps the content, without sliding in again.
  const [replaces] = useState(() => typeof document !== 'undefined' && document.querySelector('[data-side-panel]') !== null)
  useSlideOut(open, panelRef)
  useModalAccessibility(open, isSubmitting, panelRef, onClose, beside)

  if (typeof document === 'undefined') {
    return null
  }

  return createPortal(
    open ? (
        <motion.div
          initial={replaces ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={backdropTransition}
          className={beside ? 'fixed inset-y-0 right-0 z-50 w-[clamp(26rem,30vw,36rem)]' : 'fixed inset-0 z-[100] h-[100dvh] w-screen'}
          data-side-panel
          role="dialog"
          aria-modal={beside ? undefined : true}
          aria-labelledby={titleId}
        >
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            variants={drawerPanelVariants}
            initial={replaces ? false : 'hidden'}
            animate="visible"
            className="relative flex h-[100dvh] w-full flex-col overflow-hidden border-l border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] shadow-2xl outline-none"
          >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[color:var(--app-border)] px-5 py-4">
          <div className="min-w-0">
            {kicker ? (
              <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                {kicker}
              </p>
            ) : null}
            <h2
              id={titleId}
              className={cn(
                'truncate text-[16px] font-semibold tracking-tight text-[color:var(--app-text)]',
                kicker ? 'mt-0.5' : '',
              )}
            >
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-[12.5px] text-[color:var(--app-muted)]">{subtitle}</p>
            ) : null}
            {headerMeta ? (
              <div className="mt-2.5 flex flex-wrap items-center gap-2">{headerMeta}</div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close drawer"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[color:var(--app-muted)] transition-colors hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)] disabled:pointer-events-none disabled:opacity-40"
          >
            <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 settings-scrollbar">{children}</div>

        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-5 py-3.5">
            {footer}
          </div>
        ) : null}
          </motion.div>
        </motion.div>
    ) : null,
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
        <p className="text-[13.5px] leading-relaxed text-[color:var(--app-text-secondary)]">
          {message}
        </p>
        {errorMessage ? (
          <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
            {errorMessage}
          </div>
        ) : null}
      </div>
    </AppModal>
  )
}
