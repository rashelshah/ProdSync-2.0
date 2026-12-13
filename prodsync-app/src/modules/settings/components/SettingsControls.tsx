import {
  Children,
  isValidElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'
import { Check, Copy } from 'lucide-react'
import { AppSelect, type AppSelectOption } from '@/components/shared/AppSelect'
import { showError, showSuccess } from '@/lib/toast'
import { cn } from '@/utils'
import type { ProjectCurrency } from '@/types'
import { formatGroupedNumber, getCurrencySymbol, sanitizeDecimalInput } from '../types'

export const SETTINGS_LABEL_CLASS =
  'text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500 dark:text-zinc-400'

export const SETTINGS_INPUT_CLASS =
  'min-h-[42px] w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm leading-5 text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/25 disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-500 disabled:opacity-75 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-orange-500 dark:focus:bg-zinc-950 dark:focus:ring-orange-500/25 dark:disabled:bg-zinc-900/50 dark:disabled:text-zinc-400'

export const SETTINGS_SHELL_BASE =
  'flex min-h-[42px] w-full items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-sm text-zinc-900 transition-colors focus-within:border-orange-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-orange-500/25 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus-within:border-orange-500 dark:focus-within:bg-zinc-950 dark:focus-within:ring-orange-500/25'

export const SETTINGS_SHELL_DISABLED =
  'cursor-not-allowed bg-zinc-100 text-zinc-500 opacity-75 dark:bg-zinc-900/50 dark:text-zinc-400'

export const SETTINGS_READONLY_CLASS =
  'flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg border border-zinc-200/80 bg-zinc-100/70 px-3.5 py-2.5 text-sm text-zinc-600 dark:border-zinc-800/80 dark:bg-zinc-900/45 dark:text-zinc-300'

export function SettingsField({
  label,
  htmlFor,
  children,
  className,
}: {
  label: string
  htmlFor?: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <label htmlFor={htmlFor} className={SETTINGS_LABEL_CLASS}>
        {label}
      </label>
      {children}
    </div>
  )
}

function extractTextLabel(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractTextLabel).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractTextLabel(node.props.children)
  }
  return ''
}

function extractSelectOptions(children: ReactNode): AppSelectOption[] {
  const result: AppSelectOption[] = []
  Children.forEach(children, (child) => {
    if (!isValidElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>(child)) {
      return
    }
    if (child.type === 'option') {
      const label = extractTextLabel(child.props.children).trim()
      const value = child.props.value !== undefined ? String(child.props.value) : label
      result.push({
        value,
        label: label || value,
        disabled: Boolean(child.props.disabled),
      })
      return
    }
    if (child.props.children) {
      result.push(...extractSelectOptions(child.props.children))
    }
  })
  return result
}

export function SettingsSelect({
  className,
  children,
  value,
  onChange,
  disabled,
  id,
  'aria-label': ariaLabel,
}: SelectHTMLAttributes<HTMLSelectElement>) {
  const options = extractSelectOptions(children)
  const stringValue = value !== undefined && value !== null ? String(value) : ''

  return (
    <AppSelect
      id={id}
      value={stringValue}
      options={options}
      disabled={disabled}
      ariaLabel={ariaLabel}
      triggerClassName={cn('min-h-[42px]', className)}
      onChange={(nextValue) => {
        if (!onChange) return
        const syntheticEvent = {
          target: { value: nextValue },
          currentTarget: { value: nextValue },
        } as unknown as ChangeEvent<HTMLSelectElement>
        onChange(syntheticEvent)
      }}
    />
  )
}

interface CurrencyInputProps {
  id?: string
  value: string
  onChange: (rawValue: string) => void
  currency: ProjectCurrency
  disabled?: boolean
  placeholder?: string
  ariaLabel?: string
  className?: string
  align?: 'left' | 'right'
}

