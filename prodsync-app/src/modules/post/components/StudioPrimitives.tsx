import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronDown, Copy, ExternalLink, HelpCircle, Info, Play, Search, X } from 'lucide-react'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { useTheme } from '@/components/theme/ThemeProvider'
import { showSuccess } from '@/lib/toast'
import { popoverPanelVariants, PRODSYNC_EASE, vizTransition } from '@/lib/motion'
import {
  compactRoleBadge,
  formatCompactCurrency,
  formatExactCurrency,
  formatExactTimestamp,
  formatRelativeTime,
  formatTargetDate,
  isDateOverdue,
  rowOpens,
  STUDIO_JARGON,
  type JargonKey,
} from '@/modules/post/studioHelpers'
import type { ProjectCurrency } from '@/types'
import { cn } from '@/utils'

export function RolePill({ title, external }: { title: string; external?: boolean }) {
  const { short, detail } = compactRoleBadge(title, external)
  return (
    <AppTooltip content={detail} side="bottom">
      <span className="inline-flex cursor-help items-center gap-1 rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)] px-2.5 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)]">
        {short}
      </span>
    </AppTooltip>
  )
}

export function JargonTerm({
  term,
  label,
  showIcon = false,
  iconOnly = false,
  className,
}: {
  term: JargonKey
  label?: string
  showIcon?: boolean
  iconOnly?: boolean
  className?: string
}) {
  if (iconOnly) {
    return (
      <span className={cn('inline-flex items-center gap-1.5', className)}>
        <span>{label ?? term}</span>
        <AppTooltip content={STUDIO_JARGON[term]} side="top">
          <button
            type="button"
            aria-label={`About ${label ?? term}`}
            className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full text-[color:var(--app-muted)] transition-colors hover:text-[color:var(--app-text)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[color:var(--app-accent)]"
          >
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </AppTooltip>
      </span>
    )
  }

  return (
    <AppTooltip content={STUDIO_JARGON[term]} side="top">
      <span
        tabIndex={0}
        className={cn(
          'inline-flex cursor-help items-center gap-1 underline decoration-dotted decoration-[color:var(--app-muted)]/60 underline-offset-4 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[color:var(--app-accent)]',
          className,
        )}
      >
        <span>{label ?? term}</span>
        {showIcon ? <HelpCircle className="h-3 w-3 shrink-0 text-[color:var(--app-muted)]" aria-hidden="true" /> : null}
      </span>
    </AppTooltip>
  )
}

export function QuietChip({ label, className }: { label: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md bg-[color:var(--app-surface-muted)]/80 px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-muted)]',
        className,
      )}
    >
      {label}
    </span>
  )
}

export function ItemCodeBadge({ code, className }: { code: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-md border border-[color:var(--app-hairline)] bg-[color:var(--app-surface-recessed)] px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums tracking-tight text-[color:var(--app-text-secondary)]',
        className,
      )}
    >
      {code}
    </span>
  )
}

export function VersionPill({ version, className }: { version: number; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-[color:var(--app-text-secondary)]',
        className,
      )}
    >
      {version > 0 ? `v${version}` : 'v0'}
    </span>
  )
}

export function CompactMoney({
  amount,
  currency,
  className,
}: {
  amount: number
  currency?: ProjectCurrency
  className?: string
}) {
  const exact = formatExactCurrency(amount, currency)
  const compact = formatCompactCurrency(amount, currency)
  if (compact === exact) {
    return <span className={cn('tabular-nums', className)}>{exact}</span>
  }
  return (
    <AppTooltip content={exact}>
      <span tabIndex={0} className={cn('cursor-help tabular-nums', className)}>
        {compact}
      </span>
    </AppTooltip>
  )
}

export function RelativeTimestamp({ value, className }: { value: string | null | undefined; className?: string }) {
  const rel = formatRelativeTime(value)
  const exact = formatExactTimestamp(value)
  if (!rel) return <QuietChip label="Pending" />
  return (
    <AppTooltip content={exact}>
      <time dateTime={value ?? undefined} className={cn('cursor-help tabular-nums', className)}>
        {rel}
      </time>
    </AppTooltip>
  )
}

