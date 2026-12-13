import { cn } from '@/utils'

type StatusVariant =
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

const variants: Record<StatusVariant, string> = {
  active: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  live: 'bg-[color:var(--app-accent)] text-[color:var(--app-accent-fg)]',
  completed: 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-text)]',
  flagged: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
  pending: 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]',
  approved: 'bg-[color:var(--app-accent)] text-[color:var(--app-accent-fg)]',
  rejected: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
  ot: 'bg-[color:var(--app-accent)] text-[color:var(--app-accent-fg)]',
  idle: 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-text)]',
  verified: 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-text)]',
  mismatch: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
  requested: 'bg-[color:var(--app-surface-strong)] text-[color:var(--app-text)] border border-[color:var(--app-border)]',
  paid: 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-text)]',
  warning: 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]',
  over: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
  stable: 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-text)]',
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
        'inline-flex items-center rounded-full px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.16em]',
        variants[variant],
        className,
      )}
    >
      {label ?? variant.toUpperCase()}
    </span>
  )
}
