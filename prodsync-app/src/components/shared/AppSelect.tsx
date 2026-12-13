import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search } from 'lucide-react'
import { cn } from '@/utils'

export interface AppSelectOption {
  value: string
  label: string
  description?: string
  disabled?: boolean
}

export interface AppSelectProps {
  value: string
  onChange: (value: string) => void
  options: readonly AppSelectOption[]
  placeholder?: string
  disabled?: boolean
  searchable?: boolean
  searchPlaceholder?: string
  className?: string
  triggerClassName?: string
  size?: 'sm' | 'md'
  error?: boolean
  ariaLabel?: string
  id?: string
  emptyText?: string
}

export function AppSelect({
  value,
  onChange,
  options,
  placeholder = 'Select an option',
  disabled = false,
  searchable,
  searchPlaceholder = 'Filter options...',
  className,
  triggerClassName,
  size = 'md',
  error = false,
  ariaLabel,
  id,
  emptyText = 'No matching options',
}: AppSelectProps) {
  const [open, setOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1)

  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const typeAheadRef = useRef<{ buffer: string; timer: number | null }>({ buffer: '', timer: null })

  const listboxId = useId()
  const showSearch = searchable ?? options.length > 8

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  )

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!showSearch || !q) return options
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.description ? opt.description.toLowerCase().includes(q) : false),
    )
  }, [options, searchQuery, showSearch])

  const enabledIndices = useMemo(
    () =>
      filteredOptions
        .map((opt, idx) => (!opt.disabled ? idx : -1))
        .filter((idx) => idx !== -1),
    [filteredOptions],
  )

  const closeSelect = useCallback((restoreFocus = false) => {
    setOpen(false)
    setSearchQuery('')
    setHighlightedIndex(-1)
    if (restoreFocus) {
      triggerRef.current?.focus()
    }
  }, [])

  const openSelect = useCallback(() => {
    if (disabled) return
    const selectedIdx = options.findIndex((opt) => opt.value === value && !opt.disabled)
    const fallbackIdx = options.findIndex((opt) => !opt.disabled)
    setSearchQuery('')
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : fallbackIdx)
    setOpen(true)
  }, [disabled, options, value])

  const commitSelection = useCallback(
    (option: AppSelectOption) => {
      if (option.disabled) return
      onChange(option.value)
      closeSelect(true)
    },
    [closeSelect, onChange],
  )

  // Focus the search input if present cleanly without setState in effect
  useEffect(() => {
    if (!open || !showSearch) return undefined
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus()
    }, 10)
    return () => window.clearTimeout(timer)
  }, [open, showSearch])

  // Position portalized popover and flip upward near bottom of modal or viewport
  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !popoverRef.current) {
      return
    }

    const tr = triggerRef.current.getBoundingClientRect()
    const popEl = popoverRef.current
    const popRect = popEl.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const margin = 8
    const gap = 4

    const targetWidth =
      tr.width >= 160 ? Math.min(tr.width, vw - margin * 2) : Math.min(Math.max(tr.width, 180), vw - margin * 2)

    popEl.style.width = `${Math.round(targetWidth)}px`
    const measuredHeight = Math.min(popEl.scrollHeight || popRect.height || 240, 292)

    const fitsBelow = tr.bottom + gap + measuredHeight <= vh - margin
    const fitsAbove = tr.top - gap - measuredHeight >= margin
    const placeAbove = !fitsBelow && fitsAbove

    let top = placeAbove ? tr.top - gap - measuredHeight : tr.bottom + gap
    if (!fitsBelow && !fitsAbove) {
      top = Math.max(margin, vh - measuredHeight - margin)
    }

    const left = Math.min(Math.max(tr.left, margin), Math.max(margin, vw - targetWidth - margin))

    popEl.style.top = `${Math.round(top)}px`
    popEl.style.left = `${Math.round(left)}px`
    popEl.style.transformOrigin = placeAbove ? 'bottom left' : 'top left'
    popEl.style.opacity = '1'
    popEl.style.transform = 'scale(1)'
  }, [filteredOptions.length, open])

  // Scroll highlighted option into view inside listbox
  useEffect(() => {
    if (!open || highlightedIndex < 0 || !listRef.current) return
    const itemEl = listRef.current.querySelector<HTMLElement>(`[data-option-index="${highlightedIndex}"]`)
    itemEl?.scrollIntoView({ block: 'nearest' })
  }, [highlightedIndex, open])

  useEffect(() => {
    if (!open) return undefined

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null
      if (
        (triggerRef.current && triggerRef.current.contains(target)) ||
        (popoverRef.current && popoverRef.current.contains(target))
      ) {
        return
      }
      closeSelect(false)
    }

    const handleScroll = (event: Event) => {
      const target = event.target as Node | null
      if (popoverRef.current && target && popoverRef.current.contains(target)) {
        return
      }
      closeSelect(false)
    }

    const handleResize = () => {
      closeSelect(false)
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        closeSelect(true)
        return
      }

      if (event.key === 'Tab') {
        closeSelect(false)
        return
      }

      if (enabledIndices.length > 0 && event.key === 'ArrowDown') {
        event.preventDefault()
        event.stopPropagation()
        setHighlightedIndex((current) => {
          const pos = enabledIndices.indexOf(current)
          if (pos === -1 || pos === enabledIndices.length - 1) {
            return enabledIndices[0] ?? -1
          }
          return enabledIndices[pos + 1] ?? -1
        })
        return
      }

      if (enabledIndices.length > 0 && event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        setHighlightedIndex((current) => {
          const pos = enabledIndices.indexOf(current)
          if (pos <= 0) {
            return enabledIndices[enabledIndices.length - 1] ?? -1
          }
          return enabledIndices[pos - 1] ?? -1
        })
        return
      }

      if (enabledIndices.length > 0 && event.key === 'Home') {
        event.preventDefault()
        setHighlightedIndex(enabledIndices[0] ?? -1)
        return
      }

      if (enabledIndices.length > 0 && event.key === 'End') {
        event.preventDefault()
        setHighlightedIndex(enabledIndices[enabledIndices.length - 1] ?? -1)
        return
      }

      if (event.key === 'Enter' && highlightedIndex >= 0) {
        const opt = filteredOptions[highlightedIndex]
        if (opt && !opt.disabled) {
          event.preventDefault()
          event.stopPropagation()
          commitSelection(opt)
        }
        return
      }

      if (
        !showSearch &&
        event.key.length === 1 &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        const buffer = (typeAheadRef.current.buffer + event.key).toLowerCase()
        typeAheadRef.current.buffer = buffer
        if (typeAheadRef.current.timer) {
          window.clearTimeout(typeAheadRef.current.timer)
        }
        typeAheadRef.current.timer = window.setTimeout(() => {
          typeAheadRef.current.buffer = ''
        }, 500)
        const matchIdx = filteredOptions.findIndex(
          (opt) => !opt.disabled && opt.label.toLowerCase().startsWith(buffer),
        )
        if (matchIdx >= 0) {
          setHighlightedIndex(matchIdx)
        }
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', handleResize)
    window.addEventListener('keydown', handleKeyDown, true)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [closeSelect, commitSelection, enabledIndices, filteredOptions, highlightedIndex, open, showSearch])

  return (
    <div className={cn('relative min-w-0', className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        onClick={() => {
          if (open) {
            closeSelect(false)
          } else {
            openSelect()
          }
        }}
        onKeyDown={(event) => {
          if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault()
            openSelect()
          }
        }}
        className={cn(
          'flex w-full items-center justify-between gap-2 rounded-lg border bg-[color:var(--app-surface-strong)] text-left transition-colors outline-none',
          size === 'sm' ? 'h-8 px-2.5 text-[12.5px]' : 'h-9 px-3 text-[13.5px]',
          error
            ? 'border-red-500/70 focus-visible:border-red-500 focus-visible:ring-2 focus-visible:ring-red-500/20'
            : open
              ? 'border-[color:var(--app-accent)] ring-2 ring-[color:var(--app-accent)]/20'
              : 'border-[color:var(--app-border)] hover:border-[color:var(--app-border-strong)] focus-visible:border-[color:var(--app-accent)] focus-visible:ring-2 focus-visible:ring-[color:var(--app-accent)]/20',
          disabled && 'cursor-not-allowed opacity-55',
          triggerClassName,
        )}
      >
        <span
          className={cn(
            'min-w-0 flex-1 truncate',
            selectedOption ? 'text-[color:var(--app-text)]' : 'text-[color:var(--app-muted)]',
          )}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-[color:var(--app-muted)] transition-transform duration-150',
            open && 'rotate-180 text-[color:var(--app-text)]',
          )}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={popoverRef}
              onMouseDown={(event) => event.stopPropagation()}
              style={{
                position: 'fixed',
                top: -9999,
                left: -9999,
                opacity: 0,
                transform: 'scale(0.97)',
              }}
              className="z-[120] overflow-hidden rounded-xl border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)] shadow-2xl transition-[opacity,transform] duration-120 ease-out"
            >
              {showSearch ? (
                <div className="border-b border-[color:var(--app-hairline)] p-1.5">
                  <div className="relative flex items-center">
                    <Search
                      className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[color:var(--app-muted)]"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(event) => {
                        setSearchQuery(event.target.value)
                        setHighlightedIndex(0)
                      }}
                      placeholder={searchPlaceholder}
                      className="h-8 w-full rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] pl-8 pr-2.5 text-[12.5px] text-[color:var(--app-text)] placeholder:text-[color:var(--app-muted)] outline-none focus:border-[color:var(--app-accent)]"
                    />
                  </div>
                </div>
              ) : null}

              <div
                ref={listRef}
                id={listboxId}
                role="listbox"
                aria-label={ariaLabel}
                className="max-h-[240px] overflow-y-auto p-1 settings-scrollbar"
              >
                {filteredOptions.length === 0 ? (
                  <p className="px-3 py-4 text-center text-[12px] text-[color:var(--app-muted)]">
                    {emptyText}
                  </p>
                ) : (
                  filteredOptions.map((option, idx) => {
                    const isSelected = option.value === value
                    const isHighlighted = idx === highlightedIndex
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="option"
                        tabIndex={-1}
                        aria-selected={isSelected}
                        disabled={option.disabled}
                        data-option-index={idx}
                        onMouseEnter={() => {
                          if (!option.disabled) {
                            setHighlightedIndex(idx)
                          }
                        }}
                        onClick={() => commitSelection(option)}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors disabled:pointer-events-none disabled:opacity-45',
                          isSelected
                            ? 'bg-[color:var(--app-accent-soft)] font-medium text-[color:var(--app-accent-soft-text)]'
                            : isHighlighted
                              ? 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-text)]'
                              : 'text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-muted)]',
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="block truncate">{option.label}</span>
                          {option.description ? (
                            <span
                              className={cn(
                                'mt-0.5 block truncate text-[11px]',
                                isSelected
                                  ? 'text-[color:var(--app-accent-soft-text)]/80'
                                  : 'text-[color:var(--app-muted)]',
                              )}
                            >
                              {option.description}
                            </span>
                          ) : null}
                        </div>
                        {isSelected ? (
                          <Check
                            className="h-3.5 w-3.5 shrink-0 text-[color:var(--app-accent)]"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                        ) : null}
                      </button>
                    )
                  })
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
