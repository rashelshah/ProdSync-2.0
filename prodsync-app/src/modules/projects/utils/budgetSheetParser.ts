import { readSpreadsheetBuffer, type LiteWorkbookSheet } from '@/modules/projects/utils/xlsxLite'
import {
  buildDefaultCrewPlanningDepartments,
  flattenCrewPlanningDepartments,
  PLANNING_TEMPLATE_SEED_VERSION,
  summarizeCrewPlanningDepartments,
  type CrewPlanningDepartment,
  type CrewPlanningRole,
} from '@/modules/projects/planningTemplates'
import type { BudgetAllocationDepartment, PlanningSectionType, ProjectCurrency, ProjectRecord } from '@/types'

export type ImportBucket = 'crew' | 'cast' | 'expense'

export interface ParsedBudgetLine {
  id: string
  rowNumber: number
  sourceSection: string
  particulars: string
  unitType: string
  rate: number
  qty: number
  days: number
  total: number
  bucket: ImportBucket
  departmentId: string
  departmentName: string
  moduleKey: string
  allocationDepartment: BudgetAllocationDepartment
  included: boolean
  notes: string
}

export type ParsedWorkbookSheet = LiteWorkbookSheet

export interface ParsedProjectPreview {
  projectName: string
  client: string
  productionHouse: string
  projectType: string
  location: string
  currency: ProjectCurrency
  /** Currency symbol/code actually found in the sheet (null if none), so callers can warn on a mismatch. */
  detectedCurrency: ProjectCurrency | null
  sheetName: string
  lines: ParsedBudgetLine[]
  detectedGrandTotal: number | null
  /** Human-readable notes about rows that were skipped or adjusted while parsing. */
  warnings: string[]
}

export const DEPARTMENT_OPTIONS: Array<{
  id: string
  name: string
  moduleKey: string
  allocationDepartment: BudgetAllocationDepartment
}> = [
  { id: 'dept-camera-assets', name: 'Camera & Assets', moduleKey: 'camera', allocationDepartment: 'camera' },
  { id: 'dept-art-department', name: 'Art Department', moduleKey: 'art', allocationDepartment: 'art' },
  { id: 'dept-transport-logistics', name: 'Transport & Logistics', moduleKey: 'transport', allocationDepartment: 'transport' },
  { id: 'dept-accommodation-travel', name: 'Accommodation & Travel', moduleKey: 'accommodation', allocationDepartment: 'production' },
  { id: 'dept-food-beverages', name: 'Food & Beverages', moduleKey: 'food-beverages', allocationDepartment: 'production' },
  { id: 'dept-crew-wages', name: 'Crew & Wages', moduleKey: 'crew', allocationDepartment: 'crew' },
  { id: 'dept-actor-juniors', name: 'Actor & Juniors', moduleKey: 'actors', allocationDepartment: 'production' },
  { id: 'dept-wardrobe-makeup', name: 'Wardrobe & Makeup', moduleKey: 'wardrobe', allocationDepartment: 'wardrobe' },
  { id: 'dept-locations', name: 'Locations', moduleKey: 'locations', allocationDepartment: 'production' },
  { id: 'dept-post-production', name: 'Post Production', moduleKey: 'post', allocationDepartment: 'post' },
  { id: 'dept-miscellaneous', name: 'Miscellaneous', moduleKey: 'production', allocationDepartment: 'production' },
]

const DEPT_BY_ID = new Map(DEPARTMENT_OPTIONS.map(d => [d.id, d]))
const ALLOCATION_DEPARTMENTS: BudgetAllocationDepartment[] = ['transport', 'crew', 'camera', 'art', 'wardrobe', 'post', 'production']

/** Round to 2 decimals (paise/cents) so float noise never leaks into totals. */
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const approxEq = (a: number, b: number) => Math.abs(a - b) < 0.01

const CURRENCY_TOKENS = /(?:₹|\$|€|\brs\b\.?|\binr\b|\busd\b|\beur\b|\/-)/gi

/**
 * Strict numeric cell reader. Returns null for blank or non-numeric cells so that
 * "blank" can be told apart from an explicit 0. Handles "₹7,59,500", "Rs. 5,000/-", "(500)" (negative).
 */
export function parseNumberCell(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (typeof raw !== 'string') return null
  let s = raw.replace(CURRENCY_TOKENS, '').replace(/[,\s]/g, '')
  if (!s) return null
  let negative = false
  if (/^\(.*\)$/.test(s)) {
    negative = true
    s = s.slice(1, -1)
  }
  if (!/^-?\d*\.?\d+$/.test(s)) return null
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return negative ? -n : n
}

const cellText = (raw: unknown) => (typeof raw === 'string' ? raw.trim() : raw == null || typeof raw === 'number' || typeof raw === 'boolean' ? '' : String(raw).trim())

function detectCurrency(rows: unknown[][]): ProjectCurrency | null {
  const sample = rows.slice(0, 80).flat().map(v => String(v ?? '')).join(' ')
  if (sample.includes('₹') || /\bINR\b|\bRs\b\.?/i.test(sample)) return 'INR'
  if (sample.includes('€') || /\bEUR\b/i.test(sample)) return 'EUR'
  if (sample.includes('$') || /\bUSD\b/i.test(sample)) return 'USD'
  return null
}

