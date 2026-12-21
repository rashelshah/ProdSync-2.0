import { memo, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  Check, ChevronRight, ChevronsDownUp, ChevronsUpDown, Clapperboard, Copy, DollarSign, Euro, FileText, Filter, GripVertical, Hash, IdCard,
  IndianRupee, Pencil, Plus, Search, StickyNote, Table2, Tag, Trash2, Undo2, type LucideIcon,
} from 'lucide-react'
import { SceneSelect } from '@/components/shared/SceneSelect'
import { showError, showSuccess } from '@/lib/toast'
import { accountCode, parseCell, pasteBlock, writeCell, type SheetColumn, type SheetLine, type SheetSection } from '@/modules/projects/utils/budgetSheetGrid'
import { cn, formatCurrency } from '@/utils'
import type { ProjectCurrency } from '@/types'

const ACTIONS_WIDTH = 104
const currencyIcons: Record<ProjectCurrency, LucideIcon> = { INR: IndianRupee, USD: DollarSign, EUR: Euro }

type Value = string | number | boolean
type CellRef = { line: string; col: string }
type Commit = (raw: string, move: 'down' | 'left' | 'right' | null) => void

const isNumeric = (kind: SheetColumn<SheetLine>['kind']) => kind === 'number' || kind === 'money' || kind === 'total'
const cellClass = (kind: SheetColumn<SheetLine>['kind'], index: number) =>
  cn(index === 0 && 'sheet-pin-2', isNumeric(kind) && 'sheet-num', kind === 'total' && 'tone-estimate')

function show(kind: SheetColumn<SheetLine>['kind'], value: unknown, currency: ProjectCurrency) {
  if (kind === 'money' || kind === 'total') return formatCurrency(Number(value) || 0, currency, 2)
  if (kind === 'number') return (Number(value) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })
  return String(value ?? '')
}

export function SheetHeadCell({ icon: Icon, children, className, title }: { icon?: LucideIcon; children?: ReactNode; className?: string; title?: string }) {
  return (
    <th scope="col" className={className} title={title}>
      <span className="inline-flex items-center gap-2 align-middle">
        {Icon ? <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> : null}
        {children}
      </span>
    </th>
  )
}

interface BudgetSheetProps<L extends SheetLine> {
  title: string
  projectId?: string | null
  /** First digit of the account codes on this sheet. */
  series: number
  sections: SheetSection<L>[]
  /** First column is the description; it stays pinned. */
  columns: SheetColumn<L>[]
  lineTotal: (line: L) => number
  newLine: () => L
  currency: ProjectCurrency
  onChange: (sections: SheetSection<L>[]) => void
  /** One section shown as a plain list of rows, without department rows. */
  flat?: boolean
  lineLabel: string
  storageKey: string
  sceneFilterId?: string | null
}

