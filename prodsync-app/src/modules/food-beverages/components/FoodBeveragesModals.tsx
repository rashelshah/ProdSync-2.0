import { useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, Download, Loader2, Printer } from 'lucide-react'
import { AppModal, FormField } from '@/components/shared/AppModal'
import { FileUploadDropzone } from '@/components/shared/FileUploadDropzone'
import {
  FORM_BTN_DANGER,
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
  FORM_SELECT_CLASS,
  FORM_TEXTAREA_CLASS,
} from '@/components/shared/formClasses'
import type { ProjectCurrency } from '@/types'
import { cn, formatCurrency, formatDate } from '@/utils'
import type {
  FoodBeverageForecastInput,
  FoodBeverageForecastRecord,
  FoodBeverageInvoiceInput,
  FoodBeverageInvoiceRecord,
  FoodBeverageMealLogInput,
  FoodBeverageVendorInput,
  FoodBeverageVendorRecord,
} from '../types'
import {
  resolveVendorRateCard,
  toBackendMealPeriod,
  toLogMealPeriod,
  type ExtendedMealWindow,
} from '../utils/foodBeveragesAdapter'

const DEPARTMENT_OPTIONS = [
  'camera',
  'art',
  'transport',
  'direction',
  'production',
  'wardrobe',
  'actors',
  'post',
]

const MEAL_WINDOW_OPTIONS: Array<{ id: ExtendedMealWindow; label: string }> = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'evening_snacks', label: 'Evening Snacks' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'night_tea', label: 'Night Tea' },
  { id: 'all', label: 'All Day' },
]

function labelize(value: string) {
  return value
    .split('_')
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ')
}

interface QuickForecastModalProps {
  open: boolean
  projectId: string
  initialDate: string
  vendors: FoodBeverageVendorRecord[]
  isSubmitting: boolean
  errorMessage?: string | null
  onClose: () => void
  onSubmit: (payload: FoodBeverageForecastInput, selectedWindow: ExtendedMealWindow) => void
}

