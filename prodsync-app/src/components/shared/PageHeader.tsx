import type { ReactNode } from 'react'
import { cn } from '@/utils'

interface PageHeaderProps {
  eyebrow?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  className?: string
  titleClassName?: string
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  className,
  titleClassName,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        {eyebrow ? (
          <div className="text-[11px] font-medium uppercase tracking-[0.16em] text-zinc-500 dark:text-zinc-400">
            {eyebrow}
          </div>
        ) : null}
        <h1
          className={cn(
            'truncate text-xl font-semibold tracking-tight text-[color:var(--app-text)] sm:text-[22px]',
            eyebrow ? 'mt-1' : '',
            titleClassName,
          )}
        >
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-[color:var(--app-muted)]">
            {subtitle}
          </p>
        ) : null}
      </div>

      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5 sm:justify-end">
          {actions}
        </div>
      ) : null}
    </header>
  )
}