export function BudgetSheet<L extends SheetLine>({
  title, projectId, series, sections, columns, lineTotal, newLine, currency, onChange, flat = false, lineLabel, storageKey, sceneFilterId,
}: BudgetSheetProps<L>) {
  const [active, setActive] = useState<CellRef | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [fillTo, setFillTo] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [hideEmpty, setHideEmpty] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [history, setHistory] = useState<SheetSection<L>[][]>([])
  const [collapsed, setCollapsed] = useState<string[]>(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(storageKey) ?? 'null')
      if (Array.isArray(stored)) return stored
    } catch { /* unreadable preference: fall through to the default */ }
    // First visit: open the departments that already carry numbers (or just the first one).
    const used = sections.filter(section => section.lines.some(line => lineTotal(line) !== 0))
    const open = used.length > 0 ? used : sections.slice(0, 1)
    return sections.filter(section => !open.includes(section)).map(section => section.id)
  })
  const tableRef = useRef<HTMLTableElement>(null)
  const refocusRef = useRef(false)

  const needle = query.trim().toLowerCase()
  const shown = useMemo(() => sections.map((section, sectionIndex) => {
    const nameMatches = needle !== '' && !flat && section.name.toLowerCase().includes(needle)
    return {
      section,
      acct: accountCode(series, sectionIndex + 1),
      open: flat || needle !== '' || Boolean(sceneFilterId) || !collapsed.includes(section.id),
      lines: section.lines
        .map((line, index) => ({ line, acct: flat ? accountCode(series, index + 1) : accountCode(series, sectionIndex + 1, index + 1) }))
        .filter(({ line }) => (!sceneFilterId || line.sceneId === sceneFilterId || (Array.isArray(line.sceneIds) && line.sceneIds.includes(sceneFilterId)))
          && (!hideEmpty || lineTotal(line) !== 0)
          && (!needle || nameMatches || columns.some(column => (column.kind === 'text' || column.kind === 'scene') && String(line[column.key] ?? '').toLowerCase().includes(needle)))),
    }
  }).filter(item => (!needle && !hideEmpty && !sceneFilterId) || item.lines.length > 0), [collapsed, columns, flat, hideEmpty, lineTotal, needle, sceneFilterId, sections, series])
  const rows = useMemo(() => shown.flatMap(item => item.open ? item.lines.map(({ line }) => ({ line, sectionId: item.section.id })) : []), [shown])

  const activeRow = active ? rows.findIndex(row => row.line.id === active.line) : -1
  const activeCol = active ? columns.findIndex(column => column.key === active.col) : -1
  const fillRow = fillTo ? rows.findIndex(row => row.line.id === fillTo) : -1

  // Focus follows the active cell only after a keyboard move, never when someone clicks away to another control.
  useLayoutEffect(() => {
    if (!refocusRef.current) return
    refocusRef.current = false
    tableRef.current?.querySelector<HTMLElement>('td.is-active')?.focus()
  })

  function saveCollapsed(next: string[]) {
    setCollapsed(next)
    window.localStorage.setItem(storageKey, JSON.stringify(next))
  }

  function commit(next: SheetSection<L>[]) {
    setHistory(current => [...current.slice(-49), sections])
    onChange(next)
  }

  function undo() {
    const previous = history[history.length - 1]
    if (!previous) return
    setHistory(history.slice(0, -1))
    setEditing(null)
    onChange(previous)
  }

  const editLines = (sectionId: string, edit: (lines: L[]) => L[]) =>
    commit(sections.map(section => section.id === sectionId ? { ...section, lines: edit(section.lines) } : section))

  function writeCells(lineIds: string[], column: SheetColumn<L>, value: Value | undefined) {
    const ids = new Set(lineIds)
    let changed = false
    const next = sections.map(section => {
      const lines = section.lines.map(line => ids.has(line.id) ? writeCell(line, column, value) : line)
      if (lines.every((line, index) => line === section.lines[index])) return section
      changed = true
      return { ...section, lines }
    })
    if (changed) commit(next)
  }

  function writeScenePatch(lineId: string, sel: { sceneId: string | null; sceneLabel: string }) {
    const next = sections.map(section => {
      const lines = section.lines.map(line =>
        line.id === lineId
          ? { ...line, sceneId: sel.sceneId, ...(Array.isArray(line.sceneIds) ? { sceneIds: sel.sceneId ? [sel.sceneId] : [] } : {}), sceneLabel: sel.sceneLabel || null }
          : line,
      )
      return lines.every((line, index) => line === section.lines[index]) ? section : { ...section, lines }
    })
    commit(next)
  }

  function select(row: number, col: number) {
    const target = rows[Math.min(Math.max(row, 0), rows.length - 1)]
    const column = columns[Math.min(Math.max(col, 0), columns.length - 1)]
    if (!target || !column) return
    refocusRef.current = true
    setEditing(null)
    setActive({ line: target.line.id, col: column.key })
  }

  function startEdit(initial?: string) {
    const column = columns[activeCol]
    const line = rows[activeRow]?.line
    if (!column || !line || column.kind === 'total') return
    if (column.kind === 'check') writeCells([line.id], column, !line[column.key])
    else setEditing(initial ?? String(line[column.key] ?? ''))
  }

  const commitEdit: Commit = (raw, move) => {
    const column = columns[activeCol]
    const line = rows[activeRow]?.line
    setEditing(null)
    if (column && line) {
      const value = parseCell(column, raw)
      if (value === undefined) showError(column.min ? `${column.label} needs a number of ${column.min} or more.` : `${column.label} needs a number.`)
      else writeCells([line.id], column, value)
    }
    if (move) select(activeRow + (move === 'down' ? 1 : 0), activeCol + (move === 'left' ? -1 : move === 'right' ? 1 : 0))
  }

  function addLine(sectionId: string) {
    const line = newLine()
    setQuery('')
    setHideEmpty(false)
    saveCollapsed(collapsed.filter(id => id !== sectionId))
    editLines(sectionId, lines => [...lines, line])
    setActive({ line: line.id, col: columns[0].key })
    setEditing(String(line[columns[0].key] ?? ''))
  }

  function addSection() {
    const names = new Set(sections.map(section => section.name.trim().toLowerCase()))
    let name = 'Custom Department'
    for (let suffix = 2; names.has(name.toLowerCase()); suffix += 1) name = `Custom Department ${suffix}`
    const id = `dept-custom-${crypto.randomUUID()}`
    setQuery('')
    setHideEmpty(false)
    commit([...sections, { id, name, moduleKey: 'custom', isCustom: true, sortOrder: sections.length, lines: [] }])
    setRenaming(id)
  }

  function renameSection(sectionId: string, raw: string) {
    setRenaming(null)
    const name = raw.trim()
    if (sections.find(section => section.id === sectionId)?.name === name) return
    if (!name) showError('Department name cannot be empty.')
    else if (sections.some(section => section.id !== sectionId && section.name.trim().toLowerCase() === name.toLowerCase())) showError('Department names must be unique.')
    else commit(sections.map(section => section.id === sectionId ? { ...section, name } : section))
  }

  function moveLine(sectionId: string, from: string, to: string) {
    editLines(sectionId, lines => arrayMove(lines, lines.findIndex(line => line.id === from), lines.findIndex(line => line.id === to)))
  }

  function runAction(action: string, sectionId: string, lineId: string) {
    if (action === 'toggle') saveCollapsed(collapsed.includes(sectionId) ? collapsed.filter(id => id !== sectionId) : [...collapsed, sectionId])
    if (action === 'rename') setRenaming(sectionId)
    if (action === 'add-line') addLine(sectionId)
    if (action === 'delete-section') {
      const name = sections.find(section => section.id === sectionId)?.name
      commit(sections.filter(section => section.id !== sectionId))
      showSuccess(`${name} deleted. Use Undo to bring it back.`)
    }
    if (action === 'delete-line') editLines(sectionId, lines => lines.filter(line => line.id !== lineId))
    if (action === 'duplicate-line') {
      editLines(sectionId, lines => lines.flatMap(line => line.id === lineId ? [line, { ...line, ...columns[0].extra, id: crypto.randomUUID() }] : [line]))
    }
  }

  // One set of handlers on the table instead of closures on every cell, so untouched rows never re-render.
  function handleClick(event: MouseEvent<HTMLTableElement>) {
    const target = event.target as HTMLElement
    const button = target.closest<HTMLElement>('[data-action]')
    if (button) {
      runAction(button.dataset.action!, button.dataset.section ?? '', button.dataset.id ?? '')
      return
    }
    const cell = target.closest<HTMLElement>('td[data-line]')
    if (!cell || target.closest('input, button, [role="combobox"], .sheet-handle')) return
    const next = { line: cell.dataset.line!, col: cell.dataset.col! }
    const column = columns.find(item => item.key === next.col)
    if (column?.kind === 'scene') {
      setEditing(null)
      setActive(next)
      return
    }
    if (column?.kind === 'check' || (active?.line === next.line && active.col === next.col)) {
      if (column?.kind === 'check') {
        const line = rows.find(row => row.line.id === next.line)?.line
        setEditing(null)
        if (line) writeCells([line.id], column, !line[column.key])
      } else startEdit()
    }
    setActive(next)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTableElement>) {
    const cell = event.target as HTMLElement
    if (!cell.matches('td[data-line]')) return
    if (activeRow < 0) {
      // Tabbed into the sheet: the first key press picks the cell up.
      if (event.key === 'Tab') return
      event.preventDefault()
      setActive({ line: cell.dataset.line!, col: cell.dataset.col! })
      return
    }
    const column = columns[activeCol]
    const { line, sectionId } = rows[activeRow]
    const command = event.metaKey || event.ctrlKey
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key]

    if (command && event.key.toLowerCase() === 'z') undo()
    else if (command) return
    else if (event.altKey && step?.[0]) {
      const neighbour = rows[activeRow + step[0]]
      if (neighbour?.sectionId === sectionId) {
        moveLine(sectionId, line.id, neighbour.line.id)
        refocusRef.current = true
      }
    } else if (step) select(activeRow + step[0], activeCol + step[1])
    else if (event.key === 'Tab') {
      const next = activeCol + (event.shiftKey ? -1 : 1)
      const wraps = next < 0 ? -1 : next >= columns.length ? 1 : 0
      if (!rows[activeRow + wraps]) return // let Tab leave the sheet at either end
      select(activeRow + wraps, wraps ? (wraps > 0 ? 0 : columns.length - 1) : next)
    } else if (event.key === 'Enter' || event.key === 'F2' || (event.key === ' ' && column.kind === 'check')) startEdit()
    else if (event.key === 'Backspace' || event.key === 'Delete') writeCells([line.id], column, parseCell(column, ''))
    else if (event.key.length === 1 && !event.altKey && column.kind !== 'check' && column.kind !== 'scene') startEdit(event.key)
    else return
    event.preventDefault()
  }

  function handleCopy(event: ClipboardEvent<HTMLTableElement>) {
    if (!(event.target as HTMLElement).matches('td[data-line]') || activeRow < 0) return
    const { line } = rows[activeRow]
    const column = columns[activeCol]
    event.clipboardData.setData('text/plain', String(column.kind === 'total' ? lineTotal(line) : line[column.key] ?? ''))
    event.preventDefault()
  }

  function handlePaste(event: ClipboardEvent<HTMLTableElement>) {
    if (!(event.target as HTMLElement).matches('td[data-line]') || !active || activeRow < 0) return
    event.preventDefault()
    const { sectionId } = rows[activeRow]
    const visible = rows.filter(row => row.sectionId === sectionId).map(row => row.line.id)
    editLines(sectionId, lines => pasteBlock(lines, visible, active, columns, event.clipboardData.getData('text/plain'), newLine))
  }

  // Dragging the corner handle copies the active cell up or down the column.
  function handlePointerDown(event: PointerEvent<HTMLTableElement>) {
    const handle = (event.target as HTMLElement).closest<HTMLElement>('.sheet-handle')
    if (!handle || activeRow < 0) return
    event.preventDefault()
    const column = columns[activeCol]
    const lineUnder = (pointer: globalThis.PointerEvent) =>
      document.elementFromPoint(pointer.clientX, pointer.clientY)?.closest('tr')?.querySelector<HTMLElement>('td[data-line]')?.dataset.line
    const onMove = (pointer: globalThis.PointerEvent) => setFillTo(current => lineUnder(pointer) ?? current)
    const finish = (pointer: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      setFillTo(null)
      const end = rows.findIndex(row => row.line.id === lineUnder(pointer))
      if (pointer.type === 'pointercancel' || end < 0) return
      const range = rows.slice(Math.min(activeRow, end), Math.max(activeRow, end) + 1).map(row => row.line.id)
      writeCells(range, column, rows[activeRow].line[column.key] as Value)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 120, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  function handleDragEnd({ active: dragged, over }: DragEndEvent) {
    if (!over || dragged.id === over.id) return
    const group = dragged.data.current?.group
    if (group !== 'sections') {
      moveLine(group, String(dragged.id), String(over.id))
      return
    }
    const index = (id: unknown) => sections.findIndex(section => section.id === id)
    commit(arrayMove(sections, index(dragged.id), index(over.id)))
  }

  const CurrencyIcon = currencyIcons[currency] ?? IndianRupee
  const columnIcon = (column: SheetColumn<L>, index: number): LucideIcon | undefined =>
    column.kind === 'check'
      ? undefined
      : column.kind === 'scene'
        ? Clapperboard
        : column.kind === 'number'
          ? Hash
          : column.kind !== 'text'
            ? CurrencyIcon
            : index === 0
              ? FileText
              : column.key === 'notes'
                ? StickyNote
                : Tag
  const allLines = sections.flatMap(section => section.lines)
  const sumCell = (column: SheetColumn<L>, lines: L[]) => column.kind === 'total'
    ? show('total', lines.reduce((sum, line) => sum + lineTotal(line), 0), currency)
    : column.sum ? show(column.kind, lines.reduce((sum, line) => sum + (Number(line[column.key]) || 0), 0), currency) : null
  const fixedWidth = ACTIONS_WIDTH + columns.slice(1).reduce((sum, column) => sum + (column.width ?? 120), 0)
  const allCollapsed = sections.length > 0 && sections.every(section => collapsed.includes(section.id))

  return (
    <div className="sheet-body">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-[color:var(--app-border)] px-3 py-2">
        <span className="mr-2 inline-flex shrink-0 items-center gap-2 text-[13px] font-semibold text-[color:var(--app-text)]">
          <Table2 className="h-4 w-4 text-emerald-500" strokeWidth={1.75} aria-hidden="true" />
          {title}
        </span>
        <button type="button" className="sheet-icon-btn" onClick={undo} disabled={history.length === 0} aria-label="Undo" title="Undo (Ctrl/Cmd + Z)">
          <Undo2 className="h-4 w-4" strokeWidth={1.75} />
        </button>
        <button type="button" className={cn('sheet-icon-btn', hideEmpty && 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent)]')} onClick={() => setHideEmpty(value => !value)} aria-pressed={hideEmpty} aria-label="Hide rows without an estimate" title="Hide rows without an estimate">
          <Filter className="h-4 w-4" strokeWidth={1.75} />
        </button>
        {flat ? null : (
          <button type="button" className="sheet-icon-btn" onClick={() => saveCollapsed(allCollapsed ? [] : sections.map(section => section.id))} aria-label={allCollapsed ? 'Expand all departments' : 'Collapse all departments'} title={allCollapsed ? 'Expand all' : 'Collapse all'}>
            {allCollapsed ? <ChevronsUpDown className="h-4 w-4" strokeWidth={1.75} /> : <ChevronsDownUp className="h-4 w-4" strokeWidth={1.75} />}
          </button>
        )}
        <label className="relative ml-1 min-w-0 flex-1 sm:flex-none">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-[color:var(--app-muted)]" strokeWidth={1.75} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search"
            aria-label={`Search ${title}`}
            className="h-8 w-full rounded-lg border border-[color:var(--app-border)] bg-transparent pl-8 pr-2 text-[13px] text-[color:var(--app-text)] outline-none placeholder:text-[color:var(--app-muted)] focus:border-[color:var(--app-border-strong)] sm:w-56"
          />
        </label>
        <button type="button" className="sheet-tool ml-auto" onClick={() => flat ? addLine(sections[0].id) : addSection()}>
          <Plus className="h-4 w-4" strokeWidth={1.75} />
          {flat ? `Add ${lineLabel}` : 'Add department'}
        </button>
      </div>

      <DndContext sensors={sensors} collisionDetection={sameGroup} onDragEnd={handleDragEnd}>
        <div className="sheet-scroll">
          <table
            ref={tableRef}
            role="grid"
            aria-label={title}
            className="sheet-table"
            style={{ minWidth: `calc(var(--sheet-acct) + var(--sheet-name) + ${fixedWidth}px)` }}
            onClick={handleClick}
            onKeyDown={handleKeyDown}
            onCopy={handleCopy}
            onPaste={handlePaste}
            onPointerDown={handlePointerDown}
          >
            <colgroup>
              <col style={{ width: 'var(--sheet-acct)' }} />
              {columns.map((column, index) => <col key={column.key} style={index === 0 ? undefined : { width: column.width ?? 120 }} />)}
              <col style={{ width: ACTIONS_WIDTH }} />
            </colgroup>
            <thead>
              <tr>
                <SheetHeadCell icon={IdCard} className="sheet-pin-1 sheet-num">Acct</SheetHeadCell>
                {columns.map((column, index) => (
                  <SheetHeadCell key={column.key} icon={columnIcon(column, index)} className={cellClass(column.kind, index)} title={column.hint}>{column.label}</SheetHeadCell>
                ))}
                <th><span className="sr-only">Row actions</span></th>
              </tr>
            </thead>
            <SortableContext items={shown.map(item => item.section.id)} strategy={verticalListSortingStrategy}>
              {shown.map(({ section, acct, open, lines }) => (
                <SortableBody key={section.id} id={section.id} disabled={flat}>
                  {grip => (
                    <>
                      {flat ? null : (
                        <tr className="sheet-section">
                          <td className="sheet-pin-1 sheet-num">{grip(section.name)}{acct}</td>
                          <td className="sheet-pin-2">
                            {renaming === section.id ? (
                              <CellInput initial={section.name} label="Department name" onCommit={raw => renameSection(section.id, raw)} onCancel={() => setRenaming(null)} />
                            ) : (
                              <button type="button" data-action="toggle" data-section={section.id} aria-expanded={open} className="flex h-full w-full items-center gap-2 text-left outline-none focus-visible:underline">
                                <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 text-[color:var(--app-muted)] transition-transform', open && 'rotate-90')} aria-hidden="true" />
                                <span className="truncate">{section.name}</span>
                                <span className="shrink-0 text-[11px] font-normal text-[color:var(--app-muted)]">{section.lines.length}</span>
                              </button>
                            )}
                          </td>
                          {columns.slice(1).map((column, index) => (
                            <td key={column.key} className={cellClass(column.kind, index + 1)}>{open ? null : sumCell(column, section.lines)}</td>
                          ))}
                          <td>
                            <span className="sheet-row-tools flex items-center justify-end">
                              <ToolButton action="add-line" section={section.id} label={`Add ${lineLabel} to ${section.name}`} icon={Plus} />
                              {section.isCustom ? <ToolButton action="rename" section={section.id} label={`Rename ${section.name}`} icon={Pencil} /> : null}
                              <ToolButton action="delete-section" section={section.id} label={`Delete ${section.name}`} icon={Trash2} />
                            </span>
                          </td>
                        </tr>
                      )}
                      {open ? (
                        <>
                          <SortableContext items={lines.map(({ line }) => line.id)} strategy={verticalListSortingStrategy}>
                            {lines.map(({ line, acct: lineAcct }) => {
                              const index = rows.findIndex(row => row.line.id === line.id)
                              const isActive = active?.line === line.id
                              const filling = fillRow >= 0 && index >= Math.min(activeRow, fillRow) && index <= Math.max(activeRow, fillRow)
                              return (
                                <LineRow
                                  key={line.id}
                                  projectId={projectId}
                                  line={line}
                                  sectionId={section.id}
                                  acct={lineAcct}
                                  columns={columns as unknown as SheetColumn<SheetLine>[]}
                                  total={lineTotal(line)}
                                  currency={currency}
                                  activeCol={isActive ? active.col : null}
                                  fillCol={filling ? active?.col ?? null : null}
                                  tabStop={activeRow < 0 && index === 0}
                                  editing={isActive ? editing : null}
                                  onCommit={isActive ? commitEdit : undefined}
                                  onCancel={isActive ? () => { refocusRef.current = true; setEditing(null) } : undefined}
                                  onSceneChange={writeScenePatch}
                                />
                              )
                            })}
                          </SortableContext>
                          <tr>
                            <td className="sheet-pin-1" />
                            <td className="sheet-pin-2">
                              <button type="button" data-action="add-line" data-section={section.id} className="inline-flex h-full w-full items-center gap-2 text-left text-[color:var(--app-muted)] outline-none hover:text-[color:var(--app-text)] focus-visible:underline">
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add {lineLabel}
                              </button>
                            </td>
                            {columns.slice(1).map((column, index) => <td key={column.key} className={cellClass(column.kind, index + 1)} />)}
                            <td />
                          </tr>
                          {flat ? null : (
                            <tr className="sheet-total">
                              <td className="sheet-pin-1" />
                              <td className="sheet-pin-2 uppercase">{section.name} total</td>
                              {columns.slice(1).map(column => <td key={column.key} className={isNumeric(column.kind) ? 'sheet-num' : undefined}>{sumCell(column, section.lines)}</td>)}
                              <td />
                            </tr>
                          )}
                        </>
                      ) : null}
                    </>
                  )}
                </SortableBody>
              ))}
            </SortableContext>
            {rows.length === 0 && shown.length === 0 ? (
              <tbody><tr><td colSpan={columns.length + 2} className="text-[color:var(--app-muted)]">
                {needle || hideEmpty ? 'No rows match the current search or filter.' : 'This sheet is empty. Add a department to start.'}
              </td></tr></tbody>
            ) : null}
            <tfoot>
              <tr>
                <td className="sheet-pin-1 sheet-num" />
                <td className="sheet-pin-2">Totals</td>
                {columns.slice(1).map((column, index) => <td key={column.key} className={cellClass(column.kind, index + 1)}>{sumCell(column, allLines)}</td>)}
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </DndContext>
    </div>
  )
}

/** Departments only trade places with departments, and lines only with lines of the same department. */
const sameGroup: CollisionDetection = args => closestCenter({
  ...args,
  droppableContainers: args.droppableContainers.filter(container => container.data.current?.group === args.active.data.current?.group),
})

function ToolButton({ action, section, id, label, icon: Icon, tabIndex }: { action: string; section: string; id?: string; label: string; icon: LucideIcon; tabIndex?: number }) {
  return (
    <button type="button" className="sheet-icon-btn" data-action={action} data-section={section} data-id={id} aria-label={label} title={label} tabIndex={tabIndex}>
      <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
    </button>
  )
}

const gripClass = 'sheet-row-tools absolute left-0.5 top-1/2 inline-flex size-7 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-md text-[color:var(--app-muted)] outline-none hover:text-[color:var(--app-text)] focus-visible:ring-2 focus-visible:ring-[color:var(--app-accent)]/50 active:cursor-grabbing'

function SortableBody({ id, disabled, children }: { id: string; disabled: boolean; children: (grip: (name: string) => ReactNode) => ReactNode }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id, disabled, data: { group: 'sections' } })
  return (
    <tbody ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition, position: 'relative', zIndex: isDragging ? 2 : undefined, opacity: isDragging ? 0.85 : undefined }}>
      {children(name => (
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} className={gripClass} aria-label={`Drag to reorder ${name}`}>
          <GripVertical className="h-3.5 w-3.5" />
        </button>
      ))}
    </tbody>
  )
}