function QuickForecastModalInner({
  projectId,
  initialDate,
  vendors,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: Omit<QuickForecastModalProps, 'open'>) {
  const [forecastDate, setForecastDate] = useState(initialDate)
  const [department, setDepartment] = useState('production')
  const [mealWindow, setMealWindow] = useState<ExtendedMealWindow>('lunch')
  const [expectedCrewCount, setExpectedCrewCount] = useState(20)
  const [vegCount, setVegCount] = useState(12)
  const [nonVegCount, setNonVegCount] = useState(8)
  const [eggCount, setEggCount] = useState(0)
  const [jainCount, setJainCount] = useState(0)
  const [veganCount, setVeganCount] = useState(0)
  const [medicalCount, setMedicalCount] = useState(0)
  const [vendorName, setVendorName] = useState('')
  const [vendorContactNumber, setVendorContactNumber] = useState('')
  const [notes, setNotes] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)

  const dietaryTotal = vegCount + nonVegCount + eggCount + jainCount + veganCount + medicalCount
  const remaining = expectedCrewCount - dietaryTotal
  const isOverflow = dietaryTotal > expectedCrewCount
  const allocPct =
    expectedCrewCount > 0 ? Math.min(100, Math.round((dietaryTotal / expectedCrewCount) * 100)) : 0

  const handleSelectVendor = (vendorId: string) => {
    const v = vendors.find((item) => item.id === vendorId)
    if (!v) return
    setVendorName(v.name)
    setVendorContactNumber(v.phone ?? '')
  }

  const handleSubmit = () => {
    if (!forecastDate.trim() || !department.trim() || expectedCrewCount <= 0) {
      setFieldError('Select a date, department, and positive crew headcount.')
      return
    }
    if (isOverflow) {
      setFieldError('Total dietary counts exceed the expected crew count.')
      return
    }
    setFieldError(null)

    const mergedNotes = [
      mealWindow === 'night_tea' ? '[Window: Night Tea]' : null,
      notes.trim() || null,
    ]
      .filter(Boolean)
      .join(' ')

    onSubmit(
      {
        projectId,
        forecastDate,
        department,
        expectedCrewCount,
        vegCount,
        nonVegCount,
        eggCount,
        jainCount,
        veganCount,
        medicalCount,
        vendorName: vendorName.trim() || undefined,
        vendorContactNumber: vendorContactNumber.trim() || undefined,
        mealPeriod: toBackendMealPeriod(mealWindow),
        notes: mergedNotes || undefined,
      },
      mealWindow,
    )
  }

  return (
    <AppModal
      open
      onClose={onClose}
      kicker="MEAL PLANNING"
      title="Quick Meal Forecast"
      subtitle="Plan headcounts and dietary mix for an upcoming catering window."
      isSubmitting={isSubmitting}
      maxWidthClassName="max-w-2xl"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting || isOverflow}
            onClick={handleSubmit}
            className={FORM_BTN_PRIMARY}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>{isSubmitting ? 'Saving...' : 'Save Forecast'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Forecast Date" required>
            <input
              type="date"
              value={forecastDate}
              onChange={(e) => setForecastDate(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Department" required>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className={FORM_SELECT_CLASS}
            >
              {DEPARTMENT_OPTIONS.map((dept) => (
                <option key={dept} value={dept}>
                  {labelize(dept)}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Meal Window">
            <select
              value={mealWindow}
              onChange={(e) => setMealWindow(e.target.value as ExtendedMealWindow)}
              className={FORM_SELECT_CLASS}
            >
              {MEAL_WINDOW_OPTIONS.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Expected Headcount" required>
            <input
              type="number"
              min="1"
              value={expectedCrewCount}
              onChange={(e) => setExpectedCrewCount(Math.max(0, Number(e.target.value)))}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>

        {/* Inline Dietary Allocation Validation Strip (3x2 grid) */}
        <div className="space-y-2.5 border-y border-zinc-200/70 py-3 dark:border-white/[0.08]">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="font-medium text-zinc-700 dark:text-neutral-300">
              Dietary Breakdown (3 × 2)
            </span>
            <span
              className={cn(
                'tabular-nums font-medium',
                isOverflow
                  ? 'text-red-500'
                  : remaining === 0
                    ? 'text-emerald-400'
                    : 'text-zinc-500 dark:text-neutral-400',
              )}
            >
              {dietaryTotal} / {expectedCrewCount} allocated
              {isOverflow ? ` (${Math.abs(remaining)} over!)` : ` · ${remaining} unassigned`}
            </span>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]">
            <div
              className={cn(
                'h-full rounded-full transition-all',
                isOverflow ? 'bg-red-500' : 'bg-orange-500',
              )}
              style={{ width: `${allocPct}%` }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <FormField label="Veg">
              <input
                type="number"
                min="0"
                value={vegCount}
                onChange={(e) => setVegCount(Math.max(0, Number(e.target.value)))}
                className={FORM_INPUT_CLASS}
              />
            </FormField>
            <FormField label="Non-Veg">
              <input
                type="number"
                min="0"
                value={nonVegCount}
                onChange={(e) => setNonVegCount(Math.max(0, Number(e.target.value)))}
                className={FORM_INPUT_CLASS}
              />
            </FormField>
            <FormField label="Egg">
              <input
                type="number"
                min="0"
                value={eggCount}
                onChange={(e) => setEggCount(Math.max(0, Number(e.target.value)))}
                className={FORM_INPUT_CLASS}
              />
            </FormField>
            <FormField label="Jain">
              <input
                type="number"
                min="0"
                value={jainCount}
                onChange={(e) => setJainCount(Math.max(0, Number(e.target.value)))}
                className={FORM_INPUT_CLASS}
              />
            </FormField>
            <FormField label="Vegan">
              <input
                type="number"
                min="0"
                value={veganCount}
                onChange={(e) => setVeganCount(Math.max(0, Number(e.target.value)))}
                className={FORM_INPUT_CLASS}
              />
            </FormField>
            <FormField label="Medical / Special">
              <input
                type="number"
                min="0"
                value={medicalCount}
                onChange={(e) => setMedicalCount(Math.max(0, Number(e.target.value)))}
                className={FORM_INPUT_CLASS}
              />
            </FormField>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {vendors.length > 0 ? (
            <FormField label="Pick Saved Caterer (Optional)" className="sm:col-span-2">
              <select
                defaultValue=""
                onChange={(e) => handleSelectVendor(e.target.value)}
                className={FORM_SELECT_CLASS}
              >
                <option value="">Select saved vendor to auto-fill contact...</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} {v.phone ? `(${v.phone})` : ''}
                  </option>
                ))}
              </select>
            </FormField>
          ) : null}

          <FormField label="Caterer / Vendor Name">
            <input
              type="text"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="e.g., Sri Balaji Film Caterers"
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Vendor Contact Number">
            <input
              type="text"
              value={vendorContactNumber}
              onChange={(e) => setVendorContactNumber(e.target.value)}
              placeholder="e.g., +91 98200 11223"
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>

        <FormField label="Notes (Optional)">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Delivery gate instructions, setup location, or allergy callouts..."
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>

        {fieldError || errorMessage ? (
          <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
            {fieldError || errorMessage}
          </div>
        ) : null}
      </div>
    </AppModal>
  )
}

export function QuickForecastModal(props: QuickForecastModalProps) {
  if (!props.open) return null
  return <QuickForecastModalInner key={props.initialDate} {...props} />
}

interface LogMealServedModalProps {
  open: boolean
  projectId: string
  initialDate: string
  prefillForecast: FoodBeverageForecastRecord | null
  forecasts: FoodBeverageForecastRecord[]
  vendors: FoodBeverageVendorRecord[]
  currency?: ProjectCurrency
  isSubmitting: boolean
  errorMessage?: string | null
  onClose: () => void
  onSubmit: (payload: FoodBeverageMealLogInput, generateDraftInvoice: boolean) => void
}

function LogMealServedModalInner({
  projectId,
  initialDate,
  prefillForecast,
  forecasts,
  vendors,
  currency = 'INR',
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: Omit<LogMealServedModalProps, 'open'>) {
  const matchedInitialVendor = prefillForecast
    ? vendors.find(
        (v) => v.name.toLowerCase() === (prefillForecast.vendorName ?? '').toLowerCase(),
      )
    : undefined
  const initialRates = matchedInitialVendor ? resolveVendorRateCard(projectId, matchedInitialVendor) : null
  const initialForecastCount = prefillForecast
    ? prefillForecast.expectedCrewCount ?? prefillForecast.mealCount
    : 0

  const [mealDate, setMealDate] = useState(prefillForecast?.forecastDate ?? initialDate)
  const [department, setDepartment] = useState(prefillForecast?.department ?? 'production')
  const [mealWindow, setMealWindow] = useState<ExtendedMealWindow>(
    (prefillForecast?.mealPeriod as ExtendedMealWindow) ?? 'lunch',
  )
  const [forecastId, setForecastId] = useState<string>(prefillForecast?.id ?? '')
  const [forecastCount, setForecastCount] = useState(initialForecastCount)
  const [actualServed, setActualServed] = useState(initialForecastCount)
  const [unusedPlates, setUnusedPlates] = useState(0)
  const [wastedMeals, setWastedMeals] = useState(0)
  const [vendorId, setVendorId] = useState<string>(matchedInitialVendor?.id ?? '')
  const [vendorName, setVendorName] = useState(
    matchedInitialVendor?.name ?? prefillForecast?.vendorName ?? '',
  )
  const [vendorContactNumber, setVendorContactNumber] = useState(
    matchedInitialVendor?.phone ?? prefillForecast?.vendorContactNumber ?? '',
  )
  const [plateCost, setPlateCost] = useState(initialRates?.defaultPlateRate || 150)
  const [extraExpense, setExtraExpense] = useState(initialRates?.defaultTeaRate || 0)
  const [expenseNotes, setExpenseNotes] = useState('')
  const [generateDraftInvoice, setGenerateDraftInvoice] = useState(true)
  const [fieldError, setFieldError] = useState<string | null>(null)

  const liveMetrics = useMemo(() => {
    const foodCost = actualServed * plateCost
    const totalCost = foodCost + extraExpense
    const unusedDerived = Math.max(unusedPlates, Math.max(forecastCount - actualServed, 0))
    const wasteTotal = Math.max(wastedMeals, 0)
    const wastePct = actualServed > 0 ? ((wasteTotal / actualServed) * 100).toFixed(1) : '0.0'
    return { foodCost, totalCost, unusedDerived, wasteTotal, wastePct }
  }, [actualServed, extraExpense, forecastCount, plateCost, unusedPlates, wastedMeals])

  const handleSelectForecast = (nextId: string) => {
    setForecastId(nextId)
    const found = forecasts.find((f) => f.id === nextId)
    if (!found) return
    const cnt = found.expectedCrewCount ?? found.mealCount
    setMealDate(found.forecastDate)
    setDepartment(found.department)
    if (found.mealPeriod) setMealWindow(found.mealPeriod as ExtendedMealWindow)
    setForecastCount(cnt)
    setActualServed(cnt)
    if (found.vendorName) setVendorName(found.vendorName)
    if (found.vendorContactNumber) setVendorContactNumber(found.vendorContactNumber)
  }

  const handleSelectVendor = (nextVendorId: string) => {
    setVendorId(nextVendorId)
    const v = vendors.find((item) => item.id === nextVendorId)
    if (!v) return
    const rates = resolveVendorRateCard(projectId, v)
    setVendorName(v.name)
    setVendorContactNumber(v.phone ?? '')
    if (rates.defaultPlateRate > 0) setPlateCost(rates.defaultPlateRate)
    if (rates.defaultTeaRate > 0) setExtraExpense(rates.defaultTeaRate)
  }

  const handleSubmit = () => {
    if (!mealDate.trim() || !department.trim() || actualServed <= 0) {
      setFieldError('Provide a valid date, department, and positive served count.')
      return
    }
    setFieldError(null)
    onSubmit(
      {
        projectId,
        mealDate,
        department,
        mealPeriod: toLogMealPeriod(mealWindow),
        forecastId: forecastId || null,
        forecastCount,
        actualPeopleServed: actualServed,
        mealsServed: actualServed,
        unusedPlates: liveMetrics.unusedDerived,
        wasteCount: wastedMeals,
        wastedMeals,
        plateCost,
        extraExpense,
        vendorId: vendorId || null,
        vendorName: vendorName.trim() || undefined,
        vendorContactNumber: vendorContactNumber.trim() || undefined,
        expenseNotes: expenseNotes.trim() || undefined,
        notes: mealWindow === 'night_tea' ? '[Window: Night Tea]' : undefined,
      },
      generateDraftInvoice,
    )
  }

  return (
    <AppModal
      open
      onClose={onClose}
      kicker="CONSUMPTION LOG"
      title="Log Meal Served"
      subtitle="Record actual plates served, leftovers, and catering spend."
      isSubmitting={isSubmitting}
      maxWidthClassName="max-w-2xl"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button type="button" disabled={isSubmitting} onClick={handleSubmit} className={FORM_BTN_PRIMARY}>
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>{isSubmitting ? 'Saving...' : 'Save Meal Log'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Link Forecast (Auto-fills fields)" className="sm:col-span-2">
            <select
              value={forecastId}
              onChange={(e) => handleSelectForecast(e.target.value)}
              className={FORM_SELECT_CLASS}
            >
              <option value="">Manual entry (no linked forecast)</option>
              {forecasts.map((f) => (
                <option key={f.id} value={f.id}>
                  {formatDate(f.forecastDate)} · {labelize(f.department)} ·{' '}
                  {f.expectedCrewCount ?? f.mealCount} plates
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Meal Date" required>
            <input
              type="date"
              value={mealDate}
              onChange={(e) => setMealDate(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Department" required>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className={FORM_SELECT_CLASS}
            >
              {DEPARTMENT_OPTIONS.map((dept) => (
                <option key={dept} value={dept}>
                  {labelize(dept)}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Meal Window" required>
            <select
              value={mealWindow}
              onChange={(e) => setMealWindow(e.target.value as ExtendedMealWindow)}
              className={FORM_SELECT_CLASS}
            >
              {MEAL_WINDOW_OPTIONS.filter((w) => w.id !== 'all').map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Saved Caterer (Auto-fills rates)">
            <select
              value={vendorId}
              onChange={(e) => handleSelectVendor(e.target.value)}
              className={FORM_SELECT_CLASS}
            >
              <option value="">Select saved caterer...</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <FormField label="Forecast Count">
            <input
              type="number"
              min="0"
              value={forecastCount}
              onChange={(e) => setForecastCount(Math.max(0, Number(e.target.value)))}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Actual Served" required>
            <input
              type="number"
              min="0"
              value={actualServed}
              onChange={(e) => setActualServed(Math.max(0, Number(e.target.value)))}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Wasted Meals">
            <input
              type="number"
              min="0"
              value={wastedMeals}
              onChange={(e) => setWastedMeals(Math.max(0, Number(e.target.value)))}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Unused Plates">
            <input
              type="number"
              min="0"
              value={unusedPlates}
              onChange={(e) => setUnusedPlates(Math.max(0, Number(e.target.value)))}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label={`Plate Cost (${currency})`}>
            <input
              type="number"
              min="0"
              value={plateCost}
              onChange={(e) => setPlateCost(Math.max(0, Number(e.target.value)))}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Tea / Coffee / Extra">
            <input
              type="number"
              min="0"
              value={extraExpense}
              onChange={(e) => setExtraExpense(Math.max(0, Number(e.target.value)))}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>

        {/* Live Calculation Preview Strip (Tier-3) */}
        <div className="grid grid-cols-3 divide-x divide-zinc-200/70 border-l-2 border-orange-500/70 bg-zinc-50 px-3.5 py-2.5 text-[12px] tabular-nums dark:divide-white/[0.08] dark:bg-white/[0.025]">
          <div className="pr-3">
            <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
              Unused Variance
            </p>
            <p className="mt-0.5 text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
              {liveMetrics.unusedDerived} plates
            </p>
          </div>
          <div className="px-3">
            <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
              Waste Rate
            </p>
            <p
              className={cn(
                'mt-0.5 text-[14px] font-semibold',
                Number(liveMetrics.wastePct) > 10 ? 'text-amber-400' : 'text-zinc-900 dark:text-neutral-100',
              )}
            >
              {liveMetrics.wastePct}%
            </p>
          </div>
          <div className="pl-3">
            <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
              Est. Total Cost
            </p>
            <p className="mt-0.5 text-[14px] font-semibold text-orange-500">
              {formatCurrency(liveMetrics.totalCost, currency)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Vendor Name">
            <input
              type="text"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="Caterer name"
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Vendor Contact">
            <input
              type="text"
              value={vendorContactNumber}
              onChange={(e) => setVendorContactNumber(e.target.value)}
              placeholder="Phone number"
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>

        <FormField label="Expense Notes (Optional)">
          <textarea
            rows={2}
            value={expenseNotes}
            onChange={(e) => setExpenseNotes(e.target.value)}
            placeholder="Night unit tea rounds, bottled water cartons, etc."
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>

        <label className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200/80 bg-zinc-50/70 px-3 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
          <div>
            <p className="text-[13px] font-medium text-zinc-900 dark:text-neutral-100">
              Generate Draft Invoice automatically
            </p>
            <p className="text-[11.5px] text-zinc-500 dark:text-neutral-400">
              Creates a linked Draft invoice record ready for accounting approval.
            </p>
          </div>
          <input
            type="checkbox"
            checked={generateDraftInvoice}
            onChange={(e) => setGenerateDraftInvoice(e.target.checked)}
            className="h-4 w-4 rounded accent-orange-500"
          />
        </label>

        {fieldError || errorMessage ? (
          <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
            {fieldError || errorMessage}
          </div>
        ) : null}
      </div>
    </AppModal>
  )
}

export function LogMealServedModal(props: LogMealServedModalProps) {
  if (!props.open) return null
  return (
    <LogMealServedModalInner
      key={props.prefillForecast?.id ?? props.initialDate}
      {...props}
    />
  )
}

interface VendorRateCardModalProps {
  open: boolean
  projectId: string
  editingVendor: FoodBeverageVendorRecord | null
  currency?: ProjectCurrency
  isSubmitting: boolean
  errorMessage?: string | null
  onClose: () => void
  onSubmit: (
    payload: FoodBeverageVendorInput,
    rates: { defaultPlateRate: number; defaultTeaRate: number },
    vendorId?: string,
  ) => void
}

function VendorRateCardModalInner({
  projectId,
  editingVendor,
  currency = 'INR',
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: Omit<VendorRateCardModalProps, 'open'>) {
  const existingRates = editingVendor ? resolveVendorRateCard(projectId, editingVendor) : null

  const [name, setName] = useState(editingVendor?.name ?? '')
  const [category, setCategory] = useState(editingVendor?.category ?? 'Full Unit Catering')
  const [contactName, setContactName] = useState(editingVendor?.contactName ?? '')
  const [phone, setPhone] = useState(editingVendor?.phone ?? '')
  const [email] = useState(editingVendor?.email ?? '')
  const [paymentTerms, setPaymentTerms] = useState(editingVendor?.paymentTerms ?? 'Weekly Net-7')
  const [plateRate, setPlateRate] = useState(existingRates?.defaultPlateRate || 180)
  const [teaRate, setTeaRate] = useState(existingRates?.defaultTeaRate || 25)
  const [notes, setNotes] = useState(editingVendor?.notes ?? '')
  const [fieldError, setFieldError] = useState<string | null>(null)

  const handleSubmit = () => {
    if (!name.trim()) {
      setFieldError('Vendor / caterer name is required.')
      return
    }
    setFieldError(null)
    onSubmit(
      {
        projectId,
        name: name.trim(),
        category: category.trim() || undefined,
        contactName: contactName.trim() || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        paymentTerms: paymentTerms.trim() || undefined,
        notes: notes.trim() || undefined,
        active: true,
      },
      { defaultPlateRate: plateRate, defaultTeaRate: teaRate },
      editingVendor?.id,
    )
  }

  return (
    <AppModal
      open
      onClose={onClose}
      kicker="CATERER DIRECTORY"
      title={editingVendor ? `Edit Vendor — ${editingVendor.name}` : 'Add Caterer Rate Card'}
      subtitle="Store contact details and default plate rates for one-click forecasting and logging."
      isSubmitting={isSubmitting}
      maxWidthClassName="max-w-lg"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button type="button" disabled={isSubmitting} onClick={handleSubmit} className={FORM_BTN_PRIMARY}>
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>{isSubmitting ? 'Saving...' : editingVendor ? 'Update Vendor' : 'Save Vendor'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Caterer Name" required className="sm:col-span-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Annapurna Production Kitchen"
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Service Category">
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Full Unit Catering / Beverages"
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Contact Person">
            <input
              type="text"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Manager name"
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Phone / WhatsApp">
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98..."
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Payment Terms">
            <input
              type="text"
              value={paymentTerms}
              onChange={(e) => setPaymentTerms(e.target.value)}
              placeholder="Weekly Net-7"
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label={`Default Plate Rate (${currency})`}>
            <input
              type="number"
              min="0"
              value={plateRate}
              onChange={(e) => setPlateRate(Math.max(0, Number(e.target.value)))}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label={`Default Tea / Coffee (${currency})`}>
            <input
              type="number"
              min="0"
              value={teaRate}
              onChange={(e) => setTeaRate(Math.max(0, Number(e.target.value)))}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>

        <FormField label="Notes (Optional)">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Special kitchen setup, GST billing notes..."
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>

        {fieldError || errorMessage ? (
          <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
            {fieldError || errorMessage}
          </div>
        ) : null}
      </div>
    </AppModal>
  )
}

export function VendorRateCardModal(props: VendorRateCardModalProps) {
  if (!props.open) return null
  return <VendorRateCardModalInner key={props.editingVendor?.id ?? 'new'} {...props} />
}

interface FoodInvoiceModalProps {
  open: boolean
  projectId: string
  editingInvoice: FoodBeverageInvoiceRecord | null
  defaultCurrency?: ProjectCurrency
  isSubmitting: boolean
  errorMessage?: string | null
  onClose: () => void
  onSubmit: (
    payload: FoodBeverageInvoiceInput,
    file: File | null,
    invoiceId?: string | null,
  ) => void
}

function FoodInvoiceModalInner({
  projectId,
  editingInvoice,
  defaultCurrency = 'INR',
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: Omit<FoodInvoiceModalProps, 'open'>) {
  const today = new Date().toISOString().slice(0, 10)
  const [invoiceNumber, setInvoiceNumber] = useState(
    editingInvoice?.invoiceNumber ?? `INV-${today.replace(/-/g, '')}-01`,
  )
  const [invoiceDate, setInvoiceDate] = useState(editingInvoice?.invoiceDate ?? today)
  const [amount, setAmount] = useState(editingInvoice?.amount ?? 0)
  const [vendorName, setVendorName] = useState(editingInvoice?.vendorName ?? '')
  const [department, setDepartment] = useState(editingInvoice?.department ?? 'production')
  const [status, setStatus] = useState<FoodBeverageInvoiceInput['status']>(
    editingInvoice?.status ?? 'submitted',
  )
  const [notes, setNotes] = useState(editingInvoice?.notes ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)

  const handleSubmit = () => {
    if (!invoiceNumber.trim() || !invoiceDate.trim() || amount < 0) {
      setFieldError('Enter invoice number, date, and valid amount.')
      return
    }
    setFieldError(null)
    onSubmit(
      {
        projectId,
        mealLogId: editingInvoice?.mealLogId ?? undefined,
        forecastId: editingInvoice?.forecastId ?? undefined,
        vendorId: editingInvoice?.vendorId ?? undefined,
        vendorName: vendorName.trim() || undefined,
        department: department.trim() || undefined,
        invoiceNumber: invoiceNumber.trim(),
        invoiceDate,
        amount,
        currencyCode: editingInvoice?.currencyCode ?? defaultCurrency,
        status,
        approvalRequested: status === 'submitted',
        generatedFromMealLog: editingInvoice?.generatedFromMealLog ?? false,
        notes: notes.trim() || undefined,
      },
      file,
      editingInvoice?.id,
    )
  }

  return (
    <AppModal
      open
      onClose={onClose}
      kicker="BILLING & APPROVAL"
      title={editingInvoice ? `Edit Invoice — ${editingInvoice.invoiceNumber}` : 'New Catering Invoice'}
      subtitle="Attach PDF receipts and route invoice status cleanly."
      isSubmitting={isSubmitting}
      maxWidthClassName="max-w-xl"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button type="button" disabled={isSubmitting} onClick={handleSubmit} className={FORM_BTN_PRIMARY}>
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>{isSubmitting ? 'Saving...' : editingInvoice ? 'Update Invoice' : 'Submit Invoice'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Invoice Number" required>
            <input
              type="text"
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Invoice Date" required>
            <input
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label={`Amount (${defaultCurrency})`} required>
            <input
              type="number"
              min="0"
              value={amount}
              onChange={(e) => setAmount(Math.max(0, Number(e.target.value)))}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Workflow Status">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as FoodBeverageInvoiceInput['status'])}
              className={FORM_SELECT_CLASS}
            >
              <option value="draft">Draft</option>
              <option value="submitted">Pending Approval</option>
              <option value="approved">Approved</option>
              <option value="paid">Paid</option>
            </select>
          </FormField>
          <FormField label="Vendor Name">
            <input
              type="text"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
          <FormField label="Department">
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className={FORM_SELECT_CLASS}
            >
              {DEPARTMENT_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {labelize(d)}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <FormField label="Invoice Attachment (PDF / Image)">
          <FileUploadDropzone
            file={file}
            onChange={(nextFile) => {
              setUploadError(null)
              setFile(nextFile)
            }}
            accept="application/pdf,image/jpeg,image/png,image/webp"
            allowedMimeTypes={['application/pdf', 'image/jpeg', 'image/png', 'image/webp']}
            maxSizeMb={10}
            error={uploadError}
            onValidationError={(msg) => setUploadError(msg)}
            helperText="Upload PDF or photo receipt up to 10 MB"
          />
        </FormField>

        <FormField label="Notes (Optional)">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>

        {fieldError || errorMessage ? (
          <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
            {fieldError || errorMessage}
          </div>
        ) : null}
      </div>
    </AppModal>
  )
}

export function FoodInvoiceModal(props: FoodInvoiceModalProps) {
  if (!props.open) return null
  return <FoodInvoiceModalInner key={props.editingInvoice?.id ?? 'new'} {...props} />
}

interface RejectInvoiceModalProps {
  open: boolean
  invoice: FoodBeverageInvoiceRecord | null
  currency?: ProjectCurrency
  isSubmitting: boolean
  onClose: () => void
  onConfirm: (reason: string) => void
}

function RejectInvoiceModalInner({
  invoice,
  currency = 'INR',
  isSubmitting,
  onClose,
  onConfirm,
}: Omit<RejectInvoiceModalProps, 'open'> & { invoice: FoodBeverageInvoiceRecord }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  return (
    <AppModal
      open
      onClose={onClose}
      kicker="INVOICE DISPUTE"
      title={`Reject ${invoice.invoiceNumber}`}
      subtitle={`${invoice.vendorName ?? 'Vendor'} · ${formatCurrency(invoice.amount, currency)}`}
      isSubmitting={isSubmitting}
      maxWidthClassName="max-w-md"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              if (!reason.trim()) {
                setError('Specify a rejection reason for the catering team.')
                return
              }
              onConfirm(reason.trim())
            }}
            className={FORM_BTN_DANGER}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>Reject Invoice</span>
          </button>
        </>
      }
    >
      <FormField label="Rejection Reason" required error={error}>
        <textarea
          rows={3}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value)
            if (error) setError(null)
          }}
          placeholder="e.g., Plate count mismatch vs call sheet attendance..."
          className={FORM_TEXTAREA_CLASS}
        />
      </FormField>
    </AppModal>
  )
}

export function RejectInvoiceModal(props: RejectInvoiceModalProps) {
  if (!props.open || !props.invoice) return null
  return <RejectInvoiceModalInner key={props.invoice.id} {...props} invoice={props.invoice} />
}

export function AutoFillConflictModal({
  open,
  targetDate,
  existingCount,
  plannedDeptCount,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  open: boolean
  targetDate: string
  existingCount: number
  plannedDeptCount: number
  isSubmitting: boolean
  onClose: () => void
  onConfirm: (mode: 'missing_only' | 'overwrite_all') => void
}) {
  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="AUTO-FILL FORECASTS"
      title={`Populate ${formatDate(targetDate)} Meal Board`}
      subtitle={`${existingCount} forecast${existingCount === 1 ? '' : 's'} already exist for this date.`}
      isSubmitting={isSubmitting}
      maxWidthClassName="max-w-md"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => onConfirm('missing_only')}
            className={FORM_BTN_SECONDARY}
          >
            Fill Missing Only
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => onConfirm('overwrite_all')}
            className={FORM_BTN_PRIMARY}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            <span>Overwrite All</span>
          </button>
        </>
      }
    >
      <div className="space-y-3 text-[13px] text-zinc-600 dark:text-neutral-300">
        <div className="flex items-start gap-2.5 border-l-2 border-amber-500/75 bg-amber-500/[0.06] px-3 py-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <p>
            Auto-fill detected <strong className="text-zinc-900 dark:text-neutral-100">{plannedDeptCount}</strong>{' '}
            active departments from Crew Planning & Call Sheets. Choose whether to preserve existing forecasts or replace all with baseline crew counts.
          </p>
        </div>
      </div>
    </AppModal>
  )
}

export function InvoicePdfPreviewModal({
  preview,
  onClose,
  onDownload,
}: {
  preview: {
    invoiceId: string
    invoiceNumber: string
    url: string | null
    loading: boolean
    error: string | null
  } | null
  onClose: () => void
  onDownload: (invoiceId: string) => void
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  if (!preview) return null

  return (
    <AppModal
      open={Boolean(preview)}
      onClose={onClose}
      kicker="INVOICE PDF"
      title={preview.invoiceNumber}
      subtitle="Review, print, or download the accounting invoice PDF."
      maxWidthClassName="max-w-5xl"
      footer={
        <>
          <button
            type="button"
            disabled={preview.loading || !preview.url}
            onClick={() => {
              frameRef.current?.contentWindow?.focus()
              frameRef.current?.contentWindow?.print()
            }}
            className={FORM_BTN_SECONDARY}
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
          <button
            type="button"
            disabled={preview.loading}
            onClick={() => onDownload(preview.invoiceId)}
            className={FORM_BTN_PRIMARY}
          >
            <Download className="h-3.5 w-3.5" />
            Download PDF
          </button>
        </>
      }
    >
      <div className="h-[62dvh] min-h-[360px] w-full">
        {preview.error ? (
          <div className="flex h-full items-center justify-center rounded-lg border border-red-500/25 bg-red-500/10 p-6 text-[13px] text-red-400">
            {preview.error}
          </div>
        ) : preview.loading || !preview.url ? (
          <div className="flex h-full items-center justify-center text-[13px] text-zinc-500 dark:text-neutral-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-orange-500" />
            Loading invoice PDF...
          </div>
        ) : (
          <iframe
            ref={frameRef}
            title={`Invoice preview ${preview.invoiceNumber}`}
            src={preview.url}
            className="h-full w-full rounded-lg border border-zinc-200 dark:border-white/[0.08]"
          />
        )}
      </div>
    </AppModal>
  )
}