type ColumnMap = {
  name: number
  type: number | null
  rate: number | null
  qty: number | null
  days: number | null
  total: number | null
  section: number | null
  headerRow: number
  /** True when no header row was recognised and the columns were guessed from the data. */
  inferred?: boolean
}

const HEADER_RULES: Array<[keyof Omit<ColumnMap, 'headerRow'>, RegExp]> = [
  ['total', /^(sub\s*)?total$|^total\s*(cost|amount|budget)|^(line\s*)?(amount|total)|^budget(ed)?(\s*amount)?$|^estimated\s*(cost|amount|budget)|^amount|^value$/],
  ['section', /^(department|dept|category|section|group|head)$/],
  ['name', /particular|description|line\s*item|^budget\s*items?$|^items?$|^item\b|^role|^name$|^expenses?$|expense\s*head|^activity|^details?$/],
  ['qty', /^(nos?\.?|qty\.?|quantity|count|pax|units?|persons?|people|no\.?\s*of\s*(persons?|people|pax|units?|crew|nos?))$/],
  ['days', /^(days?|shifts?|duration|no\.?\s*of\s*(days?|shifts?)|shoot\s*days?)$/],
  ['rate', /^(rate|price|cost|wage|unit\s*(rate|price|cost)|(per\s*day|daily|day)\s*(rate|wage|cost)?|rate\s*(\/|per)?\s*(day|unit))$/],
  ['type', /^(type|uom|basis|unit\s*type|per)$/],
]

function classifyHeader(h: string): keyof Omit<ColumnMap, 'headerRow'> | null {
  // "Estimated Unit Cost (₹)" -> "estimated unit cost"; units/notes in brackets and trailing colons are noise.
  const t = h.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[:.*]+$/, '').replace(/\s+/g, ' ').trim()
  if (!t) return null
  // Try as written first ("Estimated Cost" is a total), then without a leading "estimated/approx/planned" ("Estimated Unit Cost" is a rate).
  for (const candidate of [t, t.replace(/^(estimated|est\.?|approx\.?|approximate|planned|projected|proposed)\s+/, '')]) {
    for (const [role, re] of HEADER_RULES) if (re.test(candidate)) return role
  }
  return null
}

function detectColumns(rows: unknown[][]): ColumnMap | null {
  let best: ColumnMap | null = null
  let bestScore = 0
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const row = rows[i]
    if (!row) continue
    const found: Partial<Record<keyof Omit<ColumnMap, 'headerRow'>, number>> = {}
    row.forEach((cell, idx) => {
      const role = classifyHeader(cellText(cell))
      if (role && found[role] === undefined) found[role] = idx
    })
    if (found.name === undefined || (found.total === undefined && found.rate === undefined)) continue
    const score = Object.keys(found).length
    if (score > bestScore) {
      bestScore = score
      // A bare "Cost" column is the line total when no other total column exists.
      const rateIsTotal = found.total === undefined && found.rate !== undefined && found.qty === undefined && found.days === undefined
      best = {
        name: found.name,
        type: found.type ?? null,
        rate: rateIsTotal ? null : found.rate ?? null,
        qty: found.qty ?? null,
        days: found.days ?? null,
        total: rateIsTotal ? found.rate! : found.total ?? null,
        section: found.section ?? null,
        headerRow: i,
      }
      // Some sheets leave the Rate header blank between Type and Nos; use the blank header cell there.
      if (best.rate === null && best.total !== null) {
        const firstNumeric = [best.qty, best.days, best.total].filter((v): v is number => v !== null)
        const limit = Math.min(...firstNumeric)
        for (let c = Math.max(best.name, best.type ?? 0) + 1; c < limit; c++) {
          if (!cellText(row[c])) {
            best.rate = c
            break
          }
        }
      }
    }
  }
  return best
}

/**
 * No recognisable header row: name = most text-heavy column, total = right-most numeric column.
 * Rows can be sparse (blank rows are holes), so never spread/map them into Math.max or new Array(n).
 */
function inferColumns(rows: unknown[][]): ColumnMap | null {
  const text: number[] = []
  const nums: number[] = []
  let width = 0
  rows.forEach(row => {
    if (!row) return
    width = Math.max(width, row.length)
    row.forEach((cell, idx) => {
      if (parseNumberCell(cell) !== null) nums[idx] = (nums[idx] ?? 0) + 1
      else if (cellText(cell)) text[idx] = (text[idx] ?? 0) + 1
    })
  })
  let name = -1
  for (let c = 0; c < width; c++) if ((text[c] ?? 0) > (name < 0 ? 0 : text[name])) name = c
  if (name < 0) return null
  let total = -1
  for (let c = width - 1; c >= 0; c--) if (c !== name && (nums[c] ?? 0) > 0) { total = c; break }
  if (total < 0) return null
  // Data starts at the first row with an amount; whatever sits above it is a title/header, not a line item.
  let firstData = 0
  while (firstData < rows.length && parseNumberCell(rows[firstData]?.[total]) === null) firstData++
  return { name, type: null, rate: null, qty: null, days: null, total, section: null, headerRow: firstData - 1, inferred: true }
}

