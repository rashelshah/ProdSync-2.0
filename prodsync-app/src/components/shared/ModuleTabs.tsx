import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { LayoutGroup, motion } from 'motion/react'
import type { LucideIcon } from 'lucide-react'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { useTheme } from '@/components/theme/ThemeProvider'
import { PRODSYNC_EASE } from '@/lib/motion'
import { cn } from '@/utils'

export interface ModuleTabItem<T extends string = string> {
  id: T
  label: string
  icon?: LucideIcon
  badge?: string | number
  tooltip?: string
  disabled?: boolean
}

interface ModuleTabsProps<T extends string = string> {
  tabs: readonly ModuleTabItem<T>[]
  activeTab: T
  onChange: (tabId: T) => void
  ariaLabel?: string
  rightSlot?: ReactNode
  className?: string
  idPrefix?: string
}

export function ModuleTabs<T extends string = string>({
  tabs,
  activeTab,
  onChange,
  ariaLabel = 'Section navigation',
  rightSlot,
  className,
  idPrefix = 'module-tab',
}: ModuleTabsProps<T>) {
  const { reducedMotion } = useTheme()
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  // On a narrow screen the open section may be far along the row. Moves the row only, never the page.
  useEffect(() => {
    const tab = tabRefs.current[tabs.findIndex(item => item.id === activeTab)]
    const row = tab?.closest('[role="tablist"]')
    if (!tab || !row) return
    const [from, to, start, end] = [tab.getBoundingClientRect().left, tab.getBoundingClientRect().right, row.getBoundingClientRect().left, row.getBoundingClientRect().right]
    if (from < start || to > end) row.scrollLeft += (from + to - start - end) / 2
    // Only when another section opens, not each time the list is built again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab])

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const enabledIndices = tabs
      .map((tab, idx) => (!tab.disabled ? idx : -1))
      .filter((idx) => idx !== -1)

    if (enabledIndices.length === 0) return

    const currentPos = enabledIndices.indexOf(index)
    let nextIndex: number | undefined

    if (event.key === 'ArrowRight') {
      nextIndex = enabledIndices[(currentPos + 1) % enabledIndices.length]
    } else if (event.key === 'ArrowLeft') {
      nextIndex =
        enabledIndices[(currentPos - 1 + enabledIndices.length) % enabledIndices.length]
    } else if (event.key === 'Home') {
      nextIndex = enabledIndices[0]
    } else if (event.key === 'End') {
      nextIndex = enabledIndices[enabledIndices.length - 1]
    }

    if (nextIndex === undefined) return
    event.preventDefault()
    const nextTab = tabs[nextIndex]
    if (!nextTab) return
    onChange(nextTab.id)
    tabRefs.current[nextIndex]?.focus()
  }

  return (
    <div
      className={cn(
        'flex flex-col gap-2 border-b border-[color:var(--app-border)] sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <LayoutGroup id={idPrefix}>
        <div
          role="tablist"
          aria-label={ariaLabel}
          className="no-scrollbar flex min-w-0 items-center gap-5 overflow-x-auto sm:gap-6"
        >
          {tabs.map((tab, index) => {
            const isActive = tab.id === activeTab
            const Icon = tab.icon
            const buttonEl = (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[index] = el
                }}
                id={`${idPrefix}-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`${idPrefix}-panel-${tab.id}`}
                tabIndex={isActive ? 0 : -1}
                disabled={tab.disabled}
                onClick={() => onChange(tab.id)}
                onKeyDown={(e) => handleKeyDown(e, index)}
                className={cn(
                  'relative inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap pb-2.5 pt-1 text-[13.5px] font-medium transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--app-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--app-bg)] disabled:cursor-not-allowed disabled:opacity-45',
                  isActive
                    ? 'text-[color:var(--app-accent-soft-text)]'
                    : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {Icon ? (
                  <Icon
                    className="h-[15px] w-[15px] shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : null}
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge !== null && tab.badge !== '' ? (
                  <span
                    className={cn(
                      'rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums',
                      isActive
                        ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                        : 'bg-[color:var(--app-surface-recessed)] text-[color:var(--app-muted)]',
                    )}
                  >
                    {tab.badge}
                  </span>
                ) : null}
                {isActive ? (
                  <motion.span
                    layoutId={`${idPrefix}-active-bar`}
                    transition={{ duration: reducedMotion ? 0 : 0.2, ease: PRODSYNC_EASE }}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[color:var(--app-accent)]"
                  />
                ) : null}
              </button>
            )
            return tab.tooltip ? (
              <AppTooltip key={tab.id} content={tab.tooltip} side="bottom">
                {buttonEl}
              </AppTooltip>
            ) : (
              buttonEl
            )
          })}
        </div>
      </LayoutGroup>

      {rightSlot ? <div className="shrink-0 pb-2">{rightSlot}</div> : null}
    </div>
  )
}