export function TargetDateText({
  date,
  done = false,
  showDoneCheck = false,
  suppressOverdue = false,
  roseWhenOverdue = true,
  emptyLabel = 'No target',
  className,
}: {
  date: string | null | undefined
  done?: boolean
  showDoneCheck?: boolean
  suppressOverdue?: boolean
  roseWhenOverdue?: boolean
  emptyLabel?: string
  className?: string
}) {
  if (!date) return <QuietChip label={emptyLabel} />
  const formatted = formatTargetDate(date)
  const overdue = isDateOverdue(date, done)
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums', className)}>
      {done && showDoneCheck ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" strokeWidth={2.2} aria-hidden="true" />
      ) : null}
      <span className={overdue && roseWhenOverdue ? 'font-medium text-rose-600 dark:text-rose-400' : undefined}>{formatted}</span>
      {overdue && !suppressOverdue ? (
        <span className="inline-flex items-center rounded-full bg-rose-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 ring-1 ring-inset ring-rose-500/25 dark:text-rose-300">
          Overdue
        </span>
      ) : null}
    </span>
  )
}

export function ChecksumChip({
  checksum,
  algorithm,
  className,
}: {
  checksum: string
  algorithm?: string
  className?: string
}) {
  const { reducedMotion } = useTheme()
  const [copied, setCopied] = useState(false)
  const trimmed = checksum.trim()
  const truncated = trimmed.length > 16 ? `${trimmed.slice(0, 8)}...${trimmed.slice(-6)}` : trimmed

  const handleCopy = async (event: React.MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    try {
      await navigator.clipboard.writeText(trimmed)
      setCopied(true)
      showSuccess('Checksum copied.')
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <AppTooltip content={algorithm ? `${algorithm.toUpperCase()}: ${trimmed}` : trimmed}>
      <button
        type="button"
        onClick={handleCopy}
        aria-label="Copy full checksum"
        className={cn(
          'inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-[color:var(--app-text-secondary)] transition-colors duration-150 hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)]',
          !reducedMotion && 'active:scale-[0.98]',
          className,
        )}
      >
        {algorithm ? <span className="font-sans text-[10px] font-semibold uppercase tracking-wider text-[color:var(--app-muted)]">{algorithm}</span> : null}
        <span>{truncated}</span>
        {copied ? <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" /> : <Copy className="h-3 w-3 text-[color:var(--app-muted)]" aria-hidden="true" />}
      </button>
    </AppTooltip>
  )
}

export function DebouncedSearchInput({
  placeholder = 'Search...',
  onSearch,
  delayMs = 300,
  className,
}: {
  placeholder?: string
  onSearch: (query: string) => void
  delayMs?: number
  className?: string
}) {
  const [text, setText] = useState('')
  const latestOnSearch = useRef(onSearch)
  const inputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    latestOnSearch.current = onSearch
  })

  useEffect(() => {
    const trimmed = text.trim()
    const timer = window.setTimeout(() => latestOnSearch.current(trimmed), delayMs)
    return () => window.clearTimeout(timer)
  }, [delayMs, text])

  const clear = () => {
    setText('')
    latestOnSearch.current('')
    inputRef.current?.focus()
  }

  return (
    <div className={cn('relative w-full sm:w-60', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]" aria-hidden="true" />
      <input
        ref={inputRef}
        type="text"
        aria-label={placeholder}
        placeholder={placeholder}
        maxLength={80}
        value={text}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Escape' && text) {
            event.preventDefault()
            event.stopPropagation()
            clear()
          }
        }}
        className="h-9 w-full rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] pl-8 pr-8 text-[13px] text-[color:var(--app-text)] placeholder:text-[color:var(--app-muted)] transition-colors duration-150 focus:border-[color:var(--app-border-strong)] focus:outline-none focus:ring-1 focus:ring-[color:var(--app-accent)]"
      />
      {text ? (
        <button
          type="button"
          onClick={clear}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[color:var(--app-muted)] transition-colors hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

export function ReadinessRing({
  percent,
  size = 40,
  strokeWidth = 4,
  className,
}: {
  percent: number
  size?: number
  strokeWidth?: number
  className?: string
}) {
  const { reducedMotion } = useTheme()
  const clamped = Math.max(0, Math.min(100, percent))
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const targetOffset = circumference - (clamped / 100) * circumference

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={cn('-rotate-90 shrink-0', className)}
      aria-hidden="true"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        className="text-zinc-200 dark:text-zinc-700/80"
      />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        initial={reducedMotion ? { strokeDashoffset: targetOffset } : { strokeDashoffset: circumference }}
        animate={{ strokeDashoffset: targetOffset }}
        transition={vizTransition(reducedMotion)}
        className={clamped >= 100 ? 'text-emerald-500' : 'text-zinc-900 dark:text-zinc-100'}
      />
    </svg>
  )
}

export interface HealthSegment {
  id: string
  label: string
  count: number
  tone: 'approved' | 'review' | 'changes' | 'remaining'
}

const SEGMENT_CLASSES: Record<HealthSegment['tone'], string> = {
  approved: 'bg-emerald-500',
  review: 'bg-amber-400 dark:bg-amber-400/90',
  changes: 'bg-rose-500',
  remaining: 'bg-[color:var(--app-surface-muted)]',
}

export function SegmentedHealthBar({
  segments,
  total,
  heightClass = 'h-1.5',
}: {
  segments: HealthSegment[]
  total: number
  heightClass?: string
}) {
  const { reducedMotion } = useTheme()
  const denom = Math.max(total, 1)

  return (
    <div
      className={cn('flex w-full overflow-hidden rounded-full bg-[color:var(--app-hairline)]', heightClass)}
      aria-hidden="true"
    >
      {segments.map(seg => {
        if (seg.count <= 0) return null
        const pct = (seg.count / denom) * 100
        return (
          <motion.div
            key={seg.id}
            initial={reducedMotion ? { width: `${pct}%` } : { width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={vizTransition(reducedMotion)}
            className={cn('h-full shrink-0', SEGMENT_CLASSES[seg.tone])}
          />
        )
      })}
    </div>
  )
}

export function AnimatedProgressBar({
  percent,
  tone = 'accent',
  heightClass = 'h-[3px]',
  className,
}: {
  percent: number
  tone?: 'accent' | 'emerald' | 'amber' | 'rose'
  heightClass?: string
  className?: string
}) {
  const { reducedMotion } = useTheme()
  const clamped = Math.max(0, Math.min(100, percent))
  const fillClass =
    tone === 'emerald'
      ? 'bg-emerald-500'
      : tone === 'amber'
        ? 'bg-amber-500'
        : tone === 'rose'
          ? 'bg-rose-500'
          : 'bg-[color:var(--app-accent)]'

  return (
    <div
      className={cn('w-full overflow-hidden rounded-full bg-[color:var(--app-hairline)]', heightClass, className)}
      aria-hidden="true"
    >
      <motion.div
        initial={reducedMotion ? { width: `${clamped}%` } : { width: 0 }}
        animate={{ width: `${clamped}%` }}
        transition={vizTransition(reducedMotion)}
        className={cn('h-full rounded-full', fillClass)}
      />
    </div>
  )
}

export function ScreenerChip({
  code,
  version,
  at,
  link,
  approved,
  onCopied,
}: {
  code: string
  version: number
  at: string
  link: string
  approved: boolean
  onCopied?: () => void
}) {
  const { reducedMotion } = useTheme()
  const [copied, setCopied] = useState(false)

  const handleCopy = async (event: React.MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      onCopied?.()
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <div
      className={cn(
        'group inline-flex items-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[12px] transition-all duration-150 ease-out hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-hover)]',
      )}
    >
      <AppTooltip content={`Open ${code} v${version} (${formatExactTimestamp(at)})`}>
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            'inline-flex cursor-pointer items-center gap-1.5 py-1 pl-2.5 pr-2 font-medium text-[color:var(--app-text)]',
            !reducedMotion && 'active:scale-[0.98]',
          )}
        >
          <span
            className={cn(
              'inline-flex h-4 w-4 items-center justify-center rounded-full',
              approved
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent)]',
            )}
          >
            <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
          </span>
          <span className="font-mono text-[11.5px] font-semibold">{code}</span>
          <span className="text-[color:var(--app-muted)]">·</span>
          <span className="tabular-nums text-[color:var(--app-text-secondary)]">v{version}</span>
          <span className="text-[color:var(--app-muted)]">·</span>
          <span className="tabular-nums text-[color:var(--app-muted)]">{formatTargetDate(at)}</span>
          <ExternalLink className="h-3 w-3 text-[color:var(--app-muted)] opacity-70 transition-opacity group-hover:opacity-100" aria-hidden="true" />
        </a>
      </AppTooltip>
      <AppTooltip content={copied ? 'Link copied' : 'Copy link'}>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Copy screener link for ${code}`}
          className={cn(
            'mr-1 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[color:var(--app-muted)] transition-colors duration-150 hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]',
            !reducedMotion && 'active:scale-[0.96]',
          )}
        >
          {copied ? <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
        </button>
      </AppTooltip>
    </div>
  )
}

/** Button-originating popover panel respecting reduced motion and anchor origin. */
export function ButtonPopover({
  trigger,
  open,
  onOpenChange,
  align = 'left',
  children,
  className,
}: {
  trigger: ReactNode
  open: boolean
  onOpenChange: (next: boolean) => void
  align?: 'left' | 'right'
  children: ReactNode
  className?: string
}) {
  const { reducedMotion } = useTheme()
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return undefined
    const handleMouseDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        onOpenChange(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onOpenChange(false)
      }
    }
    document.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [onOpenChange, open])

  return (
    <div ref={rootRef} className="relative inline-block">
      {trigger}
      <AnimatePresence>
        {open ? (
          <motion.div
            variants={popoverPanelVariants}
            initial={reducedMotion ? false : 'hidden'}
            animate="visible"
            exit={reducedMotion ? undefined : 'exit'}
            style={{ transformOrigin: align === 'right' ? 'top right' : 'top left' }}
            className={cn(
              'absolute top-full z-[90] mt-1.5 min-w-[210px] rounded-xl border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)] p-1.5 shadow-xl',
              align === 'right' ? 'right-0' : 'left-0',
              className,
            )}
          >
            {children}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

export function FilterPill({
  active,
  label,
  count,
  onClick,
  tooltip,
}: {
  active: boolean
  label: string
  count?: number
  onClick: () => void
  tooltip?: string
}) {
  const { reducedMotion } = useTheme()
  const btn = (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-all duration-150 ease-out',
        !reducedMotion && 'active:scale-[0.98]',
        active
          ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
          : 'border-[color:var(--app-border)] bg-transparent text-[color:var(--app-text-secondary)] hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)]',
      )}
    >
      <span>{label}</span>
      {count !== undefined ? (
        <span className="rounded-full bg-[color:var(--app-surface-muted)] px-1.5 py-0.2 text-[10.5px] tabular-nums text-[color:var(--app-muted)]">
          {count}
        </span>
      ) : null}
    </button>
  )
  return tooltip ? <AppTooltip content={tooltip}>{btn}</AppTooltip> : btn
}

export function ViewModeSwitch<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: Array<{ id: T; label: string; icon?: ReactNode; tooltip?: string }>
  onChange: (next: T) => void
}) {
  const { reducedMotion } = useTheme()
  return (
    <div className="inline-flex h-8 items-center rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] p-0.5">
      {options.map(option => {
        const active = option.id === value
        const btn = (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            aria-pressed={active}
            className={cn(
              'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-all duration-150 ease-out',
              !reducedMotion && 'active:scale-[0.98]',
              active
                ? 'bg-[color:var(--app-surface-strong)] text-[color:var(--app-text)] shadow-xs'
                : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
            )}
          >
            {option.icon}
            <span>{option.label}</span>
          </button>
        )
        return option.tooltip ? (
          <AppTooltip key={option.id} content={option.tooltip}>
            {btn}
          </AppTooltip>
        ) : (
          btn
        )
      })}
    </div>
  )
}

export function CollapsibleSection({
  title,
  count,
  defaultOpen = false,
  action,
  children,
}: {
  title: string
  count?: number
  defaultOpen?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const { reducedMotion } = useTheme()

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen(prev => !prev)}
          className={cn(
            'inline-flex cursor-pointer items-center gap-2 rounded-md py-1 text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)] transition-colors duration-150 hover:text-[color:var(--app-text)]',
            !reducedMotion && 'active:scale-[0.98]',
          )}
          aria-expanded={open}
        >
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 transition-transform',
              reducedMotion ? 'duration-0' : 'duration-150 ease-out',
              !open && '-rotate-90',
            )}
            aria-hidden="true"
          />
          <span>{title}</span>
          {count !== undefined ? (
            <span className="rounded-full bg-[color:var(--app-surface-muted)] px-1.5 py-0.2 text-[10.5px] font-semibold tabular-nums text-[color:var(--app-text-secondary)]">
              {count}
            </span>
          ) : null}
        </button>
        {action}
      </div>
      {open ? <div className="space-y-1">{children}</div> : null}
    </div>
  )
}

/** Smooth animated tab panel container for intra-module tabs. */
export function TabPanelFade({ tabKey, children }: { tabKey: string; children: ReactNode }) {
  const { reducedMotion } = useTheme()
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={tabKey}
        initial={reducedMotion ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reducedMotion ? undefined : { opacity: 0, y: -2 }}
        transition={{ duration: reducedMotion ? 0 : 0.15, ease: PRODSYNC_EASE }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

export function BoxlessDivider({ className }: { className?: string }) {
  return <TaperedDivider className={className} />
}

export interface StudioColumn<T> {
  key: string
  label: ReactNode
  tooltip?: ReactNode
  align?: 'left' | 'right' | 'center'
  className?: string
  render: (row: T) => ReactNode
}

export function StudioTable<T>({
  columns,
  data,
  getKey,
  onRowClick,
  minWidthClass = 'min-w-[760px]',
  className,
}: {
  columns: StudioColumn<T>[]
  data: readonly T[]
  getKey: (row: T) => string
  onRowClick?: (row: T) => void
  minWidthClass?: string
  className?: string
}) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className={cn('w-full table-fixed text-left text-sm', minWidthClass)}>
        <thead>
          <tr className="border-y border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)]/50">
            {columns.map(col => (
              <th
                key={col.key}
                className={cn(
                  'px-3.5 py-2.5 text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]',
                  col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left',
                  col.className,
                )}
              >
                {col.tooltip ? (
                  <AppTooltip content={col.tooltip}>
                    <span tabIndex={0} className="inline-block cursor-help underline decoration-dotted underline-offset-4">
                      {col.label}
                    </span>
                  </AppTooltip>
                ) : (
                  col.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[color:var(--app-hairline)]">
          {data.map(row => (
            <tr
              key={getKey(row)}
              {...rowOpens(onRowClick && (() => onRowClick(row)))}
              className={cn(
                'group transition-colors duration-150 ease-out',
                onRowClick
                  ? 'cursor-pointer hover:bg-[color:var(--app-surface-hover)]/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[color:var(--app-accent)]'
                  : 'hover:bg-[color:var(--app-surface-hover)]/45',
              )}
            >
              {columns.map(col => (
                <td
                  key={col.key}
                  className={cn(
                    'px-3.5 py-3.5 align-middle text-[13.5px] text-[color:var(--app-text-secondary)]',
                    col.align === 'right' ? 'text-right tabular-nums' : col.align === 'center' ? 'text-center' : 'text-left',
                    col.className,
                  )}
                >
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