const TOTAL_LABEL = /^(grand\s*|sub\s*|net\s*|overall\s*|project\s*)?-?\s*total\b|\btotal\s*:?$|^total\s*budget|^budget$/i
const GRAND_LABEL = /grand|overall|total\s*budget|^budget$|project\s*total|net\s*total/i
const REPEATED_HEADER = /^(particulars?|description|item|items|line\s*item)$/i
const SECTION_KEYWORDS = /(pre[\s-]*prod|actors?|cast|talent|crew|hires?|purchases?|equipment|camera|production\s+expenses?|post[\s-]*prod|transport|food|catering|wardrobe|costume|art\s+dep|locations?|accommodation|travel|misc)/i

function classifyLine(section: string, particulars: string): { bucket: ImportBucket; deptId: string } {
  const sec = section.toLowerCase()
  const item = particulars.toLowerCase()
  const NOT_PEOPLE = /\b(transport|food|beverages?|meals?|catering)\b/i

  if (/\b(actors?|cast|talent|artists?|extras?|juniors?)\b/i.test(sec) && !NOT_PEOPLE.test(item)) {
    return { bucket: 'cast', deptId: 'dept-actor-juniors' }
  }

  if (/\bcrew\b/i.test(sec) && !/\b(transport|food|beverages?|meals?|catering|expenses?)\b/i.test(sec)) {
    if (/\bcasting\b/i.test(item)) return { bucket: 'crew', deptId: 'dept-crew-wages' }
    if (/\b(art|set\s*asst|props?|carpenter|painter)\b/i.test(item)) return { bucket: 'crew', deptId: 'dept-art-department' }
    if (/\b(costume|wardrobe|make[\s-]*up|hair|stylist)\b/i.test(item)) return { bucket: 'crew', deptId: 'dept-wardrobe-makeup' }
    if (/\b(director|dop|cinematograph\w*|camera|lights?|lighting|gaffer|grip|sound|boom|drone|dit)\b/i.test(item)) return { bucket: 'crew', deptId: 'dept-camera-assets' }
    if (/\b(drivers?|transport)\b/i.test(item)) return { bucket: 'crew', deptId: 'dept-transport-logistics' }
    if (/\b(editor|vfx|di|colou?rist|music|dubbing)\b/i.test(item)) return { bucket: 'crew', deptId: 'dept-post-production' }
    return { bucket: 'crew', deptId: 'dept-crew-wages' }
  }

  if (/\b(transport|vehicles?|cabs?|vans?|cars?|bus|buses|drivers?|toll|parking)\b/i.test(item) || /transport/i.test(sec)) {
    return { bucket: 'expense', deptId: 'dept-transport-logistics' }
  }
  if (/\b(food|beverages?|catering|meals?|breakfast|lunch|dinner|tea|coffee|water)\b/i.test(item) || /(food|catering)/i.test(sec)) {
    return { bucket: 'expense', deptId: 'dept-food-beverages' }
  }
  if (/\b(hotels?|stay|accommodation|flights?|airfare|per\s*diem|guest\s*house)\b/i.test(item) || /accommodation/i.test(sec)) {
    return { bucket: 'expense', deptId: 'dept-accommodation-travel' }
  }
  if (/\b(locations?|permits?|permissions?|police|security|studio\s*rent)\b/i.test(item) || /location/i.test(sec)) {
    return { bucket: 'expense', deptId: 'dept-locations' }
  }
  if (/\b(costumes?|wardrobe|make[\s-]*up|hair)\b/i.test(item)) {
    return { bucket: 'expense', deptId: 'dept-wardrobe-makeup' }
  }
  if (/\b(art\s*setups?|props?|set\s*const\w*|decor\w*|paint)\b/i.test(item) || /\bart\b/i.test(sec)) {
    return { bucket: 'expense', deptId: 'dept-art-department' }
  }
  if (/\b(costumes?|wardrobe|make[\s-]*up|hair|tailor|laundry)\b/i.test(item) || /(wardrobe|costume)/i.test(sec)) {
    return { bucket: 'expense', deptId: 'dept-wardrobe-makeup' }
  }
  if (/\b(camera|lens(es)?|filters?|monitors?|gimbal|wireless|video|audio|mics?|lights?|lighting|drone|generator|grip|rig)\b/i.test(item) || /camera/i.test(sec)) {
    return { bucket: 'expense', deptId: 'dept-camera-assets' }
  }
  if (/\b(production\s*fee|agency\s*fee|contingency|insurance|concept|ideation|screenplay|story\s*board\w*|misc\w*|office)\b/i.test(item) || /pre[\s-]*prod/i.test(sec)) {
    return { bucket: 'expense', deptId: 'dept-miscellaneous' }
  }
  if (/\b(edit\w*|vfx|cgi|sound\s*design|music|dubbing|di|colou?r|grade|mix\w*|master\w*|subtitles?|titles?)\b/i.test(item) || /post/i.test(sec)) {
    return { bucket: 'expense', deptId: 'dept-post-production' }
  }

  return { bucket: 'expense', deptId: 'dept-miscellaneous' }
}

