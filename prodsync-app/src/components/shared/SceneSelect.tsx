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
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, Clapperboard, Loader2, Search, X } from 'lucide-react'
import { useTheme } from '@/components/theme/ThemeProvider'
import {
  SCENE_STATUS_META,
  formatSceneOptionLabel,
  formatSceneShortCode,
  type ScriptSceneRecord,
} from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'
import { cn } from '@/utils'

export interface SceneSelectionValue {
  sceneId: string | null
  sceneLabel: string
  sceneNumber: string
}

interface SceneSelectProps {
  projectId: string | null | undefined
  value?: string | null
  sceneLabel?: string | null
  onChange: (selection: SceneSelectionValue) => void
  placeholder?: string
  allowManualText?: boolean
  clearable?: boolean
  disabled?: boolean
  size?: 'sm' | 'md'
  className?: string
  triggerClassName?: string
  ariaLabel?: string
  id?: string
}

export function SceneSelect({
  projectId,
  value,
  sceneLabel,
  onChange,
  placeholder = 'Select or enter scene...',
  allowManualText = true,
  clearable = true,
  disabled = false,
  size = 'md',
  className,
  triggerClassName,
  ariaLabel = 'Scene selector',
  id,
}: SceneSelectProps) {
  const { reducedMotion } = useTheme()
  const [open, setOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const listboxId = useId()

  const scenesQuery = useQuery({
    queryKey: ['screenplay-scenes', projectId ?? 'none'],
    queryFn: () => screenplayService.listScenes(projectId!),
    enabled: Boolean(projectId),
    staleTime: 60_000,
    retry: 1,
  })

  const scenes = useMemo(() => {
    const raw = scenesQuery.data?.scenes ?? []
    return raw.filter(scene => scene.status !== 'omitted')
  }, [scenesQuery.data?.scenes])

  const selectedScene = useMemo(() => {
    if (value) {
      return scenes.find(scene => scene.id === value) ?? null
    }
    if (sceneLabel?.trim()) {
      const normalized = sceneLabel.trim().toUpperCase().replace(/^SC\s*/i, '')
      return scenes.find(scene => {
        const scNum = scene.sceneNumber.trim().toUpperCase().replace(/^SC\s*/i, '')
        return scNum === normalized || formatSceneOptionLabel(scene).toLowerCase() === sceneLabel.trim().toLowerCase()
      }) ?? null
    }
    return null
  }, [sceneLabel, scenes, value])

  const activeWorkingScene = useMemo(
    () => scenes.find(scene => scene.status === 'in_progress') ?? null,
    [scenes],
  )

  const filteredScenes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return scenes
    return scenes.filter(scene => {
      const label = formatSceneOptionLabel(scene).toLowerCase()
      return (
        label.includes(q)
        || scene.sceneNumber.toLowerCase().includes(q)
        || scene.slugline.toLowerCase().includes(q)
        || (scene.locationName ?? '').toLowerCase().includes(q)
        || scene.characters.some(c => c.toLowerCase().includes(q))
      )
    })
  }, [scenes, searchQuery])

  const onSetMatches = useMemo(
    () => filteredScenes.filter(scene => scene.status === 'in_progress'),
    [filteredScenes],
  )
  const otherScenes = useMemo(
    () => filteredScenes.filter(scene => scene.status !== 'in_progress'),
    [filteredScenes],
  )

  const [popoverStyle, setPopoverStyle] = useState<{
    top: number
    left: number
    width: number
    placement: 'bottom' | 'top'
  } | null>(null)

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const viewportHeight = window.innerHeight
    const viewportWidth = window.innerWidth
    const spaceBelow = viewportHeight - rect.bottom
    const spaceAbove = rect.top
    const estimatedHeight = 320
    const placement: 'bottom' | 'top' =
      spaceBelow >= Math.min(estimatedHeight, 220) || spaceBelow >= spaceAbove
        ? 'bottom'
        : 'top'
    const width = Math.min(Math.max(rect.width, 280), viewportWidth - 16)
    const left = Math.min(Math.max(8, rect.left), viewportWidth - width - 8)
    const top = placement === 'bottom' ? rect.bottom + 6 : rect.top - 6
    setPopoverStyle({ top, left, width, placement })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [open, updatePosition])

  const closePopover = useCallback(() => {
    setOpen(false)
    setSearchQuery('')
  }, [])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true })
    }, 15)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return
      }
      closePopover()
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closePopover()
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [open, closePopover])

  const handleSelectScene = (scene: ScriptSceneRecord) => {
    onChange({
      sceneId: scene.id,
      sceneLabel: formatSceneOptionLabel(scene),
      sceneNumber: formatSceneShortCode(scene.sceneNumber),
    })
    closePopover()
    triggerRef.current?.focus()
  }

  const handleUseManual = (rawText: string) => {
    const trimmed = rawText.trim()
    if (!trimmed) return
    onChange({
      sceneId: null,
      sceneLabel: trimmed,
      sceneNumber: trimmed,
    })
    closePopover()
    triggerRef.current?.focus()
  }

  const handleClear = (event: React.MouseEvent) => {
    event.stopPropagation()
    onChange({ sceneId: null, sceneLabel: '', sceneNumber: '' })
  }

  const displayLabel = selectedScene
    ? formatSceneOptionLabel(selectedScene)
    : sceneLabel?.trim() || ''

  const hasExactMatch = Boolean(
    searchQuery.trim()
      && filteredScenes.some(
        scene =>
          scene.sceneNumber.toLowerCase() === searchQuery.trim().toLowerCase()
          || formatSceneOptionLabel(scene).toLowerCase() === searchQuery.trim().toLowerCase(),
      ),
  )

  return (
    <div className={cn('relative w-full', className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (disabled) return
          if (open) {
            closePopover()
          } else {
            setOpen(true)
          }
        }}
        className={cn(
          'flex w-full items-center justify-between gap-2 rounded-lg border text-left transition-colors',
          'border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]',
          'hover:border-[color:var(--app-border-strong)]',
          'focus:outline-none focus-visible:border-[color:var(--app-accent)] focus-visible:ring-2 focus-visible:ring-[color:var(--app-accent)]/20',
          'disabled:cursor-not-allowed disabled:opacity-55',
          size === 'sm' ? 'h-8 px-2.5 text-[12.5px]' : 'h-9 px-3 text-[13.5px]',
          open && 'border-[color:var(--app-accent)] ring-2 ring-[color:var(--app-accent)]/20',
          triggerClassName,
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {selectedScene ? (
            <span
              className={cn('h-2 w-2 shrink-0 rounded-full', SCENE_STATUS_META[selectedScene.status].dotClass)}
              aria-hidden="true"
            />
          ) : null}
          <span
            className={cn(
              'truncate',
              displayLabel ? 'text-[color:var(--app-text)]' : 'text-[color:var(--app-muted)]',
            )}
          >
            {displayLabel || placeholder}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {clearable && displayLabel && !disabled ? (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear selected scene"
              onClick={handleClear}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-[color:var(--app-muted)] hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </span>
          ) : null}
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 text-[color:var(--app-muted)]',
              !reducedMotion && 'transition-transform duration-150',
              open && 'rotate-180',
            )}
            aria-hidden="true"
          />
        </span>
      </button>

      {open && popoverStyle && typeof document !== 'undefined'
        ? createPortal(
          <div
            ref={popoverRef}
            id={listboxId}
            role="listbox"
            style={{
              position: 'fixed',
              left: popoverStyle.left,
              top: popoverStyle.top,
              width: popoverStyle.width,
              transform: popoverStyle.placement === 'top' ? 'translateY(-100%)' : 'translateY(0)',
            }}
            className={cn(
              'z-[140] overflow-hidden rounded-xl border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)] shadow-xl',
              !reducedMotion && 'animate-in fade-in-0 zoom-in-95 duration-100',
            )}
          >
            <div className="border-b border-[color:var(--app-hairline)] p-2">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[color:var(--app-muted)]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && allowManualText && searchQuery.trim() && filteredScenes.length === 0) {
                      e.preventDefault()
                      handleUseManual(searchQuery)
                    }
                  }}
                  placeholder={scenes.length > 0 ? 'Search scene number, slugline, or cast...' : 'Type a scene number (e.g. SC 04)...'}
                  className="h-8 w-full rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] pl-8 pr-3 text-[12.5px] text-[color:var(--app-text)] placeholder:text-[color:var(--app-muted)] focus:border-[color:var(--app-accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto p-1.5 settings-scrollbar">
              {scenesQuery.isLoading ? (
                <div className="flex items-center justify-center gap-2 py-6 text-[12.5px] text-[color:var(--app-muted)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Loading synced scenes...</span>
                </div>
              ) : null}

              {!scenesQuery.isLoading && scenes.length === 0 ? (
                <div className="space-y-2.5 px-2.5 py-3 text-[12px] leading-relaxed text-[color:var(--app-muted)]">
                  <div className="flex items-start gap-2">
                    <Clapperboard className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[color:var(--app-accent)]" />
                    <p>
                      No script uploaded yet. Upload a script in Direction &amp; Screenplay or type a scene number.
                    </p>
                  </div>
                  {projectId ? (
                    <Link
                      to={`/projects/${projectId}/screenplay?tab=scripts`}
                      onClick={() => setOpen(false)}
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[color:var(--app-accent)] hover:underline"
                    >
                      Open Direction &amp; Screenplay
                    </Link>
                  ) : null}
                </div>
              ) : null}

              {!scenesQuery.isLoading && onSetMatches.length > 0 ? (
                <div className="mb-1">
                  <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-600 dark:text-emerald-400">
                    On Set Now
                  </p>
                  {onSetMatches.map(scene => (
                    <SceneOptionRow
                      key={scene.id}
                      scene={scene}
                      selected={selectedScene?.id === scene.id}
                      onSelect={handleSelectScene}
                    />
                  ))}
                </div>
              ) : null}

              {!scenesQuery.isLoading && otherScenes.length > 0 ? (
                <div>
                  {activeWorkingScene && onSetMatches.length > 0 ? (
                    <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                      All Scenes
                    </p>
                  ) : null}
                  {otherScenes.map(scene => (
                    <SceneOptionRow
                      key={scene.id}
                      scene={scene}
                      selected={selectedScene?.id === scene.id}
                      onSelect={handleSelectScene}
                    />
                  ))}
                </div>
              ) : null}

              {!scenesQuery.isLoading && scenes.length > 0 && filteredScenes.length === 0 ? (
                <p className="px-2.5 py-3 text-center text-[12px] text-[color:var(--app-muted)]">
                  No matching synced scenes.
                </p>
              ) : null}

              {allowManualText && searchQuery.trim() && !hasExactMatch ? (
                <button
                  type="button"
                  onClick={() => handleUseManual(searchQuery)}
                  className="mt-1 flex w-full items-center justify-between rounded-lg border border-dashed border-[color:var(--app-border)] px-2.5 py-2 text-left text-[12.5px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-muted)]"
                >
                  <span className="truncate">Use custom scene: &quot;{searchQuery.trim()}&quot;</span>
                  <span className="shrink-0 text-[11px] text-[color:var(--app-muted)]">Manual</span>
                </button>
              ) : null}
            </div>
          </div>,
          document.body,
        )
        : null}
    </div>
  )
}