const LineRow = memo(function LineRow({ projectId, line, sectionId, acct, columns, total, currency, activeCol, fillCol, tabStop, editing, onCommit, onCancel, onSceneChange }: {
  projectId?: string | null
  line: SheetLine
  sectionId: string
  acct: string
  columns: SheetColumn<SheetLine>[]
  total: number
  currency: ProjectCurrency
  activeCol: string | null
  fillCol: string | null
  tabStop: boolean
  editing: string | null
  onCommit?: Commit
  onCancel?: () => void
  onSceneChange?: (lineId: string, sel: { sceneId: string | null; sceneLabel: string }) => void
}) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: line.id, data: { group: sectionId } })
  const name = String(line[columns[0].key] || 'row')
  // Row tools join the tab order only on the row being worked on; hundreds of tab stops would trap keyboard users.
  const toolTab = activeCol ? 0 : -1

  return (
    <tr ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition, position: 'relative', zIndex: isDragging ? 2 : undefined, opacity: isDragging ? 0.85 : undefined }}>
      <td className="sheet-pin-1 sheet-num text-[color:var(--app-text-secondary)]">
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} tabIndex={toolTab} className={gripClass} aria-label={`Drag to reorder ${name}`}>
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        {acct}
      </td>
      {columns.map((column, index) => {
        const value = column.kind === 'total' ? total : line[column.key]
        const isActive = activeCol === column.key
        const isEditing = isActive && editing !== null
        return (
          <td
            key={column.key}
            role="gridcell"
            data-line={line.id}
            data-col={column.key}
            tabIndex={isActive || (tabStop && index === 0) ? 0 : -1}
            aria-selected={isActive}
            aria-readonly={column.kind === 'total' || undefined}
            title={column.kind === 'text' && value ? String(value) : undefined}
            className={cn(
              cellClass(column.kind, index),
              isNumeric(column.kind) && !value && 'is-zero',
              column.kind === 'check' && 'text-center',
              isActive && 'is-active',
              fillCol === column.key && !isActive && 'is-filling',
            )}
          >
            {column.kind === 'scene' ? (
              <SceneSelect
                projectId={projectId}
                size="sm"
                value={typeof line.sceneId === 'string' ? line.sceneId : null}
                sceneLabel={typeof line.sceneLabel === 'string' ? line.sceneLabel : ''}
                placeholder="Scene..."
                triggerClassName="border-transparent bg-transparent hover:border-[color:var(--app-border)]"
                onChange={sel => onSceneChange?.(line.id, { sceneId: sel.sceneId, sceneLabel: sel.sceneLabel || sel.sceneNumber })}
              />
            ) : isEditing && onCommit && onCancel ? (
              <CellInput initial={editing} label={`${column.label}, ${name}`} numeric={isNumeric(column.kind)} selectAll={editing === String(value ?? '')} onCommit={onCommit} onCancel={onCancel} />
            ) : column.kind === 'check' ? (
              <span role="checkbox" aria-checked={Boolean(value)} aria-label={`${column.label}: ${name}`} className={cn('inline-flex size-4 items-center justify-center rounded border align-middle', value ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent)] text-[color:var(--app-accent-fg)]' : 'border-[color:var(--app-border-strong)]')}>
                {value ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
              </span>
            ) : show(column.kind, value, currency)}
            {isActive && !isEditing && column.kind !== 'total' && column.kind !== 'scene' ? <span className="sheet-handle" title="Drag to fill" /> : null}
          </td>
        )
      })}
      <td>
        <span className="sheet-row-tools flex items-center justify-end">
          <ToolButton action="duplicate-line" section={sectionId} id={line.id} label={`Duplicate ${name}`} icon={Copy} tabIndex={toolTab} />
          <ToolButton action="delete-line" section={sectionId} id={line.id} label={`Delete ${name}`} icon={Trash2} tabIndex={toolTab} />
        </span>
      </td>
    </tr>
  )
})

function CellInput({ initial, label, numeric = false, selectAll = true, onCommit, onCancel }: { initial: string; label: string; numeric?: boolean; selectAll?: boolean; onCommit: Commit; onCancel: () => void }) {
  const doneRef = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    const input = inputRef.current
    input?.focus()
    if (selectAll) input?.select()
    else input?.setSelectionRange(input.value.length, input.value.length)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the editor opens
  }, [])

  // Enter/Tab unmount the input, which fires blur too; only the first one counts.
  const finish = (run: () => void) => {
    if (doneRef.current) return
    doneRef.current = true
    run()
  }

  return (
    <input
      ref={inputRef}
      className="sheet-input"
      defaultValue={initial}
      inputMode={numeric ? 'decimal' : undefined}
      aria-label={label}
      onBlur={event => finish(() => onCommit(event.target.value, null))}
      onKeyDown={event => {
        const raw = event.currentTarget.value
        if (event.key === 'Enter') finish(() => onCommit(raw, 'down'))
        else if (event.key === 'Tab') finish(() => onCommit(raw, event.shiftKey ? 'left' : 'right'))
        else if (event.key === 'Escape') finish(onCancel)
        else return
        event.preventDefault()
        event.stopPropagation()
      }}
    />
  )
}