export async function readWorkbookFile(buffer: ArrayBuffer, fileName = 'budget.xlsx'): Promise<ParsedWorkbookSheet[]> {
  return readSpreadsheetBuffer(buffer, fileName)
}

export function parseBudgetSheetRows(rows: unknown[][], sheetName: string, fileName = ''): ParsedProjectPreview {
  const detectedCurrency = detectCurrency(rows)
  const currency: ProjectCurrency = detectedCurrency ?? 'INR'
  const warnings: string[] = []
  const cols = detectColumns(rows) ?? inferColumns(rows)

  // Project name: first title-like row (a single text cell) above the header/data.
  let projectName = ''
  const titleScanEnd = cols && cols.headerRow >= 0 ? cols.headerRow : Math.min(rows.length, 6)
  for (let i = 0; i < titleScanEnd; i++) {
    const nonEmpty = (rows[i] ?? []).map(cellText).filter(Boolean)
    if (nonEmpty.length === 1 && nonEmpty[0].length > 2 && parseNumberCell(nonEmpty[0]) === null) {
      projectName = nonEmpty[0]
      break
    }
  }
  if (!projectName) {
    const cleanFile = fileName.replace(/\.(xlsx|xlsm|csv|tsv|txt)$/i, '').replace(/[_-]+/g, ' ').trim()
    projectName = cleanFile ? (sheetName && sheetName !== cleanFile ? `${cleanFile} (${sheetName})` : cleanFile) : `Production Budget (${sheetName})`
  }

  const lines: ParsedBudgetLine[] = []
  let detectedGrandTotal: number | null = null

  if (!cols) {
    warnings.push('Could not find a name column and an amount column in this sheet. Pick another tab or check the file layout.')
    return { projectName, client: '', productionHouse: '', projectType: '', location: '', currency, detectedCurrency, sheetName, lines, detectedGrandTotal, warnings }
  }

  let currentSection = 'General'
  let lastPlainTotal: { value: number; lineCount: number } | null = null
  let skippedNamelessAmount = 0
  let negativeSkipped = 0
  let adjusted = 0

  for (let i = cols.headerRow + 1; i < rows.length; i++) {
    const row = rows[i]
    if (!row) continue
    const label = cellText(row[cols.name])
    const numberAt = (idx: number | null) => (idx === null ? null : parseNumberCell(row[idx]))
    const typeCell = cols.type === null ? '' : cellText(row[cols.type])
    const otherCells = row.map((c, idx) => (idx === cols.name ? '' : cellText(c) || (typeof c === 'number' ? String(c) : '')))
    const hasOther = otherCells.some(Boolean)
    const anyNumber = row.some((c, idx) => idx !== cols.name && parseNumberCell(c) !== null)

    // Summary rows: "Total", "Sub Total - Crew", "Grand Total", or a bare "Budget" label in any column.
    const labelCells = row.map(cellText).filter(c => c && parseNumberCell(c) === null)
    if (labelCells.some(c => TOTAL_LABEL.test(c))) {
      const value = [...row].reverse().map(c => parseNumberCell(c)).find((n): n is number => n !== null && n > 0) ?? null
      if (value !== null) {
        if (labelCells.some(c => GRAND_LABEL.test(c))) detectedGrandTotal = value
        else lastPlainTotal = { value, lineCount: lines.length }
      }
      continue
    }

    // Percentage rows ("Contingency (%)" | 10): applied to everything imported so far.
    const pctLabel = labelCells.find(c => /\(\s*%\s*\)|%\s*$|\bpercent(age)?\b/i.test(c))
    if (pctLabel) {
      const pct = [...row].reverse().map(c => parseNumberCell(c)).find((n): n is number => n !== null)
      const misc = DEPT_BY_ID.get('dept-miscellaneous') ?? DEPARTMENT_OPTIONS[DEPARTMENT_OPTIONS.length - 1]
      const base = round2(lines.reduce((sum, l) => sum + (l.included ? l.total : 0), 0))
      if (pct !== undefined && pct !== null && pct > 0 && pct <= 100 && base > 0) {
        const amount = round2((base * pct) / 100)
        const name = pctLabel.replace(/\s*\(\s*%\s*\)\s*/, ' ').replace(/[:\s]+$/, '').trim()
        lines.push({
          id: `imp-row-${i + 1}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}`,
          rowNumber: i + 1,
          sourceSection: name,
          particulars: `${name} ${pct}%`,
          unitType: 'Lump Sum',
          rate: amount,
          qty: 1,
          days: 1,
          total: amount,
          bucket: 'expense',
          departmentId: misc.id,
          departmentName: misc.name,
          moduleKey: misc.moduleKey,
          allocationDepartment: misc.allocationDepartment,
          included: true,
          notes: `Imported from "${sheetName}" row ${i + 1}: ${pct}% of the ${base} imported above`,
        })
      } else warnings.push(`Row ${i + 1} ("${pctLabel}") looks like a percentage but could not be applied.`)
      continue
    }

    if (!label) {
      if (anyNumber) {
        const amount = numberAt(cols.total)
        if (amount && amount > 0) skippedNamelessAmount += amount
      }
      continue
    }
    if (REPEATED_HEADER.test(label) && !anyNumber) continue

    // Department/section column wins over section header rows.
    if (cols.section !== null && cellText(row[cols.section])) currentSection = cellText(row[cols.section])

    // Section header: name only, or a keyword-matching name with no numbers.
    const isSectionHeader = !hasOther || (!anyNumber && SECTION_KEYWORDS.test(label) && !typeCell)
    if (isSectionHeader) {
      currentSection = label
      continue
    }

    let rate = numberAt(cols.rate)
    let qty = numberAt(cols.qty) ?? 1
    let days = numberAt(cols.days) ?? 1
    let total = numberAt(cols.total)
    let note = `Imported from "${sheetName}" row ${i + 1} (${currentSection})`

    if ((rate !== null && rate < 0) || (total !== null && total < 0) || qty < 0 || days < 0) {
      negativeSkipped++
      rate = rate !== null && rate < 0 ? 0 : rate
      total = total !== null && total < 0 ? 0 : total
      qty = Math.max(0, qty)
      days = Math.max(0, days)
    }

    if (days < 1 || (total !== null && qty * days === 0 && total > 0)) {
      // The planner works in whole days (>= 1). Fold odd day counts into a single lump-sum line so the total stays exact.
      const lump = total ?? round2((rate ?? 0) * qty * days)
      if (!approxEq(lump, round2((rate ?? 0) * qty * days)) || days < 1) {
        note += ` · sheet: ${qty} × ${rate ?? '?'} × ${days} day(s)`
        adjusted++
      }
      rate = lump
      qty = 1
      days = 1
      total = lump
    } else if (total !== null) {
      if (rate === null) {
        const derived = round2(total / (qty * days))
        if (approxEq(derived * qty * days, total)) {
          rate = derived
        } else {
          note += ` · sheet: ${qty} × ${days} day(s) = ${total}`
          rate = total
          qty = 1
          days = 1
          adjusted++
        }
      } else if (!approxEq(rate * qty * days, total)) {
        // The sheet's own total disagrees with rate × qty × days: keep the sheet total so the budget reconciles.
        note += ` · sheet: ${qty} × ${rate} × ${days} ≠ total`
        rate = total
        qty = 1
        days = 1
        adjusted++
      }
    } else {
      rate = rate ?? 0
    }

    const { bucket, deptId } = classifyLine(currentSection, label)
    const dept = DEPT_BY_ID.get(deptId) ?? DEPARTMENT_OPTIONS[DEPARTMENT_OPTIONS.length - 1]

    lines.push({
      id: `imp-row-${i + 1}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}`,
      rowNumber: i + 1,
      sourceSection: currentSection,
      particulars: label,
      unitType: typeCell || (days > 1 ? 'Daily' : 'Lump Sum'),
      rate: round2(rate ?? 0),
      qty,
      days,
      total: round2((rate ?? 0) * qty * days),
      bucket,
      departmentId: dept.id,
      departmentName: dept.name,
      moduleKey: dept.moduleKey,
      allocationDepartment: bucket === 'crew' ? 'crew' : dept.allocationDepartment,
      included: true,
      notes: note,
    })
  }

  if (detectedGrandTotal === null && lastPlainTotal && lastPlainTotal.lineCount === lines.length) {
    detectedGrandTotal = lastPlainTotal.value
  }
  if (lines.length === 0) warnings.push('No budget line items were found in this sheet.')
  else if (cols.inferred) warnings.push('Column headers were not recognised (expected names like Particulars/Item, Rate, Nos/Qty, Days, Total/Amount). Only item names and the right-most amount column were imported; qty, rate and days default to 1 and can be edited below.')
  if (skippedNamelessAmount > 0) warnings.push(`Rows with an amount but no item name were skipped (${round2(skippedNamelessAmount)} in total).`)
  if (negativeSkipped > 0) warnings.push(`${negativeSkipped} row(s) had negative values (discounts/credits). They were imported as 0.`)
  if (adjusted > 0) warnings.push(`${adjusted} row(s) had a total that didn't match rate × qty × days. The sheet total was kept (see the row note).`)

  return { projectName, client: '', productionHouse: '', projectType: /ad[\s-]*film|commercial|\btvc\b/i.test(projectName) ? 'Ad Film' : '', location: '', currency, detectedCurrency, sheetName, lines, detectedGrandTotal, warnings }
}

