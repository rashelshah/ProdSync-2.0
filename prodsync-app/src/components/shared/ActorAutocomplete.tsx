import { useEffect, useMemo, useRef, useState } from 'react'
import { FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { cn } from '@/utils'

export interface AutocompleteSuggestion {
  name: string
  secondary?: string
}

export function ActorAutocomplete({
  value,
  onChange,
  suggestions,
  onSelectSuggestion,
  placeholder,
  disabled = false,
  ariaLabel,
  id,
}: {
  value: string
  onChange: (nextValue: string) => void
  suggestions: AutocompleteSuggestion[]
  onSelectSuggestion?: (suggestion: AutocompleteSuggestion) => void
  placeholder?: string
  disabled?: boolean
  ariaLabel?: string
  id?: string
}) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const filtered = useMemo(() => {
    const query = value.trim().toLowerCase()
    const matches = query
      ? suggestions.filter(
          (item) =>
            item.name.toLowerCase().includes(query) ||
            (item.secondary ?? '').toLowerCase().includes(query),
        )
      : suggestions
    return matches.slice(0, 8)
  }, [suggestions, value])

  useEffect(() => {
    if (!open) return undefined

    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
        setActiveIndex(-1)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [open])

  function chooseSuggestion(item: AutocompleteSuggestion) {
    onChange(item.name)
    onSelectSuggestion?.(item)
    setOpen(false)
    setActiveIndex(-1)
  }

  return (
    <div ref={containerRef} className="relative w-full">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open && filtered.length > 0}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onFocus={() => {
          if (filtered.length > 0) setOpen(true)
        }}
        onChange={(event) => {
          onChange(event.target.value)
          setOpen(true)
          setActiveIndex(-1)
        }}
        onKeyDown={(event) => {
          if (!open || filtered.length === 0) {
            if (event.key === 'ArrowDown' && filtered.length > 0) {
              setOpen(true)
              setActiveIndex(0)
            }
            return
          }

          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setActiveIndex((prev) => (prev + 1) % filtered.length)
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length)
          } else if (event.key === 'Enter' && activeIndex >= 0 && activeIndex < filtered.length) {
            event.preventDefault()
            const picked = filtered[activeIndex]
            if (picked) chooseSuggestion(picked)
          } else if (event.key === 'Escape') {
            event.stopPropagation()
            setOpen(false)
            setActiveIndex(-1)
          }
        }}
        className={FORM_INPUT_CLASS}
      />

      {open && filtered.length > 0 ? (
        <ul
          role="listbox"
          className="settings-scrollbar absolute left-0 right-0 top-[calc(100%+4px)] z-50 max-h-52 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-1 shadow-xl dark:border-white/[0.1] dark:bg-[#141418]"
        >
          {filtered.map((item, idx) => (
            <li key={`${item.name}-${item.secondary ?? ''}`}>
              <button
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                onMouseDown={(event) => {
                  event.preventDefault()
                  chooseSuggestion(item)
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px] transition-colors',
                  idx === activeIndex
                    ? 'bg-orange-500/15 text-orange-600 dark:text-orange-300'
                    : 'text-zinc-800 hover:bg-zinc-100 dark:text-neutral-200 dark:hover:bg-white/[0.05]',
                )}
              >
                <span className="truncate font-medium">{item.name}</span>
                {item.secondary ? (
                  <span className="shrink-0 truncate text-[11.5px] text-zinc-500 dark:text-neutral-400">
                    {item.secondary}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
