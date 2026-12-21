import { parseNumberCell } from '@/modules/projects/utils/budgetSheetParser'

/** Pure logic behind the spreadsheet grid (BudgetSheet) and the topsheet. No React in here so it stays testable. */

export type SheetLine = { id: string; [key: string]: unknown }

export type SheetSection<L extends SheetLine> = {
  id: string
  name: string
  moduleKey: string
  isCustom: boolean
  sortOrder: number
  lines: L[]
}

export type SheetColumn<L extends SheetLine> = {
  key: string
  label: string
  /** `total` is computed: it can be selected and copied but never written. */
  kind: 'text' | 'number' | 'money' | 'check' | 'scene' | 'total'
  width?: number
  min?: number
  /** Show the column's sum in section and totals rows. */
  sum?: boolean
  hint?: string
  /** Extra fields that change together with this cell. */
  extra?: Partial<L>
}

// ponytail: display-only codes, two digits for lines — past 99 lines in one department codes run into the next one.
export const accountCode = (series: number, section: number, line = 0) => String(series * 10000 + section * 100 + line)

/** Value for the cell, or undefined when the text cannot go in this column (the cell then keeps what it had). */
export function parseCell(column: Pick<SheetColumn<SheetLine>, 'kind' | 'min'>, raw: string): string | number | boolean | undefined {
  if (column.kind === 'total' || column.kind === 'scene') return undefined
  if (column.kind === 'text') return raw.replace(/\s+/g, ' ').trim()
  if (column.kind === 'check') return /^(true|yes|y|1|x|✓)$/i.test(raw.trim())

  let text = raw.trim().replace(/%$/, '')
  if (!text) return column.min ?? 0
  // "1.200,50": a comma followed by one or two last digits is a decimal comma, never a thousands separator.
  if (/,\d{1,2}$/.test(text)) text = text.replace(/\./g, '').replace(',', '.')
  const value = parseNumberCell(text)
  if (value === null || (column.min !== undefined && value < column.min)) return undefined
  return value
}

export function writeCell<L extends SheetLine>(line: L, column: SheetColumn<L>, value: string | number | boolean | undefined): L {
  if (value === undefined || line[column.key] === value) return line
  return { ...line, ...column.extra, [column.key]: value }
}

/**
 * Pastes a block copied from Excel / Google Sheets, anchored at one cell. Rows past the end of the section become
 * new lines in that same section, so a paste never spills over into the next department.
 */
export function pasteBlock<L extends SheetLine>(
  lines: L[],
  visibleIds: string[],
  anchor: { line: string; col: string },
  columns: SheetColumn<L>[],
  text: string,
  newLine: () => L,
): L[] {
  // ponytail: plain TSV; quoted cells holding line breaks are split. Use a CSV parser if that ever shows up.
  const rows = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map(row => row.split('\t'))
  const firstRow = visibleIds.indexOf(anchor.line)
  const firstCol = columns.findIndex(column => column.key === anchor.col)
  if (firstRow < 0 || firstCol < 0) return lines

  const write = (line: L, cells: string[]) => cells.reduce((current, cell, offset) => {
    const column = columns[firstCol + offset]
    return column ? writeCell(current, column, parseCell(column, cell)) : current
  }, line)

  const byId = new Map(visibleIds.slice(firstRow).map((id, index) => [id, rows[index]]))
  const added = rows.slice(visibleIds.length - firstRow).map(cells => write(newLine(), cells))
  return [...lines.map(line => {
    const cells = byId.get(line.id)
    return cells ? write(line, cells) : line
  }), ...added]
}

export type TopsheetStep = 'crew_planning' | 'cast_planning' | 'expense_planning'
export type TopsheetRow = { acct: string; name: string; lines: number; estimate: number; actual: number | null }
export type TopsheetSection = { step: TopsheetStep; name: string; rows: TopsheetRow[]; estimate: number; actual: number | null }
type TopsheetInput = { name: string; moduleKey?: string; lines: number; estimate: number }

// Spend the reports API books to one planning department. `crew` is wages of every department together, and
// `production` is a catch-all (food, stay, locations, office...), so neither belongs to a single expense row.
const DEPARTMENT_SPEND = new Set(['camera', 'art', 'transport', 'wardrobe', 'post'])

/** Estimates next to actual spend. `spend` is the reports API's spend per department; null = not available to this user. */
export function buildTopsheet(input: {
  crew: TopsheetInput[]
  cast: TopsheetInput[]
  expense: TopsheetInput[]
  spend: Record<string, number> | null
}): TopsheetSection[] {
  const { spend } = input
  const left = { ...spend }
  const rows = (series: number, items: TopsheetInput[]): TopsheetRow[] => items.map((item, index) => ({
    acct: accountCode(series, index + 1), name: item.name, lines: item.lines, estimate: item.estimate, actual: null,
  }))
  const estimate = (items: TopsheetInput[]) => items.reduce((sum, item) => sum + item.estimate, 0)

  const crewSpend = spend ? spend.crew ?? 0 : null
  delete left.crew

  const expenseRows = rows(3, input.expense)
  input.expense.forEach((item, index) => {
    const key = item.moduleKey ?? ''
    if (!spend || !DEPARTMENT_SPEND.has(key) || !(key in left)) return
    expenseRows[index].actual = left[key]
    delete left[key]
  })
  const otherSpend = Object.values(left).reduce((sum, amount) => sum + amount, 0)
  if (otherSpend > 0) expenseRows.push({ acct: '', name: 'Other production spend', lines: 0, estimate: 0, actual: otherSpend })

  return [
    { step: 'crew_planning', name: 'Crew', rows: rows(1, input.crew), estimate: estimate(input.crew), actual: crewSpend },
    { step: 'cast_planning', name: 'Cast', rows: rows(2, input.cast), estimate: estimate(input.cast), actual: null },
    {
      step: 'expense_planning', name: 'Expenses', rows: expenseRows, estimate: estimate(input.expense),
      actual: spend ? expenseRows.reduce((sum, row) => sum + (row.actual ?? 0), 0) : null,
    },
  ]
}