/** Parses one tab; a tab that cannot be read becomes an empty preview with a warning instead of failing the whole workbook. */
export function parseSheetSafely(sheet: ParsedWorkbookSheet, fileName = ''): ParsedProjectPreview {
  try {
    return parseBudgetSheetRows(sheet.rows, sheet.name, fileName)
  } catch (error) {
    console.error('[budget-import] could not read tab', sheet.name, error)
    const reason = error instanceof Error ? error.message : 'unknown error'
    return { projectName: sheet.name, client: '', productionHouse: '', projectType: '', location: '', currency: 'INR', detectedCurrency: null, sheetName: sheet.name, lines: [], detectedGrandTotal: null, warnings: [`This tab could not be read (${reason}).`] }
  }
}

/** Pick the tab most likely to be the budget: the one with the most parsed line items (later tabs win ties, e.g. V1…V4). */
export function pickBestSheet(sheets: ParsedWorkbookSheet[], fileName = ''): { sheet: ParsedWorkbookSheet; preview: ParsedProjectPreview } {
  let best: { sheet: ParsedWorkbookSheet; preview: ParsedProjectPreview } | null = null
  for (const sheet of sheets) {
    const preview = parseSheetSafely(sheet, fileName)
    if (!best || preview.lines.length >= best.preview.lines.length) best = { sheet, preview }
  }
  return best!
}

