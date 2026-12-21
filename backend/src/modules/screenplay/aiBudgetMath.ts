// The arithmetic behind AI budget proposals. No database and no network, so every rule here is covered by tests.
import type { AiBudgetDepartment, BudgetRateCardItem, ProjectCurrencyCode } from './screenplay.types'

type Json = Record<string, unknown>

export const AI_DEPARTMENTS: readonly AiBudgetDepartment[] = [
  'Locations',
  'Wardrobe',
  'Transport',
  'Cast & Extras',
  'Props & Art',
  'Equipment & Grip',
  'VFX & Stunts',
]

const PLANNING_DEPARTMENTS: Record<AiBudgetDepartment, { id: string; name: string; moduleKey: string }> = {
  Locations: { id: 'locations', name: 'Locations', moduleKey: 'locations' },
  Wardrobe: { id: 'wardrobe-makeup', name: 'Wardrobe & Makeup', moduleKey: 'wardrobe' },
  Transport: { id: 'transport-logistics', name: 'Transport & Logistics', moduleKey: 'transport' },
  'Cast & Extras': { id: 'actor-juniors', name: 'Actor & Juniors', moduleKey: 'actors' },
  'Props & Art': { id: 'art-department', name: 'Art Department', moduleKey: 'art' },
  'Equipment & Grip': { id: 'camera-assets', name: 'Camera & Assets', moduleKey: 'camera' },
  'VFX & Stunts': { id: 'post-production', name: 'Post Production', moduleKey: 'post' },
}

const MAX_QUANTITY = 100_000
const MAX_UNIT_PRICE = 1_000_000_000
/** The database keeps totals up to 12 digits. */
export const MAX_LINE_TOTAL = 999_999_999_999
/** A scene of a page and a half or more fills its own shooting day; shorter ones share, about four pages a day. */
const FULL_DAY_SCENE_EIGHTHS = 12
const EIGHTHS_PER_DAY = 32

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100
const asObject = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {})
const asArray = (value: unknown): Json[] => (Array.isArray(value) ? value.map(asObject) : [])
const num = (value: unknown) => {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}
const normalizeName = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function normalizeDepartment(raw: unknown): AiBudgetDepartment {
  const value = String(raw ?? '').trim().toLowerCase()
  for (const dept of AI_DEPARTMENTS) {
    if (dept.toLowerCase() === value) return dept
  }
  if (value.includes('loc') || value.includes('permit')) return 'Locations'
  if (value.includes('wardrobe') || value.includes('costume')) return 'Wardrobe'
  if (value.includes('trans') || value.includes('vehic')) return 'Transport'
  if (value.includes('cast') || value.includes('extra') || value.includes('junior') || value.includes('actor')) return 'Cast & Extras'
  if (value.includes('prop') || value.includes('art') || value.includes('set')) return 'Props & Art'
  if (value.includes('vfx') || value.includes('stunt') || value.includes('cgi')) return 'VFX & Stunts'
  return 'Equipment & Grip'
}

// ---------------------------------------------------------------------------------------------
// Live budget

/** Expense departments of a planning sheet. Sheets from before departments existed only have a flat list. */
function expenseDepartments(payload: Json): Json[] {
  const departments = asArray(payload.departments)
  if (departments.length > 0) return departments
  const legacy = asArray(payload.categories)
  if (legacy.length === 0) return []
  return [{
    id: 'dept-miscellaneous',
    name: 'Miscellaneous',
    moduleKey: 'production',
    isCustom: false,
    sortOrder: 0,
    items: legacy.map((row, index) => ({
      ...row,
      id: String(row.id ?? `legacy-${index}`),
      item: String(row.item ?? row.category ?? row.name ?? 'Line Item'),
      qty: num(row.qty ?? row.quantity),
      rate: num(row.rate ?? row.estimatedBudget),
      bufferPercent: num(row.bufferPercent ?? row.contingencyPercent),
      sortOrder: index,
    })),
  }]
}

/** Crew, cast and expenses together: the same grand total the Budget page shows. */
export function computePlanningBudgetTotal(sections: Json[]): number {
  let total = 0
  for (const section of sections) {
    const payload = asObject(section.payload)
    if (section.section_type === 'expense_planning') {
      for (const item of expenseDepartments(payload).flatMap(dept => asArray(dept.items))) {
        const days = Math.max(1, num(item.numberOfDays ?? item.dailyWagePerDay ?? item.dailyWage ?? 1))
        total += num(item.qty) * num(item.rate) * days * (1 + num(item.bufferPercent) / 100)
      }
    } else if (section.section_type === 'crew_planning') {
      for (const dept of asArray(payload.departments)) {
        if (Array.isArray(dept.roles)) {
          for (const role of asArray(dept.roles)) total += num(role.estimatedCount) * num(role.shootDays) * num(role.dailyWage)
        } else {
          total += num(dept.estimatedCrew) * num(dept.estimatedDays) * num(dept.estimatedDailyWage)
        }
      }
    } else if (section.section_type === 'cast_planning') {
      for (const row of asArray(payload.categories)) total += num(row.estimatedCount) * num(row.estimatedRate) * num(row.estimatedDays)
    }
  }
  return round2(total)
}

