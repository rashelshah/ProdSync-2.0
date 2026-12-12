import type { ReactNode } from 'react'
import { Surface } from '@/components/shared/Surface'
import { cn } from '@/utils'

interface KpiCardProps {
  label: string
  value: string | ReactNode
  subLabel?: string
  subType?: 'default' | 'success' | 'warning' | 'critical'
  accentColor?: string
  className?: string
}

export function KpiCard({
  label,
  value,
  subLabel,
  subType = 'default',
  accentColor,
  className,
}: KpiCardProps) {
  const subColors = {
    default: 'text-[color:var(--app-muted)]',
    success: 'text-emerald-600 dark:text-emerald-400',
    warning: 'text-orange-600 dark:text-orange-400',
    critical: 'text-red-500 dark:text-red-400',
  }

  return (
    <Surface variant="raised" padding="sm" className={cn('min-w-0', className)}>
      <div className="flex h-full min-w-0 flex-col justify-between gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <p
            title={label}
            className="min-w-0 truncate text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]"
          >
            {label}
          </p>
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full bg-orange-500"
            style={accentColor ? { backgroundColor: accentColor } : undefined}
          />
        </div>

        <div className="min-w-0">
          <p className="truncate text-xl font-semibold tracking-tight text-[color:var(--app-text)] tabular-nums sm:text-2xl">
            {value}
          </p>
          {subLabel && (
            <p className={cn('mt-1 truncate text-xs font-medium', subColors[subType])}>
              {subLabel}
            </p>
          )}
        </div>
      </div>
    </Surface>
  )
}