export function lineTotal(line: Pick<ParsedBudgetLine, 'rate' | 'qty' | 'days'>) {
  return round2(line.rate * line.qty * line.days)
}

export function buildProdSyncImportBundle(preview: ParsedProjectPreview) {
  const activeLines = preview.lines.filter(l => l.included)
  const sumOf = (list: ParsedBudgetLine[]) => round2(list.reduce((s, l) => s + lineTotal(l), 0))

  // 1. Crew Planning
  const crewLines = activeLines.filter(l => l.bucket === 'crew')
  const crewByDept = new Map<string, CrewPlanningDepartment>()
  for (const line of crewLines) {
    const deptMeta = DEPT_BY_ID.get(line.departmentId) ?? DEPARTMENT_OPTIONS[5]
    let dept = crewByDept.get(deptMeta.id)
    if (!dept) {
      dept = { id: deptMeta.id, name: deptMeta.name, moduleKey: deptMeta.moduleKey, isCustom: false, sortOrder: crewByDept.size, roles: [] }
      crewByDept.set(deptMeta.id, dept)
    }
    const role: CrewPlanningRole = {
      id: line.id,
      role: line.particulars,
      estimatedCount: line.qty,
      shootDays: line.days,
      dailyWage: line.rate,
      notes: line.notes,
      sortOrder: dept.roles.length,
      isPlanned: true,
      isPreset: false,
    }
    dept.roles.push(role)
  }
  const crewDepartments = Array.from(crewByDept.values())
  const flattenedCrew = flattenCrewPlanningDepartments(crewDepartments)
  const crewCount = crewLines.reduce((s, l) => s + l.qty, 0)
  const crewCost = sumOf(crewLines)

  // 2. Cast Planning
  const castLines = activeLines.filter(l => l.bucket === 'cast')
  const castRows = castLines.map(l => ({ id: l.id, category: l.particulars, estimatedCount: l.qty, estimatedRate: l.rate, estimatedDays: l.days }))
  const castCount = castLines.reduce((s, l) => s + l.qty, 0)
  const castCost = sumOf(castLines)

  // 3. Expense Planning
  const expenseLines = activeLines.filter(l => l.bucket === 'expense')
  const expByDept = new Map<string, { id: string; name: string; moduleKey: string; isCustom: boolean; sortOrder: number; items: Array<Record<string, unknown>> }>()
  for (const line of expenseLines) {
    const deptMeta = DEPT_BY_ID.get(line.departmentId) ?? DEPARTMENT_OPTIONS[DEPARTMENT_OPTIONS.length - 1]
    let dept = expByDept.get(deptMeta.id)
    if (!dept) {
      dept = { id: deptMeta.id, name: deptMeta.name, moduleKey: deptMeta.moduleKey, isCustom: false, sortOrder: expByDept.size, items: [] }
      expByDept.set(deptMeta.id, dept)
    }
    dept.items.push({
      id: line.id,
      item: line.particulars,
      qty: line.qty,
      unit: line.unitType || 'Nos',
      rate: line.rate,
      numberOfDays: Math.max(1, line.days),
      bufferPercent: 0,
      notes: line.notes,
      sortOrder: dept.items.length,
      isPlanned: true,
    })
  }
  const expenseDepartments = Array.from(expByDept.values())
  const flattenedExpenses = expenseDepartments.flatMap(d => d.items.map(item => ({ ...item, departmentId: d.id, departmentName: d.name, moduleKey: d.moduleKey })))
  const expenseCost = sumOf(expenseLines)

  const grandTotal = round2(crewCost + castCost + expenseCost)

  // 4. 7-department budget allocations. Amounts are exact; percentages are rounded and the rounding
  // remainder goes to the largest department so they total exactly 100% (the API rejects > 100.01%).
  const allocMap = Object.fromEntries(ALLOCATION_DEPARTMENTS.map(d => [d, 0])) as Record<BudgetAllocationDepartment, number>
  for (const line of activeLines) {
    const allocDept: BudgetAllocationDepartment =
      line.bucket === 'crew' ? 'crew' : line.bucket === 'cast' ? 'production' : (DEPT_BY_ID.get(line.departmentId)?.allocationDepartment ?? 'production')
    allocMap[allocDept] = round2(allocMap[allocDept] + lineTotal(line))
  }
  const budgetAllocations = ALLOCATION_DEPARTMENTS.map(department => ({
    department,
    allocatedAmount: allocMap[department],
    allocatedPercentage: grandTotal > 0 ? Number(((allocMap[department] / grandTotal) * 100).toFixed(2)) : 0,
  }))
  if (grandTotal > 0) {
    const pctSum = round2(budgetAllocations.reduce((s, a) => s + a.allocatedPercentage, 0))
    const largest = budgetAllocations.reduce((a, b) => (b.allocatedAmount > a.allocatedAmount ? b : a))
    largest.allocatedPercentage = round2(largest.allocatedPercentage + (100 - pctSum))
  }

  const createProjectInput = {
    name: preview.projectName.trim() || 'Imported Production',
    location: preview.location.trim(),
    status: 'pre-production' as const,
    projectPhase: 'planning' as const,
    budgetUSD: grandTotal,
    currency: preview.currency,
    activeCrew: Math.min(100_000, Math.round(crewCount)),
    startDate: '',
    endDate: '',
    enabledDepartments: [] as never[],
    otRulesLabel: '',
    projectType: preview.projectType.trim(),
    productionHouse: preview.productionHouse.trim(),
    client: preview.client.trim(),
    director: '',
    language: '',
    description: `Imported from "${preview.sheetName}": ${activeLines.length} line items totalling ${preview.currency} ${grandTotal.toLocaleString('en-IN')}.`,
  }

  const crewPayload = {
    departments: crewDepartments,
    roles: flattenedCrew,
    estimatedCrew: crewCount,
    estimatedCost: crewCost,
    departmentCount: crewDepartments.length,
    roleCount: flattenedCrew.length,
    plannedRoleCount: flattenedCrew.length,
  }
  const castPayload = { categories: castRows, estimatedCast: castCount, estimatedCost: castCost }
  const expensePayload = {
    departments: expenseDepartments,
    categories: flattenedExpenses,
    estimatedCost: expenseCost,
    departmentCount: expenseDepartments.length,
    itemCount: flattenedExpenses.length,
    plannedItemCount: flattenedExpenses.length,
  }
  const reviewPayload = { crewCost, castCost, expenseCost, crewCount, castCount, departmentCount: crewDepartments.length, grandTotal }

  type Section = { sectionType: PlanningSectionType; payload: Record<string, unknown>; isCompleted: boolean; isSkipped: boolean }
  // Sections without imported rows are left alone so the wizard keeps its default templates for them.
  const planningSections: Section[] = [
    {
      sectionType: 'project_information',
      isCompleted: true,
      isSkipped: false,
      payload: { ...createProjectInput, planningInitialized: true, planningTemplateSeedVersion: PLANNING_TEMPLATE_SEED_VERSION, importedFromSheet: preview.sheetName },
    },
  ]
  if (crewDepartments.length > 0) planningSections.push({ sectionType: 'crew_planning', isCompleted: true, isSkipped: false, payload: crewPayload })
  if (castRows.length > 0) planningSections.push({ sectionType: 'cast_planning', isCompleted: true, isSkipped: false, payload: castPayload })
  if (expenseDepartments.length > 0) planningSections.push({ sectionType: 'expense_planning', isCompleted: true, isSkipped: false, payload: expensePayload })
  // budget_review stays open on purpose: the producer reviews the numbers and finishes planning themselves.
  planningSections.push({ sectionType: 'budget_review', isCompleted: false, isSkipped: false, payload: reviewPayload })

  const payloads = {
    crew: { value: crewPayload, hasData: crewDepartments.length > 0 },
    cast: { value: castPayload, hasData: castRows.length > 0 },
    expense: { value: expensePayload, hasData: expenseDepartments.length > 0 },
    review: reviewPayload,
  }

  return { createProjectInput, planningSections, payloads, budgetAllocations, totals: { crewCount, crewCost, castCount, castCost, expenseCost, grandTotal } }
}

