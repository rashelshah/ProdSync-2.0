import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MoreVertical } from 'lucide-react'
import { cn } from '@/utils'

export interface ActionMenuItem {
  id: string
  label: string
  icon?: ReactNode
  onSelect: () => void
  destructive?: boolean
  disabled?: boolean
  dividerBefore?: boolean
}

export interface ActionMenuProps {
  items: ActionMenuItem[]
  triggerLabel?: string
  triggerIcon?: ReactNode
  triggerClassName?: string
  menuClassName?: string
  align?: 'left' | 'right'
  disabled?: boolean
}

export function ActionMenu({
  items,
  triggerLabel = 'Open actions menu',
  triggerIcon,
  triggerClassName,
  menuClassName,
  align = 'right',
  disabled = false,
}: ActionMenuProps) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState<number>(-1)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const menuId = useId()

  const enabledIndices = items
    .map((item, idx) => (!item.disabled ? idx : -1))
    .filter((idx) => idx !== -1)

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false)
    setActiveIndex(-1)
    if (restoreFocus) {
      triggerRef.current?.focus()
    }
  }, [])

  const openMenu = useCallback(
    (initialHighlight = -1) => {
      if (disabled || items.length === 0) return
      setOpen(true)
      setActiveIndex(initialHighlight)
    },
    [disabled, items.length],
  )

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !menuRef.current) {
      return
    }

    const triggerRect = triggerRef.current.getBoundingClientRect()
    const menuEl = menuRef.current
    const menuRect = menuEl.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const margin = 8
    const gap = 4

    const fitsBelow = triggerRect.bottom + gap + menuRect.height <= vh - margin
    const fitsAbove = triggerRect.top - gap - menuRect.height >= margin
    const placeAbove = !fitsBelow && fitsAbove

    let top = placeAbove
      ? triggerRect.top - gap - menuRect.height
      : triggerRect.bottom + gap

    if (!placeAbove && !fitsBelow) {
      top = Math.max(margin, vh - menuRect.height - margin)
    }

    let left = align === 'right' ? triggerRect.right - menuRect.width : triggerRect.left
    left = Math.min(Math.max(left, margin), Math.max(margin, vw - menuRect.width - margin))

    menuEl.style.top = `${Math.round(top)}px`
    menuEl.style.left = `${Math.round(left)}px`
    menuEl.style.transformOrigin = placeAbove
      ? align === 'right'
        ? 'bottom right'
        : 'bottom left'
      : align === 'right'
        ? 'top right'
        : 'top left'
    menuEl.style.opacity = '1'
    menuEl.style.transform = 'scale(1)'
  }, [align, items.length, open])

  useEffect(() => {
    if (!open) return undefined

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null
      if (
        (triggerRef.current && triggerRef.current.contains(target)) ||
        (menuRef.current && menuRef.current.contains(target))
      ) {
        return
      }
      closeMenu(false)
    }

    const handleScroll = (event: Event) => {
      const target = event.target as Node | null
      if (menuRef.current && target && menuRef.current.contains(target)) {
        return
      }
      closeMenu(false)
    }

    const handleResize = () => {
      closeMenu(false)
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        closeMenu(true)
        return
      }

      if (event.key === 'Tab') {
        closeMenu(false)
        return
      }

      if (enabledIndices.length === 0) return

      if (event.key === 'ArrowDown') {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex((current) => {
          const pos = enabledIndices.indexOf(current)
          if (pos === -1 || pos === enabledIndices.length - 1) {
            return enabledIndices[0] ?? -1
          }
          return enabledIndices[pos + 1] ?? -1
        })
        return
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex((current) => {
          const pos = enabledIndices.indexOf(current)
          if (pos <= 0) {
            return enabledIndices[enabledIndices.length - 1] ?? -1
          }
          return enabledIndices[pos - 1] ?? -1
        })
        return
      }

      if (event.key === 'Home') {
        event.preventDefault()
        setActiveIndex(enabledIndices[0] ?? -1)
        return
      }

      if (event.key === 'End') {
        event.preventDefault()
        setActiveIndex(enabledIndices[enabledIndices.length - 1] ?? -1)
        return
      }

      if (event.key === 'Enter' && activeIndex >= 0) {
        const selected = items[activeIndex]
        if (selected && !selected.disabled) {
          event.preventDefault()
          event.stopPropagation()
          closeMenu(false)
          selected.onSelect()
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
  }, [activeIndex, closeMenu, enabledIndices, items, open])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(event) => {
          event.stopPropagation()
          if (open) {
            closeMenu(false)
          } else {
            openMenu(-1)
          }
        }}
        onKeyDown={(event) => {
          if (!open && (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            event.stopPropagation()
            openMenu(enabledIndices[0] ?? -1)
          }
        }}
        className={cn(
          'inline-flex h-7 w-7 items-center justify-center rounded-md border border-[color:var(--app-border)] bg-transparent text-[color:var(--app-muted)] transition-colors hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--app-accent)]/30 disabled:pointer-events-none disabled:opacity-45',
          open && 'border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-muted)] text-[color:var(--app-text)]',
          triggerClassName,
        )}
      >
        {triggerIcon ?? <MoreVertical className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />}
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              aria-label={triggerLabel}
              onClick={(event) => event.stopPropagation()}
              style={{
                position: 'fixed',
                top: -9999,
                left: -9999,
                opacity: 0,
                transform: 'scale(0.96)',
              }}
              className={cn(
                'z-[110] min-w-[176px] max-w-[248px] rounded-xl border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)] p-1 shadow-xl backdrop-blur-md transition-[opacity,transform] duration-120 ease-out',
                menuClassName,
              )}
            >
              {items.map((item, idx) => {
                const isActive = idx === activeIndex
                return (
                  <div key={item.id}>
                    {item.dividerBefore && idx > 0 ? (
                      <div className="my-1 border-t border-[color:var(--app-hairline)]" role="separator" />
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={(event) => {
                        event.stopPropagation()
                        if (item.disabled) return
                        closeMenu(false)
                        item.onSelect()
                      }}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-40',
                        item.destructive
                          ? isActive
                            ? 'bg-[color:var(--app-danger-soft)] text-red-500 dark:text-red-400'
                            : 'text-red-500 hover:bg-[color:var(--app-danger-soft)] dark:text-red-400'
                          : isActive
                            ? 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-text)]'
                            : 'text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-muted)]',
                      )}
                    >
                      {item.icon ? (
                        <span
                          className={cn(
                            'flex h-3.5 w-3.5 shrink-0 items-center justify-center',
                            item.destructive
                              ? 'text-red-500 dark:text-red-400'
                              : 'text-[color:var(--app-muted)]',
                          )}
                        >
                          {item.icon}
                        </span>
                      ) : null}
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    </button>
                  </div>
                )
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