export interface ApprovedBudgetLine {
  id: string
  department: AiBudgetDepartment
  itemName: string
  quantity: number
  unitLabel: string
  unitPrice: number
  sceneIds: string[]
  sceneLabel: string | null
  notes: string
}

/** Adds approved lines to the expense departments the Budget page already shows. */
export function addLinesToExpensePlanning(payload: Json, lines: ApprovedBudgetLine[]): Json[] {
  let departments: Json[] = expenseDepartments(payload).map(dept => ({ ...dept, items: asArray(dept.items) }))

  // Earlier approvals created a second "Locations" and so on, under an id without the "dept-" prefix. Bring them together.
  for (const { id } of Object.values(PLANNING_DEPARTMENTS)) {
    const original = departments.find(dept => dept.id === `dept-${id}`)
    const duplicate = departments.find(dept => dept.id === id)
    if (!original || !duplicate) continue
    original.items = [...(original.items as Json[]), ...(duplicate.items as Json[])].map((item, index) => ({ ...item, sortOrder: index }))
    departments = departments.filter(dept => dept !== duplicate)
  }

  for (const line of lines) {
    const meta = PLANNING_DEPARTMENTS[line.department]
    let target =
      departments.find(dept => dept.id === `dept-${meta.id}` || dept.id === meta.id)
      ?? departments.find(dept => normalizeName(String(dept.name ?? '')) === normalizeName(meta.name))
    if (!target) {
      target = { id: `dept-${meta.id}`, name: meta.name, moduleKey: meta.moduleKey, isCustom: false, sortOrder: departments.length, items: [] }
      departments.push(target)
    }
    const items = target.items as Json[]
    items.push({
      id: line.id,
      item: line.itemName,
      qty: line.quantity,
      unit: line.unitLabel,
      rate: line.unitPrice,
      numberOfDays: 1,
      bufferPercent: 0,
      sceneId: line.sceneIds[0] ?? null,
      sceneIds: line.sceneIds,
      sceneLabel: line.sceneLabel,
      notes: line.notes,
      sortOrder: items.reduce((highest, item) => Math.max(highest, num(item.sortOrder) + 1), items.length),
      isPlanned: true,
    })
  }
  return departments
}

// ---------------------------------------------------------------------------------------------
// Reading the AI's answer

export interface ExtractedResource {
  sceneId: string
  department: AiBudgetDepartment
  itemName: string
  quantity: number
  unitLabel: string
  rateCardItemKey: string | null
  fallbackUnitPrice: number
  aiReasoning: string
}

/** Throws when the answer cannot be used: scenes must then not count as analyzed. */
export function parseExtractedResources(rawText: string): ExtractedResource[] {
  const text = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  if (!text) throw new Error('Empty AI response.')
  const { items } = asObject(JSON.parse(text))
  if (!Array.isArray(items)) throw new Error('The AI response has no item list.')

  return items
    .filter((item): item is Json => Boolean(item) && typeof item === 'object')
    .map(item => {
      const quantity = Number(item.quantity ?? 1)
      const price = Number(item.fallbackUnitPrice ?? 0)
      const key = String(item.rateCardItemKey ?? '').trim().toLowerCase()
      return {
        sceneId: String(item.sceneId ?? '').trim(),
        department: normalizeDepartment(item.department),
        itemName: String(item.itemName ?? '').trim().slice(0, 180),
        // Nobody rents a third of a van, so a needed item counts at least once.
        quantity: Number.isFinite(quantity) ? (quantity > 0 ? round2(Math.min(MAX_QUANTITY, Math.max(1, quantity))) : 0) : 1,
        unitLabel: String(item.unitLabel ?? '').trim().slice(0, 40) || 'per unit',
        rateCardItemKey: key && key !== 'none' ? key : null,
        fallbackUnitPrice: Number.isFinite(price) ? round2(Math.min(MAX_UNIT_PRICE, Math.max(0, price))) : 0,
        aiReasoning: String(item.aiReasoning ?? '').trim().slice(0, 320),
      }
    })
    .filter(item => item.itemName && item.sceneId && item.quantity > 0)
}

