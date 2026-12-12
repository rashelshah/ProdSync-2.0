import type {
  FoodBeverageForecastRecord,
  FoodBeverageInvoiceRecord,
  FoodBeverageMealPeriod,
  FoodBeverageVendorRecord,
} from '../types'

export type ExtendedMealWindow =
  | 'all'
  | 'breakfast'
  | 'lunch'
  | 'evening_snacks'
  | 'dinner'
  | 'night_tea'

export interface VendorRateCardMeta {
  vendorId: string
  defaultPlateRate: number
  defaultTeaRate: number
  specialty?: string
}

export interface ExclusiveInvoiceStatusMeta {
  key: 'draft' | 'pending_approval' | 'approved' | 'rejected' | 'paid'
  label: string
  variant: 'stable' | 'warning' | 'approved' | 'rejected' | 'completed'
}

export interface WhatsAppOrderInput {
  projectName: string
  targetDate: string
  windowLabel: string
  forecasts: FoodBeverageForecastRecord[]
  currency?: string
}

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function safeWriteJson<T>(key: string, value: T) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // ignore storage quota errors
  }
}

function getVendorRatesKey(projectId: string) {
  return `prodsync.fnb.vendor_rates.${projectId}`
}

function getWindowOverridesKey(projectId: string) {
  return `prodsync.fnb.window_tags.${projectId}`
}

export function loadVendorRateCards(projectId: string | null): Record<string, VendorRateCardMeta> {
  if (!projectId) return {}
  return safeReadJson<Record<string, VendorRateCardMeta>>(getVendorRatesKey(projectId), {})
}

export function saveVendorRateCard(projectId: string, meta: VendorRateCardMeta) {
  const map = loadVendorRateCards(projectId)
  map[meta.vendorId] = meta
  safeWriteJson(getVendorRatesKey(projectId), map)
}

export function resolveVendorRateCard(
  projectId: string | null,
  vendor: FoodBeverageVendorRecord,
): VendorRateCardMeta {
  const saved = loadVendorRateCards(projectId)[vendor.id]
  if (saved) return saved

  // Parse optional rate hints from vendor notes/paymentTerms if stored in notes string
  const rateMatch = vendor.notes?.match(/Plate:\s*([0-9.]+)/i)
  const teaMatch = vendor.notes?.match(/Tea:\s*([0-9.]+)/i)

  return {
    vendorId: vendor.id,
    defaultPlateRate: rateMatch ? Number(rateMatch[1]) || 0 : 0,
    defaultTeaRate: teaMatch ? Number(teaMatch[1]) || 0 : 0,
    specialty: vendor.category ?? undefined,
  }
}

export function saveForecastWindowTag(projectId: string, key: string, windowType: ExtendedMealWindow) {
  const map = safeReadJson<Record<string, ExtendedMealWindow>>(getWindowOverridesKey(projectId), {})
  map[key] = windowType
  safeWriteJson(getWindowOverridesKey(projectId), map)
}

export function toBackendMealPeriod(windowType: ExtendedMealWindow): FoodBeverageMealPeriod | null {
  switch (windowType) {
    case 'breakfast':
      return 'breakfast'
    case 'lunch':
      return 'lunch'
    case 'dinner':
      return 'dinner'
    case 'evening_snacks':
    case 'night_tea':
      return 'snacks'
    default:
      return null
  }
}

export function toLogMealPeriod(windowType: ExtendedMealWindow): FoodBeverageMealPeriod {
  return toBackendMealPeriod(windowType) ?? 'lunch'
}

export function resolveDisplayMealWindow(
  projectId: string | null,
  record: { id: string; department: string; mealDate?: string; forecastDate?: string; mealPeriod: FoodBeverageMealPeriod | null; notes?: string | null },
): ExtendedMealWindow {
  if (projectId) {
    const map = safeReadJson<Record<string, ExtendedMealWindow>>(getWindowOverridesKey(projectId), {})
    const byId = map[record.id]
    if (byId) return byId
    const composite = `${record.forecastDate ?? record.mealDate ?? ''}:${record.department}:${record.mealPeriod ?? 'all'}`
    if (map[composite]) return map[composite]
  }
  if (record.notes && /\[Window:\s*Night Tea\]/i.test(record.notes)) {
    return 'night_tea'
  }
  if (record.mealPeriod === 'snacks') return 'evening_snacks'
  if (record.mealPeriod === 'breakfast') return 'breakfast'
  if (record.mealPeriod === 'lunch') return 'lunch'
  if (record.mealPeriod === 'dinner') return 'dinner'
  return 'all'
}