export type ImportBundle = ReturnType<typeof buildProdSyncImportBundle>

export interface BudgetImportApi {
  createProject: (input: ImportBundle['createProjectInput']) => Promise<ProjectRecord | null>
  savePlanningSection: (projectId: string, section: ImportBundle['planningSections'][number]) => Promise<unknown>
  saveBudgetAllocations: (projectId: string, allocations: ImportBundle['budgetAllocations']) => Promise<unknown>
  deleteProject: (projectId: string) => Promise<unknown>
}

/**
 * Creates the project, fills the planning sections and applies the 7-department allocations.
 * If any step after creation fails the half-built project is deleted so no empty shell is left behind.
 */
export async function commitBudgetImport(bundle: ImportBundle, api: BudgetImportApi) {
  if (bundle.totals.grandTotal <= 0) throw new Error('Nothing to import: the selected lines add up to 0.')
  const created = await api.createProject(bundle.createProjectInput)
  if (!created?.id) throw new Error('Project creation did not return a project ID.')

  try {
    for (const section of bundle.planningSections) {
      await api.savePlanningSection(created.id, section)
    }
    await api.saveBudgetAllocations(created.id, bundle.budgetAllocations)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error'
    try {
      await api.deleteProject(created.id)
    } catch {
      throw new Error(`${reason} The partly imported project "${created.name}" could not be removed automatically; please delete it from Projects.`)
    }
    throw new Error(`Import failed and was rolled back: ${reason}`)
  }
  return created
}

