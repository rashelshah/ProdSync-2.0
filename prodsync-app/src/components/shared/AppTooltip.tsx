import type { ReactNode } from 'react'
import * as Tooltip from '@radix-ui/react-tooltip'
import { useTheme } from '@/components/theme/ThemeProvider'
import { cn } from '@/utils'

interface AppTooltipProps {
  content: ReactNode
  children: ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  delayDuration?: number
  disabled?: boolean
  className?: string
}

export function AppTooltip({
  content,
  children,
  side = 'top',
  align = 'center',
  delayDuration = 150,
  disabled = false,
  className,
}: AppTooltipProps) {
  const { reducedMotion } = useTheme()

  if (disabled || !content) {
    return <>{children}</>
  }

  return (
    <Tooltip.Provider delayDuration={delayDuration} skipDelayDuration={100}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side={side}
            align={align}
            sideOffset={6}
            className={cn(
              'z-[120] max-w-xs rounded-lg border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)] px-2.5 py-1.5 text-[11.5px] font-medium leading-snug text-[color:var(--app-text)] shadow-md select-none',
              !reducedMotion && 'transition-opacity duration-150 ease-out',
              className,
            )}
          >
            {content}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  )
}
