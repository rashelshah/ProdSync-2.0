import type { HTMLAttributes } from 'react'
import { cn } from '@/utils'

type SurfaceVariant = 'default' | 'muted' | 'raised' | 'table' | 'danger' | 'warning' | 'inverse'
type SurfacePadding = 'none' | 'sm' | 'md' | 'lg'

const variantClasses: Record<SurfaceVariant, string> = {
  default: 'bg-transparent border-none shadow-none',
  muted: 'rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)]',
  raised: 'rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]',
  table: 'rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]',
  danger: 'rounded-xl border border-red-200 bg-red-50/80 dark:border-red-500/20 dark:bg-red-500/10',
  warning: 'rounded-xl border border-orange-200 bg-orange-50/80 dark:border-orange-500/20 dark:bg-orange-500/10',
  inverse: 'rounded-xl border border-[color:var(--app-text)] bg-[color:var(--app-text)] text-[color:var(--app-bg)]',
}

const paddingClasses: Record<SurfacePadding, string> = {
  none: '',
  sm: 'p-3.5 sm:p-4',
  md: 'p-4 sm:p-5',
  lg: 'p-5 sm:p-6',
}

interface SurfaceProps extends HTMLAttributes<HTMLDivElement> {
  variant?: SurfaceVariant
  padding?: SurfacePadding
}

export function Surface({
  className,
  children,
  variant = 'default',
  padding = 'md',
  ...props
}: SurfaceProps) {
  return (
    <div
      className={cn(
        'relative',
        variantClasses[variant],
        paddingClasses[padding],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}