// ---------- import into an existing project ----------

type PlanningSnapshot = {
  project: ProjectRecord
  sections: Array<{ sectionType: PlanningSectionType; payload: Record<string, unknown>; isCompleted: boolean; isSkipped: boolean; updatedAt: string | null }>
}

export interface ExistingProjectApi {
  getProjectPlanning: (projectId: string) => Promise<PlanningSnapshot>
  getBudgetAllocations: (projectId: string) => Promise<Array<{ department: BudgetAllocationDepartment; allocatedAmount: number; allocatedPercentage: number }>>
  savePlanningSection: (projectId: string, section: ImportBundle['planningSections'][number]) => Promise<unknown>
  saveBudgetAllocations: (projectId: string, allocations: ImportBundle['budgetAllocations']) => Promise<unknown>
}

type SectionWrite = ImportBundle['planningSections'][number]

/** project_information payload built from the live project, so saving it never changes anything but the budget. */
function projectInfoSection(snapshot: PlanningSnapshot, budget: number): SectionWrite {
  const { project } = snapshot
  const previous = snapshot.sections.find(s => s.sectionType === 'project_information')
  return {
    sectionType: 'project_information',
    isCompleted: previous?.isCompleted ?? true,
    isSkipped: false,
    payload: {
      ...(previous?.payload ?? {}),
      name: project.name,
      projectType: project.projectType,
      productionHouse: project.productionHouse,
      client: project.client,
      director: project.director,
      startDate: project.startDate,
      endDate: project.endDate,
      language: project.language,
      location: project.location,
      description: project.description,
      projectPhase: project.projectPhase,
      budgetUSD: budget,
      currency: project.currency,
      planningInitialized: true,
      planningTemplateSeedVersion: PLANNING_TEMPLATE_SEED_VERSION,
    },
  }
}

function defaultCrewPayload() {
  const departments = buildDefaultCrewPlanningDepartments()
  const summary = summarizeCrewPlanningDepartments(departments)
  return { departments, roles: flattenCrewPlanningDepartments(departments), estimatedCrew: 0, estimatedCost: 0, departmentCount: summary.departmentCount, roleCount: summary.roleCount, plannedRoleCount: 0 }
}

/**
 * Replaces an existing project's budget, crew/cast/expense planning and 7-department allocations with the import.
 * Sections the sheet has no rows for are reset (crew back to the preset roster) so the project budget always equals
 * the sum of its planning sections. The previous state is snapshotted first and restored if any write fails.
 */
export async function commitBudgetImportIntoProject(bundle: ImportBundle, projectId: string, api: ExistingProjectApi) {
  if (bundle.totals.grandTotal <= 0) throw new Error('Nothing to import: the selected lines add up to 0.')

  const snapshot = await api.getProjectPlanning(projectId)
  const previousAllocations = await api.getBudgetAllocations(projectId)
  const before = (type: PlanningSectionType) => snapshot.sections.find(s => s.sectionType === type)
  const { payloads } = bundle

  const writes: SectionWrite[] = [
    projectInfoSection(snapshot, bundle.totals.grandTotal),
    { sectionType: 'crew_planning', isCompleted: payloads.crew.hasData, isSkipped: false, payload: payloads.crew.hasData ? payloads.crew.value : defaultCrewPayload() },
    { sectionType: 'cast_planning', isCompleted: payloads.cast.hasData, isSkipped: false, payload: payloads.cast.value },
    { sectionType: 'expense_planning', isCompleted: payloads.expense.hasData, isSkipped: false, payload: payloads.expense.value },
    { sectionType: 'budget_review', isCompleted: before('budget_review')?.isCompleted ?? false, isSkipped: before('budget_review')?.isSkipped ?? false, payload: payloads.review },
  ]

  try {
    for (const write of writes) await api.savePlanningSection(projectId, write)
    await api.saveBudgetAllocations(projectId, bundle.budgetAllocations)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error'
    try {
      // Restore in the same order: project info first so the old budget is back before the old allocations are saved.
      await api.savePlanningSection(projectId, projectInfoSection(snapshot, snapshot.project.budgetUSD))
      for (const section of snapshot.sections) {
        if (section.sectionType === 'project_information' || section.updatedAt === null) continue
        await api.savePlanningSection(projectId, { sectionType: section.sectionType, payload: section.payload, isCompleted: section.isCompleted, isSkipped: section.isSkipped })
      }
      await api.saveBudgetAllocations(projectId, previousAllocations.map(a => ({ department: a.department, allocatedAmount: a.allocatedAmount, allocatedPercentage: a.allocatedPercentage })))
    } catch {
      throw new Error(`${reason} The previous planning data could not be fully restored; please review this project's budget and planning steps.`)
    }
    throw new Error(`Import failed and the project was restored to how it was: ${reason}`)
  }
}
