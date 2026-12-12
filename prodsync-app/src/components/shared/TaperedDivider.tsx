import type { HTMLAttributes } from 'react'
import { cn } from '@/utils'

interface TaperedDividerProps extends HTMLAttributes<HTMLDivElement> {
  orientation?: 'horizontal' | 'vertical'
}

export function TaperedDivider({
  orientation = 'horizontal',
  className,
  ...props
}: TaperedDividerProps) {
  const isVertical = orientation === 'vertical'

  return (
    <div
      aria-hidden="true"
      className={cn(
        isVertical
          ? 'tapered-divider-v w-px shrink-0 self-stretch'
          : 'tapered-divider-h h-px w-full shrink-0',
        className,
      )}
      {...props}
    />
  )
}
