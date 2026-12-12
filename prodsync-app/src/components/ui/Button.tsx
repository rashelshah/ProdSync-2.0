import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-60',
  {
    variants: {
      variant: {
        primary:
          'bg-orange-500 text-black font-semibold hover:bg-orange-600 focus-visible:ring-orange-500/40',
        approve:
          'border border-emerald-500/40 bg-emerald-500/[0.08] text-emerald-700 hover:border-emerald-500/60 hover:bg-emerald-500/15 hover:text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20 dark:hover:text-emerald-200 focus-visible:ring-emerald-500/40',
        danger:
          'border border-red-200 bg-red-50 text-red-600 hover:border-red-300 hover:bg-red-100 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-300 dark:hover:border-red-500/40 dark:hover:bg-red-500/20 focus-visible:ring-red-500/40',
        soft:
          'border border-zinc-200 bg-white text-zinc-900 hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white dark:hover:border-zinc-700 dark:hover:bg-zinc-800 focus-visible:ring-orange-500/40',
        ghost:
          'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/70 dark:hover:text-white focus-visible:ring-orange-500/40',
        clayPrimary:
          'bg-orange-500 text-black font-semibold hover:bg-orange-600 focus-visible:ring-orange-500/40',
        clayApprove:
          'border border-emerald-500/40 bg-emerald-500/[0.08] text-emerald-700 hover:bg-emerald-500/15 hover:border-emerald-500/60 hover:text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20 dark:hover:text-emerald-200 focus-visible:ring-emerald-500/40',
        clayGhost:
          'border border-zinc-200 bg-white text-zinc-700 hover:text-orange-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:text-orange-400 focus-visible:ring-orange-500/40',
      },
      size: {
        default: 'h-9 px-3.5 text-[13px]',
        sm: 'h-8 px-3 text-xs',
        lg: 'h-10 px-5 text-sm',
        icon: 'h-9 w-9 p-0 rounded-lg',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'default',
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  isLoading?: boolean
  loadingText?: string
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, isLoading, loadingText, children, disabled, ...props }, ref) => {
    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled || isLoading}
        {...props}
      >
        {isLoading ? (
          <>
            <span className="ui-spinner border-2 border-current border-t-transparent text-current" />
            <span>{loadingText || children}</span>
          </>
        ) : (
          children
        )}
      </button>
    )
  },
)
Button.displayName = 'Button'
