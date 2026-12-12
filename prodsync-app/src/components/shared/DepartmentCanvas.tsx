import type { ReactNode } from 'react'
import { AlertTriangle, ArrowRight } from 'lucide-react'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { cn } from '@/utils'

export interface OpenKpiItem {
  id: string
  label: string
  value: string
  subtext: string
  tone?: 'default' | 'warning' | 'critical' | 'success'
  progress?: {
    percent: number
    isExceeded?: boolean
  }
}

export const CANVAS_THEAD_ROW =
  'sticky top-0 z-10 border-y border-zinc-200 bg-zinc-50/95 backdrop-blur-sm dark:border-white/[0.08] dark:bg-[#0b0b0d]/95'

export const CANVAS_TH =
  'px-3 py-2.5 text-left text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-neutral-400'

export const CANVAS_ROW =
  'border-b border-zinc-200/70 transition-colors hover:bg-zinc-50/80 dark:border-white/[0.06] dark:hover:bg-white/[0.03]'

export const CANVAS_SUBROW =
  'border-b border-zinc-200/70 border-l-2 border-l-orange-500/60 bg-zinc-50/80 dark:border-white/[0.06] dark:bg-white/[0.025]'

export function OpenKpiStrip({
  items,
  className,
}: {
  items: OpenKpiItem[]
  className?: string
}) {
  const desktopColsClass =
    items.length === 3
      ? 'lg:grid-cols-3'
      : items.length === 2
        ? 'lg:grid-cols-2'
        : 'lg:grid-cols-4'

  return (
    <section className={cn('w-full', className)}>
      <TaperedDivider />
      <div className={cn('grid grid-cols-2', desktopColsClass)}>
        {items.map((item, index) => {
          const isTopRowMobile = index < 2 && items.length > 2
          const isLastItem = index === items.length - 1
          const subtextToneClass =
            item.tone === 'critical'
              ? 'text-red-500 dark:text-red-400'
              : item.tone === 'warning'
                ? 'text-amber-600 dark:text-amber-400'
                : item.tone === 'success'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-zinc-500 dark:text-neutral-400'

          const valueToneClass =
            item.tone === 'critical'
              ? 'text-red-600 dark:text-red-400'
              : 'text-zinc-900 dark:text-neutral-100'

          return (
            <div
              key={item.id}
              className={cn(
                'relative flex min-w-0 flex-col justify-between px-3 py-3.5 sm:px-4',
                isTopRowMobile &&
                  'border-b border-zinc-200/70 dark:border-white/[0.06] lg:border-b-0',
                index % 2 === 1 &&
                  'border-l border-zinc-200/70 dark:border-white/[0.06] lg:border-l-0',
              )}
            >
              {!isLastItem ? (
                <TaperedDivider
                  orientation="vertical"
                  className="pointer-events-none absolute inset-y-2.5 right-0 hidden lg:block"
                />
              ) : null}

              <div className="min-w-0">
                <p
                  title={item.label}
                  className="truncate text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-neutral-400"
                >
                  {item.label}
                </p>
                <p
                  title={item.value}
                  className={cn(
                    'mt-1.5 truncate text-xl font-semibold tabular-nums tracking-tight sm:text-2xl',
                    valueToneClass,
                  )}
                >
                  {item.value}
                </p>
              </div>

              <div className="mt-2 min-w-0">
                {item.progress ? (
                  <div
                    className="mb-1.5 h-[3px] w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]"
                    aria-hidden="true"
                  >
                    <div
                      className={cn(
                        'h-full rounded-full transition-all duration-300',
                        item.progress.isExceeded ? 'bg-red-500' : 'bg-orange-500',
                      )}
                      style={{
                        width: `${Math.max(0, Math.min(100, item.progress.percent))}%`,
                      }}
                    />
                  </div>
                ) : null}
                <p
                  title={item.subtext}
                  className={cn('truncate text-[12px] tabular-nums', subtextToneClass)}
                >
                  {item.subtext}
                </p>
              </div>
            </div>
          )
        })}
      </div>
      <TaperedDivider />
    </section>
  )
}

export function OperationalAlertBanner({
  count,
  summary,
  onViewAlerts,
  actionLabel = 'View Alerts',
  tone = 'warning',
  className,
}: {
  count: number
  summary: string
  onViewAlerts: () => void
  actionLabel?: string
  tone?: 'warning' | 'critical'
  className?: string
}) {
  if (count <= 0) {
    return null
  }

  const isCritical = tone === 'critical'

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border-l-2 px-4 py-2.5',
        isCritical
          ? 'border-red-500/80 bg-red-500/[0.06]'
          : 'border-amber-500/70 bg-amber-500/[0.06]',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <AlertTriangle
          className={cn('h-4 w-4 shrink-0', isCritical ? 'text-red-500' : 'text-amber-500')}
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <p
          title={summary}
          className="truncate text-[13px] font-medium text-zinc-800 dark:text-neutral-200"
        >
          {summary}
        </p>
      </div>
      <button
        type="button"
        onClick={onViewAlerts}
        className={cn(
          'inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium transition-colors',
          isCritical
            ? 'text-red-600 hover:text-red-500 dark:text-red-400 dark:hover:text-red-300'
            : 'text-amber-600 hover:text-amber-500 dark:text-amber-400 dark:hover:text-amber-300',
        )}
      >
        <span>{actionLabel}</span>
        <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  )
}

export function BoundedCanvasRegion({
  children,
  className,
  maxHeightClassName = 'max-h-[560px]',
}: {
  children: ReactNode
  className?: string
  maxHeightClassName?: string
}) {
  return (
    <div className={cn('relative w-full overflow-x-auto', className)}>
      <div className={cn('settings-scrollbar relative overflow-y-auto', maxHeightClassName)}>
        {children}
        <div
          aria-hidden="true"
          className="pointer-events-none sticky bottom-0 -mt-3 h-3 w-full bg-gradient-to-t from-[color:var(--app-bg)] to-transparent"
        />
      </div>
    </div>
  )
}