export function CurrencyInput({
  id,
  value,
  onChange,
  currency,
  disabled = false,
  placeholder = '0',
  ariaLabel,
  className,
  align = 'left',
}: CurrencyInputProps) {
  const [isFocused, setIsFocused] = useState(false)
  const symbol = getCurrencySymbol(currency)
  const displayValue = isFocused ? value : formatGroupedNumber(value, currency)

  return (
    <div
      className={cn(
        SETTINGS_SHELL_BASE,
        disabled && SETTINGS_SHELL_DISABLED,
        className,
      )}
    >
      <span className="shrink-0 select-none text-sm font-medium text-zinc-500 dark:text-zinc-400">
        {symbol}
      </span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={displayValue}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onFocus={() => setIsFocused(true)}
        onBlur={() => {
          setIsFocused(false)
          if (value.endsWith('.')) {
            onChange(value.slice(0, -1))
          }
        }}
        onChange={event => onChange(sanitizeDecimalInput(event.target.value))}
        className={cn(
          'min-w-0 flex-1 bg-transparent text-sm text-inherit tabular-nums placeholder:text-zinc-400 focus:outline-none disabled:cursor-not-allowed dark:placeholder:text-zinc-500',
          align === 'right' && 'text-right',
        )}
      />
    </div>
  )
}

interface PercentageInputProps {
  id?: string
  value: string
  onChange: (rawValue: string) => void
  disabled?: boolean
  placeholder?: string
  ariaLabel?: string
  className?: string
}

export function PercentageInput({
  id,
  value,
  onChange,
  disabled = false,
  placeholder = '0',
  ariaLabel,
  className,
}: PercentageInputProps) {
  return (
    <div
      className={cn(
        SETTINGS_SHELL_BASE,
        disabled && SETTINGS_SHELL_DISABLED,
        className,
      )}
    >
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onBlur={() => {
          if (value.endsWith('.')) {
            onChange(value.slice(0, -1))
          }
        }}
        onChange={event => onChange(sanitizeDecimalInput(event.target.value))}
        className="min-w-0 flex-1 bg-transparent text-right text-sm text-inherit tabular-nums placeholder:text-zinc-400 focus:outline-none disabled:cursor-not-allowed dark:placeholder:text-zinc-500"
      />
      <span className="shrink-0 select-none text-xs font-medium text-zinc-500 dark:text-zinc-400">
        %
      </span>
    </div>
  )
}

export function CopyableField({
  label,
  value,
  feedbackLabel,
  monospace = false,
}: {
  label: string
  value: string
  feedbackLabel: string
  monospace?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      showSuccess(`${feedbackLabel} copied!`, { id: 'copy-invite' })
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false)
      }, 2000)
    } catch {
      showError(`Could not copy ${feedbackLabel.toLowerCase()}.`, { id: 'copy-invite' })
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <span className={SETTINGS_LABEL_CLASS}>{label}</span>
      <div className="flex min-h-[44px] items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 py-1.5 pl-3.5 pr-1.5 dark:border-zinc-800 dark:bg-zinc-900">
        {monospace ? (
          <code className="min-w-0 flex-1 truncate font-mono text-sm font-semibold tracking-[0.2em] text-zinc-900 dark:text-white">
            {value}
          </code>
        ) : (
          <p className="min-w-0 flex-1 truncate text-sm text-zinc-600 dark:text-zinc-300" title={value}>
            {value}
          </p>
        )}
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-live="polite"
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40',
            copied
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400'
              : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 dark:hover:text-white',
          )}
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
    </div>
  )
}

export function BoundedScrollArea({
  children,
  className,
  viewportClassName,
  fadeFromClassName = 'from-white via-white/85 dark:from-[#111111] dark:via-[#111111]/85',
}: {
  children: ReactNode
  className?: string
  viewportClassName?: string
  fadeFromClassName?: string
}) {
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const [hasMoreBelow, setHasMoreBelow] = useState(false)

  const measureOverflow = useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight
    setHasMoreBelow(remaining > 6)
  }, [])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return

    const rafId = window.requestAnimationFrame(measureOverflow)
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => measureOverflow())
        : null
    observer?.observe(el)
    if (el.firstElementChild) {
      observer?.observe(el.firstElementChild)
    }

    return () => {
      window.cancelAnimationFrame(rafId)
      observer?.disconnect()
    }
  }, [measureOverflow, children])

  return (
    <div className={cn('relative', className)}>
      <div
        ref={viewportRef}
        onScroll={measureOverflow}
        className={cn(
          'settings-scrollbar overflow-y-auto overscroll-contain pr-1.5',
          viewportClassName,
        )}
      >
        {children}
      </div>
      {hasMoreBelow && (
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t to-transparent',
            fadeFromClassName,
          )}
        />
      )}
    </div>
  )
}