function SceneOptionRow({
  scene,
  selected,
  onSelect,
}: {
  scene: ScriptSceneRecord
  selected: boolean
  onSelect: (scene: ScriptSceneRecord) => void
}) {
  const statusMeta = SCENE_STATUS_META[scene.status]
  const label = formatSceneOptionLabel(scene)
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={() => onSelect(scene)}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 ease-out',
        selected
          ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
          : 'text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-muted)]',
      )}
    >
      <span className={cn('h-2 w-2 shrink-0 rounded-full', statusMeta.dotClass)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] font-medium">{label}</p>
        <p className="truncate text-[11px] text-[color:var(--app-muted)]">
          {statusMeta.label}
          {scene.characters.length > 0 ? ` · ${scene.characters.slice(0, 3).join(', ')}` : ''}
        </p>
      </div>
      {selected ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
    </button>
  )
}

export interface MultiSceneSelectionValue {
  sceneIds: string[]
  sceneId: string | null
  sceneLabel: string
}

export function MultiSceneSelect({
  projectId,
  values = [],
  sceneLabel,
  onChange,
  placeholder = 'Add synced scenes...',
  disabled = false,
  className,
}: {
  projectId: string | null | undefined
  values?: string[]
  sceneLabel?: string | null
  onChange: (selection: MultiSceneSelectionValue) => void
  placeholder?: string
  disabled?: boolean
  className?: string
}) {
  const scenesQuery = useQuery({
    queryKey: ['screenplay-scenes', projectId ?? 'none'],
    queryFn: () => screenplayService.listScenes(projectId!),
    enabled: Boolean(projectId),
    staleTime: 60_000,
    retry: 1,
  })

  const scenes = useMemo(
    () => (scenesQuery.data?.scenes ?? []).filter(s => s.status !== 'omitted'),
    [scenesQuery.data?.scenes],
  )

  const selectedScenes = useMemo(
    () => values.map(id => scenes.find(s => s.id === id)).filter((s): s is ScriptSceneRecord => Boolean(s)),
    [scenes, values],
  )

  const emitSelection = (nextIds: string[], fallbackLabel?: string) => {
    const unique = Array.from(new Set(nextIds))
    const labels = unique
      .map(id => scenes.find(s => s.id === id))
      .filter((s): s is ScriptSceneRecord => Boolean(s))
      .map(s => formatSceneShortCode(s.sceneNumber))
    onChange({
      sceneIds: unique,
      sceneId: unique[0] ?? null,
      sceneLabel: labels.join(', ') || fallbackLabel || '',
    })
  }

  return (
    <div className={cn('space-y-2', className)}>
      <SceneSelect
        projectId={projectId}
        value={null}
        sceneLabel=""
        placeholder={selectedScenes.length > 0 ? `${selectedScenes.length} scene(s) linked · Add another...` : placeholder}
        disabled={disabled}
        clearable={false}
        allowManualText={selectedScenes.length === 0}
        onChange={sel => {
          if (sel.sceneId) {
            if (values.includes(sel.sceneId)) {
              emitSelection(values.filter(id => id !== sel.sceneId))
            } else {
              emitSelection([...values, sel.sceneId])
            }
          } else if (sel.sceneLabel) {
            onChange({ sceneIds: [], sceneId: null, sceneLabel: sel.sceneLabel })
          }
        }}
      />
      {selectedScenes.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {selectedScenes.map(scene => (
            <span
              key={scene.id}
              className="inline-flex items-center gap-1.5 rounded-md bg-[color:var(--app-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-text)]"
            >
              <span
                className={cn('h-1.5 w-1.5 rounded-full', SCENE_STATUS_META[scene.status].dotClass)}
                aria-hidden="true"
              />
              <span>{formatSceneShortCode(scene.sceneNumber)}</span>
              {!disabled ? (
                <button
                  type="button"
                  onClick={() => emitSelection(values.filter(id => id !== scene.id))}
                  aria-label={`Remove ${formatSceneShortCode(scene.sceneNumber)}`}
                  className="cursor-pointer text-[color:var(--app-muted)] transition-colors hover:text-[color:var(--app-text)]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : sceneLabel ? (
        <p className="text-[11px] text-[color:var(--app-muted)]">Manual scene: {sceneLabel}</p>
      ) : null}
    </div>
  )
}