// ---------------------------------------------------------------------------------------------
// Turning answers into proposals

export type SceneBreakdown = Record<string, { q: number; why: string }>

export interface BudgetScene {
  id: string
  locationName: string | null
  pageEighths: number
}

export interface StoredProposal {
  id: string
  status: 'pending_review' | 'approved' | 'rejected'
  department: AiBudgetDepartment
  itemName: string
  itemKey: string | null
  quantity: number
  unitLabel: string
  unitPrice: number
  sceneIds: string[]
  breakdown: SceneBreakdown | null
  aiReasoning: string | null
  /** Added or edited by a person. The AI never changes these. */
  isPersonOwned: boolean
}

export interface ProposalValues {
  department: AiBudgetDepartment
  itemName: string
  itemKey: string | null
  quantity: number
  unitLabel: string
  unitPrice: number
  sceneIds: string[]
  breakdown: SceneBreakdown
  aiReasoning: string
}

/** Older rows only know their total, so it is spread evenly over their scenes. */
export function readBreakdown(row: Pick<StoredProposal, 'breakdown' | 'sceneIds' | 'quantity' | 'aiReasoning'>): SceneBreakdown {
  if (row.breakdown) return row.breakdown
  const share = row.quantity / Math.max(1, row.sceneIds.length)
  return Object.fromEntries(row.sceneIds.map(id => [id, { q: share, why: row.aiReasoning ?? '' }]))
}

/** Keeps the per-scene split in line with a total someone typed in. */
export function scaleBreakdown(breakdown: SceneBreakdown, from: number, to: number): SceneBreakdown {
  if (from <= 0) return breakdown
  return Object.fromEntries(Object.entries(breakdown).map(([id, part]) => [id, { ...part, q: (part.q * to) / from }]))
}

/**
 * People, props and vehicles add up per scene. Places booked by the day do not: short scenes at the same place share a day.
 * ponytail: assumes scenes at one place are shot back to back; use the shooting schedule here once scenes carry firm dates.
 */
export function totalQuantity(
  department: AiBudgetDepartment,
  unitLabel: string,
  breakdown: SceneBreakdown,
  scenes: Map<string, BudgetScene>,
): number {
  const entries = Object.entries(breakdown)
  const plainSum = entries.reduce((sum, [, part]) => sum + part.q, 0)
  if (department !== 'Locations' || !/day/i.test(unitLabel)) return round2(plainSum)

  const byPlace = new Map<string, Array<{ q: number; eighths: number }>>()
  for (const [id, part] of entries) {
    const scene = scenes.get(id)
    const place = normalizeName(scene?.locationName ?? '') || id
    byPlace.set(place, [...(byPlace.get(place) ?? []), { q: part.q, eighths: scene?.pageEighths ?? 1 }])
  }
  let days = 0
  for (const parts of byPlace.values()) {
    const long = parts.filter(part => part.eighths >= FULL_DAY_SCENE_EIGHTHS)
    const short = parts.filter(part => part.eighths < FULL_DAY_SCENE_EIGHTHS)
    const shared = short.length === 0
      ? 0
      : Math.max(...short.map(part => part.q), Math.ceil(short.reduce((sum, part) => sum + part.eighths, 0) / EIGHTHS_PER_DAY))
    days += Math.min(
      parts.reduce((sum, part) => sum + part.q, 0),
      long.reduce((sum, part) => sum + part.q, 0) + shared,
    )
  }
  return round2(days)
}

/**
 * Works out what to change after some scenes were read (again).
 * A read scene replaces its own earlier share of every AI-owned pending proposal, up or down. Scenes that left the script
 * lose theirs. Items already approved are only proposed for the extra amount, rejected ones only when more is needed.
 */
