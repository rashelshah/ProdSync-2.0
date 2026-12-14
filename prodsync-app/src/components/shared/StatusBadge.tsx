import { cn } from '@/utils'

type StatusVariant =
  | 'critical'
  | 'info'
  | 'active'
  | 'completed'
  | 'flagged'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'ot'
  | 'idle'
  | 'live'
  | 'verified'
  | 'mismatch'
  | 'requested'
  | 'paid'
  | 'warning'
  | 'over'
  | 'stable'

/** Tag colours by how much attention they need: red = act now, yellow = waiting or at risk, blue = for information, green = good, grey = over or inactive. */
const red = 'bg-red-50 text-red-700 ring-red-600/25 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-400/30'
const yellow = 'bg-warn-fill/15 text-warn ring-warn-fill/45 dark:ring-warn-fill/35'
const blue = 'bg-blue-50 text-blue-700 ring-blue-600/25 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/30'
const green = 'bg-emerald-50 text-emerald-700 ring-emerald-600/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/30'
const grey = 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-text-secondary)] ring-[color:var(--app-border-strong)]'

const variants: Record<StatusVariant, string> = {
  critical: red,
  flagged: red,
  rejected: red,
  mismatch: red,
  over: red,
  warning: yellow,
  pending: yellow,
  ot: yellow,
  info: blue,
  requested: blue,
  active: green,
  live: green,
  approved: green,
  verified: green,
  paid: green,
  completed: grey,
  idle: grey,
  stable: grey,
}

interface StatusBadgeProps {
  variant: StatusVariant
  label?: string
  className?: string
}

export function StatusBadge({ variant, label, className }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] ring-1 ring-inset',
        variants[variant],
        className,
      )}
    >
      {label ?? variant.toUpperCase()}
    </span>
  )
}