export function formatMealWindowLabel(windowType: ExtendedMealWindow | FoodBeverageMealPeriod | null): string {
  switch (windowType) {
    case 'breakfast':
      return 'Breakfast'
    case 'lunch':
      return 'Lunch'
    case 'evening_snacks':
    case 'snacks':
      return 'Evening Snacks'
    case 'dinner':
      return 'Dinner'
    case 'night_tea':
      return 'Night Tea'
    default:
      return 'All Day'
  }
}

/**
 * Resolves mutually exclusive invoice workflow status.
 * Prevents contradictory badges like `APPROVED` + `APPROVAL REQUESTED`.
 */
export function resolveExclusiveInvoiceStatus(invoice: FoodBeverageInvoiceRecord): ExclusiveInvoiceStatusMeta {
  if (invoice.status === 'paid') {
    return { key: 'paid', label: 'Paid', variant: 'completed' }
  }
  if (invoice.status === 'approved' || invoice.approvalStatus === 'approved') {
    return { key: 'approved', label: 'Approved', variant: 'approved' }
  }
  if (invoice.status === 'rejected' || invoice.approvalStatus === 'rejected') {
    return { key: 'rejected', label: 'Rejected', variant: 'rejected' }
  }
  if (invoice.status === 'submitted' || invoice.approvalRequested) {
    return { key: 'pending_approval', label: 'Pending Approval', variant: 'warning' }
  }
  return { key: 'draft', label: 'Draft', variant: 'stable' }
}

export function buildWhatsAppCatererOrderText({
  projectName,
  targetDate,
  windowLabel,
  forecasts,
}: WhatsAppOrderInput): string {
  const totalMeals = forecasts.reduce((sum, f) => sum + (f.expectedCrewCount ?? f.mealCount), 0)
  const totalVeg = forecasts.reduce((sum, f) => sum + f.vegCount, 0)
  const totalNonVeg = forecasts.reduce((sum, f) => sum + f.nonVegCount, 0)
  const totalEgg = forecasts.reduce((sum, f) => sum + f.eggCount, 0)
  const totalJain = forecasts.reduce((sum, f) => sum + f.jainCount, 0)
  const totalVegan = forecasts.reduce((sum, f) => sum + f.veganCount, 0)
  const totalMedical = forecasts.reduce((sum, f) => sum + f.medicalCount, 0)

  const lines: string[] = [
    `*CATERING ORDER — ${projectName}*`,
    `Date: ${targetDate} · Window: ${windowLabel}`,
    `Total Plates: ${totalMeals}`,
    '',
    '*Dietary Summary:*',
    `Veg: ${totalVeg} | Non-Veg: ${totalNonVeg} | Egg: ${totalEgg} | Jain: ${totalJain} | Vegan: ${totalVegan} | Special: ${totalMedical}`,
    '',
    '*Department Breakdown:*',
    ...forecasts.map((f) => {
      const count = f.expectedCrewCount ?? f.mealCount
      const mix = [
        f.vegCount ? `${f.vegCount}V` : null,
        f.nonVegCount ? `${f.nonVegCount}NV` : null,
        f.eggCount ? `${f.eggCount}E` : null,
        f.jainCount ? `${f.jainCount}J` : null,
        f.veganCount ? `${f.veganCount}Vg` : null,
        f.medicalCount ? `${f.medicalCount}Sp` : null,
      ]
        .filter(Boolean)
        .join('/')
      const vendor = f.vendorName ? ` · ${f.vendorName}` : ''
      return `- ${f.department.toUpperCase()}: ${count} plates${mix ? ` (${mix})` : ''}${vendor}`
    }),
  ]

  return lines.join('\n')
}

export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // fall through
    }
  }
  if (typeof document === 'undefined') return false
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.top = '-9999px'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    textarea.remove()
    return ok
  } catch {
    return false
  }
}