export function reconcileProposals(params: {
  proposals: StoredProposal[]
  extracted: ExtractedResource[]
  analyzedSceneIds: string[]
  /** Every scene still in the script, in script order. */
  scenes: BudgetScene[]
  rateCard: BudgetRateCardItem[]
  currency: ProjectCurrencyCode
}): { inserts: ProposalValues[]; updates: Array<{ id: string; values: ProposalValues }>; deletes: string[] } {
  const { proposals, extracted, rateCard, currency } = params
  const analyzed = new Set(params.analyzedSceneIds)
  const scenes = new Map(params.scenes.map(scene => [scene.id, scene]))
  const rateByKey = new Map(rateCard.map(rate => [rate.itemKey.toLowerCase(), rate]))
  const rateByLabel = new Map(rateCard.map(rate => [normalizeName(rate.label), rate]))

  const identityOf = (department: string, itemName: string, itemKey: string | null) =>
    itemKey?.toLowerCase()
    ?? rateByLabel.get(normalizeName(itemName))?.itemKey.toLowerCase()
    ?? `${department}::${normalizeName(itemName)}`

  type Draft = Pick<ProposalValues, 'department' | 'itemName' | 'itemKey' | 'unitLabel' | 'unitPrice' | 'breakdown'>
  const wanted = new Map<string, Draft>()
  const seen = new Set<string>()
  for (const item of extracted) {
    if (!analyzed.has(item.sceneId) || !scenes.has(item.sceneId)) continue
    const rate = (item.rateCardItemKey ? rateByKey.get(item.rateCardItemKey) : undefined) ?? rateByLabel.get(normalizeName(item.itemName))
    const itemName = rate?.label ?? item.itemName
    const department = rate?.department ?? item.department
    const identity = identityOf(department, itemName, rate?.itemKey ?? null)
    // The same line twice in one answer is a repeat, not a second crowd.
    const fingerprint = [identity, item.sceneId, item.quantity, normalizeName(item.aiReasoning)].join('|')
    if (seen.has(fingerprint)) continue
    seen.add(fingerprint)

    const draft = wanted.get(identity) ?? {
      department,
      itemName,
      itemKey: rate?.itemKey ?? null,
      unitLabel: rate?.unitLabel ?? item.unitLabel,
      // A rate in another currency is not a price for this project.
      unitPrice: rate && rate.currency === currency ? rate.unitPrice : item.fallbackUnitPrice,
      breakdown: {},
    }
    const previous = draft.breakdown[item.sceneId]
    draft.breakdown[item.sceneId] = {
      q: (previous?.q ?? 0) + item.quantity,
      why: [previous?.why, item.aiReasoning].filter(Boolean).join(' '),
    }
    wanted.set(identity, draft)
  }

  // Take off what people have already decided about.
  for (const [identity, draft] of wanted) {
    const decided = proposals.filter(row =>
      (row.status !== 'pending_review' || row.isPersonOwned) && identityOf(row.department, row.itemName, row.itemKey) === identity)
    for (const [sceneId, part] of Object.entries(draft.breakdown)) {
      const here = decided.filter(row => row.sceneIds.includes(sceneId))
      const amount = (row: StoredProposal) => readBreakdown(row)[sceneId]?.q ?? Infinity
      const extra = round2(part.q - here.filter(row => row.status === 'approved').reduce((sum, row) => sum + amount(row), 0))
      const isSettled = here.some(row => row.status === 'pending_review' || (row.status === 'rejected' && amount(row) >= extra))
      const left = isSettled ? 0 : extra
      if (left <= 0) delete draft.breakdown[sceneId]
      else part.q = left
    }
    if (Object.keys(draft.breakdown).length === 0) wanted.delete(identity)
  }

  const finish = (draft: Draft): ProposalValues => {
    const sceneIds = params.scenes.map(scene => scene.id).filter(id => draft.breakdown[id])
    const breakdown = Object.fromEntries(sceneIds.map(id => [id, draft.breakdown[id]]))
    const quantity = totalQuantity(draft.department, draft.unitLabel, breakdown, scenes)
    return {
      ...draft,
      quantity: draft.unitPrice > 0 ? Math.min(quantity, Math.floor(MAX_LINE_TOTAL / draft.unitPrice)) : quantity,
      sceneIds,
      breakdown,
      aiReasoning: [...new Set(sceneIds.map(id => breakdown[id].why).filter(Boolean))].slice(0, 3).join(' ').slice(0, 600)
        || 'Identified in screenplay breakdown.',
    }
  }

  const updates: Array<{ id: string; values: ProposalValues }> = []
  const deletes: string[] = []
  for (const row of proposals) {
    if (row.status !== 'pending_review' || row.isPersonOwned) continue
    const identity = identityOf(row.department, row.itemName, row.itemKey)
    const draft = wanted.get(identity)
    const kept = Object.entries(readBreakdown(row)).filter(([id]) => scenes.has(id) && !analyzed.has(id))
    const isTouched = Boolean(draft) || kept.length !== row.sceneIds.length
    if (!isTouched) continue
    wanted.delete(identity)
    const breakdown = { ...Object.fromEntries(kept), ...draft?.breakdown }
    if (Object.keys(breakdown).length === 0) deletes.push(row.id)
    else updates.push({ id: row.id, values: finish({ ...row, ...draft, breakdown }) })
  }

  return { inserts: [...wanted.values()].map(finish), updates, deletes }
}
