import { Fragment, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Eye,
  History,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  Utensils,
  X,
} from 'lucide-react'
import {
  BoundedCanvasRegion,
  CANVAS_ROW,
  CANVAS_SUBROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
} from '@/components/shared/DepartmentCanvas'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import type { ProjectCurrency } from '@/types'
import { cn, formatCurrency, formatDate, timeAgo } from '@/utils'
import type {
  FoodBeverageActivityLogRecord,
  FoodBeverageAnalyticsRecord,
  FoodBeverageForecastRecord,
  FoodBeverageInvoiceRecord,
  FoodBeverageMealLogRecord,
  FoodBeverageVarianceAlertRecord,
  FoodBeverageVendorRecord,
} from '../types'
import {
  buildWhatsAppCatererOrderText,
  copyTextWithFallback,
  formatMealWindowLabel,
  resolveDisplayMealWindow,
  resolveExclusiveInvoiceStatus,
  resolveVendorRateCard,
  type ExtendedMealWindow,
} from '../utils/foodBeveragesAdapter'

export type FoodCanvasTabId = 'daily-board' | 'meal-logs' | 'vendors-invoices' | 'insights'

function labelize(value: string) {
  return value
    .split('_')
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ')
}

function DietaryChips({ row }: { row: FoodBeverageForecastRecord }) {
  const parts = [
    row.vegCount > 0 ? { key: 'V', label: `${row.vegCount} Veg` } : null,
    row.nonVegCount > 0 ? { key: 'NV', label: `${row.nonVegCount} NV` } : null,
    row.eggCount > 0 ? { key: 'E', label: `${row.eggCount} Egg` } : null,
    row.jainCount > 0 ? { key: 'J', label: `${row.jainCount} Jain` } : null,
    row.veganCount > 0 ? { key: 'Vg', label: `${row.veganCount} Vegan` } : null,
    row.medicalCount > 0 ? { key: 'Sp', label: `${row.medicalCount} Spl` } : null,
  ].filter(Boolean) as Array<{ key: string; label: string }>

  if (parts.length === 0) {
    return <span className="text-[12px] text-zinc-400 dark:text-neutral-500">Unspecified</span>
  }

  return (
    <div className="flex flex-wrap gap-1">
      {parts.slice(0, 4).map((p) => (
        <span
          key={p.key}
          className="rounded border border-zinc-200 px-1.5 py-0.5 text-[11px] tabular-nums text-zinc-600 dark:border-white/[0.08] dark:text-neutral-300"
        >
          {p.label}
        </span>
      ))}
      {parts.length > 4 ? (
        <span className="text-[11px] text-zinc-500 dark:text-neutral-400">+{parts.length - 4}</span>
      ) : null}
    </div>
  )
}

function EmptyCanvasState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: typeof Utensils
  title: string
  description: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/[0.04] dark:text-neutral-400">
        <Icon className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
      </div>
      <p className="mt-3 text-[14px] font-medium text-zinc-900 dark:text-neutral-100">{title}</p>
      <p className="mt-1 max-w-md text-[12.5px] text-zinc-500 dark:text-neutral-400">{description}</p>
      {actionLabel && onAction ? (
        <button type="button" onClick={onAction} className={cn(FORM_BTN_SECONDARY, 'mt-4 h-8 text-[12.5px]')}>
          <Plus className="h-3.5 w-3.5" />
          {actionLabel}
        </button>
      ) : null}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* TAB 1: DAILY MEAL BOARD                                                    */
/* -------------------------------------------------------------------------- */
export function DailyMealBoardTab({
  projectId,
  projectName,
  targetDate,
  todayIso,
  tomorrowIso,
  forecasts,
  canManage,
  isAutoFilling,
  isCloningYesterday,
  onDateChange,
  onAutoFill,
  onCloneYesterday,
  onOpenQuickForecast,
  onOpenLogServedFromForecast,
}: {
  projectId: string
  projectName: string
  targetDate: string
  todayIso: string
  tomorrowIso: string
  forecasts: FoodBeverageForecastRecord[]
  canManage: boolean
  isAutoFilling: boolean
  isCloningYesterday: boolean
  onDateChange: (date: string) => void
  onAutoFill: () => void
  onCloneYesterday: () => void
  onOpenQuickForecast: () => void
  onOpenLogServedFromForecast: (forecast: FoodBeverageForecastRecord) => void
}) {
  const [windowFilter, setWindowFilter] = useState<ExtendedMealWindow>('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [whatsappCopied, setWhatsappCopied] = useState(false)

  const enrichedForecasts = useMemo(() => {
    return forecasts
      .filter((f) => f.forecastDate === targetDate)
      .map((f) => ({
        record: f,
        windowType: resolveDisplayMealWindow(projectId, f),
        count: f.expectedCrewCount ?? f.mealCount,
      }))
  }, [forecasts, projectId, targetDate])

  const windowStats = useMemo(() => {
    const sums = { breakfast: 0, lunch: 0, evening_snacks: 0, dinner_night: 0 }
    for (const item of enrichedForecasts) {
      if (item.windowType === 'breakfast') sums.breakfast += item.count
      else if (item.windowType === 'lunch') sums.lunch += item.count
      else if (item.windowType === 'evening_snacks') sums.evening_snacks += item.count
      else if (item.windowType === 'dinner' || item.windowType === 'night_tea') {
        sums.dinner_night += item.count
      } else {
        sums.lunch += item.count
      }
    }
    return sums
  }, [enrichedForecasts])

  const filteredRows = useMemo(() => {
    if (windowFilter === 'all') return enrichedForecasts
    return enrichedForecasts.filter((item) => item.windowType === windowFilter)
  }, [enrichedForecasts, windowFilter])

  const summaryTotals = useMemo(() => {
    return filteredRows.reduce(
      (acc, item) => {
        const f = item.record
        acc.total += item.count
        acc.veg += f.vegCount
        acc.nonVeg += f.nonVegCount
        acc.special += f.eggCount + f.jainCount + f.veganCount + f.medicalCount
        return acc
      },
      { total: 0, veg: 0, nonVeg: 0, special: 0 },
    )
  }, [filteredRows])

  const handleCopyWhatsApp = async () => {
    const text = buildWhatsAppCatererOrderText({
      projectName,
      targetDate,
      windowLabel: formatMealWindowLabel(windowFilter),
      forecasts: filteredRows.map((r) => r.record),
    })
    const ok = await copyTextWithFallback(text)
    if (ok) {
      setWhatsappCopied(true)
      window.setTimeout(() => setWhatsappCopied(false), 2000)
    }
  }

  return (
    <div className="space-y-5">
      {/* Date Switcher + Meal Window Filter Pills + Automation */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            <button
              type="button"
              onClick={() => onDateChange(todayIso)}
              className={cn(
                'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                targetDate === todayIso
                  ? 'border border-orange-500/45 bg-orange-500/15 text-orange-400'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
              )}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => onDateChange(tomorrowIso)}
              className={cn(
                'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                targetDate === tomorrowIso
                  ? 'border border-orange-500/45 bg-orange-500/15 text-orange-400'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
              )}
            >
              Tomorrow
            </button>
          </div>

          <input
            type="date"
            value={targetDate}
            onChange={(e) => onDateChange(e.target.value)}
            aria-label="Forecast date"
            className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-[12.5px] text-zinc-900 focus:border-orange-500 focus:outline-none dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-neutral-100"
          />

          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'breakfast', label: 'Breakfast' },
                { id: 'lunch', label: 'Lunch' },
                { id: 'evening_snacks', label: 'Evening Snacks' },
                { id: 'dinner', label: 'Dinner' },
                { id: 'night_tea', label: 'Night Tea' },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setWindowFilter(pill.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  windowFilter === pill.id
                    ? 'bg-orange-500 text-black'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isAutoFilling}
            onClick={onAutoFill}
            className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-[12px]')}
          >
            <Sparkles className={cn('h-3.5 w-3.5 text-orange-500', isAutoFilling && 'animate-spin')} />
            <span>{isAutoFilling ? 'Auto-Filling...' : 'Auto-Fill from Crew & Call Sheet'}</span>
          </button>
          <button
            type="button"
            disabled={isCloningYesterday}
            onClick={onCloneYesterday}
            className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-[12px]')}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isCloningYesterday && 'animate-spin')} />
            <span>{isCloningYesterday ? 'Cloning...' : 'Clone Yesterday'}</span>
          </button>
        </div>
      </div>

      {/* Squarish 4-Column Meal Window Overview Strip */}
      <div className="grid grid-cols-2 divide-x divide-zinc-200/70 border-y border-zinc-200/70 dark:divide-white/[0.08] dark:border-white/[0.08] lg:grid-cols-4">
        <div className="px-3 py-3">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">Breakfast</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
            {windowStats.breakfast} <span className="text-[12px] font-normal text-zinc-500">plates</span>
          </p>
        </div>
        <div className="px-3 py-3">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">Lunch</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
            {windowStats.lunch} <span className="text-[12px] font-normal text-zinc-500">plates</span>
          </p>
        </div>
        <div className="border-t border-zinc-200/70 px-3 py-3 dark:border-white/[0.08] lg:border-t-0">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
            Evening Snacks
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
            {windowStats.evening_snacks}{' '}
            <span className="text-[12px] font-normal text-zinc-500">plates</span>
          </p>
        </div>
        <div className="border-t border-zinc-200/70 px-3 py-3 dark:border-white/[0.08] lg:border-t-0">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
            Dinner & Night Tea
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
            {windowStats.dinner_night}{' '}
            <span className="text-[12px] font-normal text-zinc-500">plates</span>
          </p>
        </div>
      </div>

      {filteredRows.length === 0 ? (
        <EmptyCanvasState
          icon={Utensils}
          title={`No forecasts for ${formatDate(targetDate)}`}
          description="Use Auto-Fill from Crew & Call Sheet or add a Quick Forecast to organize unit catering."
          actionLabel="Quick Forecast"
          onAction={onOpenQuickForecast}
        />
      ) : (
        <>
          {/* Mobile stacked hairline cards */}
          <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] md:hidden">
            {filteredRows.map(({ record, windowType, count }) => {
              const isOpen = expandedId === record.id
              return (
                <div key={record.id} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : record.id)}
                      className="min-w-0 text-left"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-[13.5px] font-semibold text-zinc-900 dark:text-neutral-100">
                          {labelize(record.department)}
                        </span>
                        <StatusBadge
                          variant={record.isEstimated ? 'warning' : 'approved'}
                          label={record.isEstimated ? 'Estimated' : 'Submitted'}
                        />
                      </div>
                      <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                        {formatMealWindowLabel(windowType)} · {record.vendorName ?? 'Vendor pending'}
                      </p>
                    </button>
                    <div className="shrink-0 text-right">
                      <p className="text-[15px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                        {count} plates
                      </p>
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() => onOpenLogServedFromForecast(record)}
                          className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-medium text-orange-500"
                        >
                          Log Served →
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <DietaryChips row={record} />
                  {isOpen ? (
                    <div className={cn(CANVAS_SUBROW, 'px-3 py-2 text-[12px] text-zinc-600 dark:text-neutral-300')}>
                      <p className="tabular-nums">
                        Veg {record.vegCount} · Non-Veg {record.nonVegCount} · Egg {record.eggCount} · Jain{' '}
                        {record.jainCount} · Vegan {record.veganCount} · Special {record.medicalCount}
                      </p>
                      {record.notes ? <p className="mt-1 text-zinc-500">{record.notes}</p> : null}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>

          {/* Desktop 6-Column Department Meal Ledger */}
          <BoundedCanvasRegion className="hidden md:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={CANVAS_TH}>Department</th>
                  <th className={CANVAS_TH}>Meal Window</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Headcount</th>
                  <th className={CANVAS_TH}>Dietary Mix</th>
                  <th className={CANVAS_TH}>Vendor & Status</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map(({ record, windowType, count }) => {
                  const isOpen = expandedId === record.id
                  return (
                    <Fragment key={record.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : record.id)}
                        className={cn(CANVAS_ROW, 'cursor-pointer')}
                      >
                        <td className="px-3 py-3.5">
                          <div className="flex items-center gap-1.5">
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                            )}
                            <span className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                              {labelize(record.department)}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-[13px] text-zinc-600 dark:text-neutral-300">
                          {formatMealWindowLabel(windowType)}
                        </td>
                        <td className="px-3 py-3.5 text-right text-[14px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                          {count}
                        </td>
                        <td className="px-3 py-3.5">
                          <DietaryChips row={record} />
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge
                              variant={record.isEstimated ? 'warning' : 'approved'}
                              label={record.isEstimated ? 'Estimated' : 'Submitted'}
                            />
                            <span className="truncate text-[12px] text-zinc-500 dark:text-neutral-400">
                              {record.vendorName ?? 'Vendor pending'}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                          {canManage ? (
                            <button
                              type="button"
                              onClick={() => onOpenLogServedFromForecast(record)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-orange-500/40 bg-orange-500/10 px-2.5 text-[12px] font-medium text-orange-400 transition-colors hover:bg-orange-500/20"
                            >
                              <span>Log Served</span>
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          ) : (
                            <span className="text-[11.5px] text-zinc-400">Submitted</span>
                          )}
                        </td>
                      </tr>
                      {isOpen ? (
                        <tr className={CANVAS_SUBROW}>
                          <td colSpan={6} className="px-4 py-3 text-[12.5px]">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                              <div>
                                <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                                  6-Way Dietary Split
                                </p>
                                <p className="mt-1 tabular-nums text-zinc-800 dark:text-neutral-200">
                                  Veg {record.vegCount} · NV {record.nonVegCount} · Egg {record.eggCount} ·
                                  Jain {record.jainCount} · Vegan {record.veganCount} · Special{' '}
                                  {record.medicalCount}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                                  Caterer Contact
                                </p>
                                <p className="mt-1 text-zinc-800 dark:text-neutral-200">
                                  {record.vendorName ?? 'Unassigned'}{' '}
                                  {record.vendorContactNumber ? `· ${record.vendorContactNumber}` : ''}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                                  Logged By & Notes
                                </p>
                                <p className="mt-1 text-zinc-600 dark:text-neutral-300">
                                  {record.submittedByName ?? 'System'}
                                  {record.notes ? ` · ${record.notes}` : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </BoundedCanvasRegion>

          {/* Compact Bottom Caterer Summary & WhatsApp Order Export */}
          <div className="flex flex-col gap-3 border-t border-zinc-200/80 pt-4 dark:border-white/[0.08] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] tabular-nums">
              <span>
                Total Ordered:{' '}
                <strong className="font-semibold text-zinc-900 dark:text-neutral-100">
                  {summaryTotals.total} plates
                </strong>
              </span>
              <span className="text-zinc-500 dark:text-neutral-400">
                Veg: <strong className="text-zinc-800 dark:text-neutral-200">{summaryTotals.veg}</strong> ·
                Non-Veg: <strong className="text-zinc-800 dark:text-neutral-200">{summaryTotals.nonVeg}</strong> ·
                Special/Other: <strong className="text-zinc-800 dark:text-neutral-200">{summaryTotals.special}</strong>
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handleCopyWhatsApp()}
              className={cn(FORM_BTN_PRIMARY, 'h-8 px-3 text-[12px]')}
            >
              {whatsappCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{whatsappCopied ? 'WhatsApp Order Copied' : 'Copy WhatsApp Caterer Order'}</span>
            </button>
          </div>
        </>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* TAB 2: MEAL LOGS & WASTE                                                   */
/* -------------------------------------------------------------------------- */
export function MealLogsWasteTab({
  projectId,
  mealDate,
  mealLogs,
  invoices,
  currency = 'INR',
  onDateChange,
  onOpenLogMeal,
  onPreviewInvoice,
}: {
  projectId: string
  mealDate: string
  mealLogs: FoodBeverageMealLogRecord[]
  invoices: FoodBeverageInvoiceRecord[]
  currency?: ProjectCurrency | string
  onDateChange: (nextDate: string) => void
  onOpenLogMeal: () => void
  onPreviewInvoice: (invoice: FoodBeverageInvoiceRecord) => void
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'high_waste' | 'matched'>('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const invoiceByMealLogId = useMemo(() => {
    const map = new Map<string, FoodBeverageInvoiceRecord>()
    for (const inv of invoices) {
      if (inv.mealLogId) map.set(inv.mealLogId, inv)
    }
    return map
  }, [invoices])

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase()
    return mealLogs.filter((row) => {
      if (filter === 'high_waste' && row.wastePercent <= 10) return false
      if (filter === 'matched' && row.wastePercent > 10) return false
      if (!q) return true
      return (
        row.department.toLowerCase().includes(q) ||
        (row.vendorName ?? '').toLowerCase().includes(q) ||
        row.mealPeriod.toLowerCase().includes(q)
      )
    })
  }, [filter, mealLogs, search])

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="date"
            value={mealDate}
            onChange={(e) => onDateChange(e.target.value)}
            aria-label="Meal log date"
            className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-[12.5px] text-zinc-900 focus:border-orange-500 focus:outline-none dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-neutral-100"
          />

          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dept, vendor..."
              className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-8 pr-7 text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:border-orange-500 focus:outline-none dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-neutral-100"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'high_waste', label: 'High Waste (>10%)' },
                { id: 'matched', label: 'Within Target' },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  filter === pill.id
                    ? 'border border-orange-500/45 bg-orange-500/15 text-orange-400'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        <button type="button" onClick={onOpenLogMeal} className={FORM_BTN_PRIMARY}>
          <Plus className="h-3.5 w-3.5" />
          Log Meal Served
        </button>
      </div>

      {filteredLogs.length === 0 ? (
        <EmptyCanvasState
          icon={Utensils}
          title={`No meal logs on ${formatDate(mealDate)}`}
          description="Log actual meals served from the Daily Meal Board or click Log Meal Served above."
          actionLabel="Log Meal Served"
          onAction={onOpenLogMeal}
        />
      ) : (
        <>
          {/* Mobile stacked hairline rows */}
          <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] md:hidden">
            {filteredLogs.map((row) => {
              const linkedInv = invoiceByMealLogId.get(row.id)
              const windowLabel = formatMealWindowLabel(resolveDisplayMealWindow(projectId, row))
              return (
                <div key={row.id} className="space-y-1.5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[13.5px] font-semibold text-zinc-900 dark:text-neutral-100">
                        {labelize(row.department)} · {windowLabel}
                      </p>
                      <p className="text-[12px] text-zinc-500 dark:text-neutral-400">
                        {row.vendorName ?? 'No vendor linked'} · Served {row.actualPeopleServed}/{row.forecastCount}
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
                        {formatCurrency(row.totalMealCost, currency as ProjectCurrency)}
                      </p>
                      <p
                        className={cn(
                          'text-[11.5px]',
                          row.wastePercent > 10 ? 'text-amber-400' : 'text-zinc-500',
                        )}
                      >
                        {row.wasteCount} waste ({row.wastePercent.toFixed(1)}%)
                      </p>
                    </div>
                  </div>
                  {linkedInv ? (
                    <button
                      type="button"
                      onClick={() => onPreviewInvoice(linkedInv)}
                      className="text-[12px] font-medium text-orange-500"
                    >
                      Inspect Draft Invoice ({linkedInv.invoiceNumber}) →
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>

          {/* Desktop 6-Col Consumption Ledger */}
          <BoundedCanvasRegion className="hidden md:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={CANVAS_TH}>Dept & Window</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Forecast vs. Served</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Unused / Waste %</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Total Cost</th>
                  <th className={CANVAS_TH}>Vendor</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((row) => {
                  const isOpen = expandedId === row.id
                  const linkedInv = invoiceByMealLogId.get(row.id)
                  const windowLabel = formatMealWindowLabel(resolveDisplayMealWindow(projectId, row))
                  return (
                    <Fragment key={row.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : row.id)}
                        className={cn(CANVAS_ROW, 'cursor-pointer')}
                      >
                        <td className="px-3 py-3.5">
                          <div className="flex items-center gap-1.5">
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                            )}
                            <div>
                              <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                                {labelize(row.department)} · {windowLabel}
                              </p>
                              <p className="text-[11.5px] text-zinc-500 dark:text-neutral-400">
                                {formatDate(row.mealDate)}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-right text-[13px] tabular-nums text-zinc-800 dark:text-neutral-200">
                          {row.forecastCount} → <strong>{row.actualPeopleServed}</strong>
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums">
                          <StatusBadge
                            variant={row.wastePercent > 15 ? 'rejected' : row.wastePercent > 10 ? 'warning' : 'stable'}
                            label={`${row.wasteCount} (${row.wastePercent.toFixed(1)}%)`}
                          />
                        </td>
                        <td className="px-3 py-3.5 text-right text-[13.5px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                          {formatCurrency(row.totalMealCost, currency as ProjectCurrency)}
                        </td>
                        <td className="px-3 py-3.5 text-[12.5px] text-zinc-600 dark:text-neutral-300">
                          {row.vendorName ?? 'Unlinked'}
                        </td>
                        <td className="px-3 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                          {linkedInv ? (
                            <button
                              type="button"
                              onClick={() => onPreviewInvoice(linkedInv)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200 px-2.5 text-[11.5px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
                            >
                              <Eye className="h-3 w-3" />
                              Invoice
                            </button>
                          ) : (
                            <span className="text-[11.5px] text-zinc-500">Logged</span>
                          )}
                        </td>
                      </tr>
                      {isOpen ? (
                        <tr className={CANVAS_SUBROW}>
                          <td colSpan={6} className="px-4 py-3 text-[12.5px]">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                              <div className="tabular-nums">
                                <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                                  Cost Breakdown
                                </p>
                                <p className="mt-1 text-zinc-800 dark:text-neutral-200">
                                  {row.actualPeopleServed} ×{' '}
                                  {formatCurrency(row.plateCost, currency as ProjectCurrency)} +{' '}
                                  {formatCurrency(row.extraExpense, currency as ProjectCurrency)} Tea/Extra
                                </p>
                              </div>
                              <div>
                                <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                                  Unused Plates & Variance
                                </p>
                                <p className="mt-1 tabular-nums text-zinc-800 dark:text-neutral-200">
                                  {row.unusedPlates} unused · Variance {row.varianceCount}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                                  Notes & Logged By
                                </p>
                                <p className="mt-1 text-zinc-600 dark:text-neutral-300">
                                  {row.createdByName ?? 'ProdSync User'}
                                  {row.expenseNotes ? ` · ${row.expenseNotes}` : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </BoundedCanvasRegion>
        </>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* TAB 3: VENDORS & INVOICES                                                  */
/* -------------------------------------------------------------------------- */
export function VendorsInvoicesTab({
  projectId,
  vendors,
  invoices,
  currency = 'INR',
  isUpdatingInvoice,
  onAddVendor,
  onEditVendor,
  onAddInvoice,
  onEditInvoice,
  onPreviewInvoice,
  onDownloadInvoice,
  onApproveInvoice,
  onRejectInvoice,
}: {
  projectId: string
  vendors: FoodBeverageVendorRecord[]
  invoices: FoodBeverageInvoiceRecord[]
  currency?: ProjectCurrency | string
  isUpdatingInvoice: boolean
  onAddVendor: () => void
  onEditVendor: (v: FoodBeverageVendorRecord) => void
  onAddInvoice: () => void
  onEditInvoice: (inv: FoodBeverageInvoiceRecord) => void
  onPreviewInvoice: (inv: FoodBeverageInvoiceRecord) => void
  onDownloadInvoice: (inv: FoodBeverageInvoiceRecord) => void
  onApproveInvoice: (inv: FoodBeverageInvoiceRecord) => void
  onRejectInvoice: (inv: FoodBeverageInvoiceRecord) => void
}) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'pending_approval' | 'approved' | 'rejected'>('all')
  const [copiedVendorId, setCopiedVendorId] = useState<string | null>(null)

  const filteredInvoices = useMemo(() => {
    if (statusFilter === 'all') return invoices
    return invoices.filter((inv) => resolveExclusiveInvoiceStatus(inv).key === statusFilter)
  }, [invoices, statusFilter])

  const handleCopyPhone = async (vendor: FoodBeverageVendorRecord) => {
    if (!vendor.phone) return
    const ok = await copyTextWithFallback(vendor.phone)
    if (ok) {
      setCopiedVendorId(vendor.id)
      window.setTimeout(() => setCopiedVendorId(null), 1600)
    }
  }

  return (
    <div className="space-y-6">
      {/* Zone A: Saved Vendor Rate Cards (Squarish Proportional 3-col Grid) */}
      <section aria-label="Saved Vendor Rate Cards" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
              Saved Caterer Rate Cards
            </h3>
            <p className="text-[12.5px] text-zinc-500 dark:text-neutral-400">
              One-click phone copy and default plate pricing for rapid logs.
            </p>
          </div>
          <button type="button" onClick={onAddVendor} className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-[12px]')}>
            <Plus className="h-3.5 w-3.5" />
            Add Vendor
          </button>
        </div>

        {vendors.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-y border-zinc-200/70 py-4 text-[13px] text-zinc-500 dark:border-white/[0.08] dark:text-neutral-400">
            <span className="inline-flex items-center gap-2">
              <Store className="h-4 w-4 text-zinc-400" />
              No saved caterer rate cards yet. Add a caterer to auto-fill plate costs and contacts.
            </span>
            <button type="button" onClick={onAddVendor} className="text-[12.5px] font-medium text-orange-500 hover:underline">
              + Create First Vendor
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {vendors.map((v) => {
              const rates = resolveVendorRateCard(projectId, v)
              const copied = copiedVendorId === v.id
              return (
                <div
                  key={v.id}
                  className="flex flex-col justify-between rounded-xl border border-zinc-200/80 bg-zinc-50/40 p-3.5 dark:border-white/[0.08] dark:bg-white/[0.02]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-semibold text-zinc-900 dark:text-neutral-100">
                        {v.name}
                      </p>
                      <p className="mt-0.5 truncate text-[12px] text-zinc-500 dark:text-neutral-400">
                        {v.category ?? 'Catering'} · {v.paymentTerms ?? 'Net Terms'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onEditVendor(v)}
                      aria-label={`Edit ${v.name}`}
                      className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-900 dark:hover:bg-white/[0.06] dark:hover:text-neutral-100"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-zinc-200/60 pt-2.5 text-[12px] tabular-nums dark:border-white/[0.06]">
                    <div className="text-zinc-600 dark:text-neutral-300">
                      <span>
                        Plate:{' '}
                        <strong className="text-zinc-900 dark:text-neutral-100">
                          {rates.defaultPlateRate > 0
                            ? formatCurrency(rates.defaultPlateRate, currency as ProjectCurrency)
                            : '—'}
                        </strong>
                      </span>
                      <span className="ml-2.5">
                        Tea:{' '}
                        <strong className="text-zinc-900 dark:text-neutral-100">
                          {rates.defaultTeaRate > 0
                            ? formatCurrency(rates.defaultTeaRate, currency as ProjectCurrency)
                            : '—'}
                        </strong>
                      </span>
                    </div>
                    {v.phone ? (
                      <button
                        type="button"
                        onClick={() => void handleCopyPhone(v)}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] font-medium text-orange-500 hover:bg-orange-500/10"
                      >
                        {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Phone className="h-3 w-3" />}
                        {copied ? 'Copied' : v.phone}
                      </button>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <TaperedDivider />

      {/* Zone B: Invoices & Mutual-Exclusive Approval Status Ledger */}
      <section aria-label="Catering Invoices Ledger" className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
              Catering Invoices ({filteredInvoices.length})
            </h3>
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'draft', label: 'Draft' },
                  { id: 'pending_approval', label: 'Pending Approval' },
                  { id: 'approved', label: 'Approved' },
                  { id: 'rejected', label: 'Rejected' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={cn(
                    'h-7 rounded-md px-2 text-[11.5px] font-medium transition-colors',
                    statusFilter === pill.id
                      ? 'border border-orange-500/45 bg-orange-500/15 text-orange-400'
                      : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                  )}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <button type="button" onClick={onAddInvoice} className={FORM_BTN_PRIMARY}>
            <Plus className="h-3.5 w-3.5" />
            New Invoice
          </button>
        </div>

        {filteredInvoices.length === 0 ? (
          <EmptyCanvasState
            icon={Receipt}
            title="No catering invoices match"
            description="Draft invoices generate automatically from logged meals or can be uploaded manually."
            actionLabel="Create Invoice"
            onAction={onAddInvoice}
          />
        ) : (
          <>
            {/* Mobile stacked rows */}
            <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] md:hidden">
              {filteredInvoices.map((inv) => {
                const statusMeta = resolveExclusiveInvoiceStatus(inv)
                return (
                  <div key={inv.id} className="space-y-2 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[13.5px] font-semibold text-zinc-900 dark:text-neutral-100">
                            {inv.invoiceNumber}
                          </span>
                          <StatusBadge variant={statusMeta.variant} label={statusMeta.label} />
                        </div>
                        <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                          {inv.vendorName ?? 'Vendor'} · {formatDate(inv.invoiceDate)}
                        </p>
                      </div>
                      <span className="shrink-0 text-[14px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                        {formatCurrency(inv.amount, currency as ProjectCurrency)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onPreviewInvoice(inv)}
                        className={cn(FORM_BTN_SECONDARY, 'h-7 px-2.5 text-[11.5px]')}
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditInvoice(inv)}
                        className={cn(FORM_BTN_SECONDARY, 'h-7 px-2.5 text-[11.5px]')}
                      >
                        Edit
                      </button>
                      {statusMeta.key !== 'approved' && statusMeta.key !== 'paid' ? (
                        <button
                          type="button"
                          disabled={isUpdatingInvoice}
                          onClick={() => onApproveInvoice(inv)}
                          className={cn(FORM_BTN_PRIMARY, 'h-7 px-2.5 text-[11.5px]')}
                        >
                          Approve
                        </button>
                      ) : null}
                      {statusMeta.key !== 'rejected' ? (
                        <button
                          type="button"
                          disabled={isUpdatingInvoice}
                          onClick={() => onRejectInvoice(inv)}
                          className="inline-flex h-7 items-center rounded-md border border-zinc-200 px-2.5 text-[11.5px] font-medium text-zinc-500 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400 dark:border-white/[0.1] dark:text-neutral-300"
                        >
                          Reject
                        </button>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Desktop 6-Col Invoice Ledger */}
            <BoundedCanvasRegion className="hidden md:block">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className={CANVAS_THEAD_ROW}>
                    <th className={CANVAS_TH}>Invoice # & Date</th>
                    <th className={CANVAS_TH}>Vendor & Dept</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Amount</th>
                    <th className={CANVAS_TH}>Status</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>PDF / Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvoices.map((inv) => {
                    const statusMeta = resolveExclusiveInvoiceStatus(inv)
                    return (
                      <tr key={inv.id} className={CANVAS_ROW}>
                        <td className="px-3 py-3.5">
                          <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                            {inv.invoiceNumber}
                          </p>
                          <p className="text-[11.5px] text-zinc-500 dark:text-neutral-400">
                            {formatDate(inv.invoiceDate)} · {inv.generatedFromMealLog ? 'Meal Auto-Draft' : 'Manual'}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 text-[13px] text-zinc-700 dark:text-neutral-300">
                          <p>{inv.vendorName ?? 'Unassigned Vendor'}</p>
                          <p className="text-[11.5px] text-zinc-500 dark:text-neutral-400">
                            {inv.department ? labelize(inv.department) : 'General'}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 text-right text-[14px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                          {formatCurrency(inv.amount, currency as ProjectCurrency)}
                        </td>
                        <td className="px-3 py-3.5">
                          <StatusBadge variant={statusMeta.variant} label={statusMeta.label} />
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onPreviewInvoice(inv)}
                              title="Preview Invoice PDF"
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200 px-2 text-[11.5px] text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
                            >
                              <Eye className="h-3 w-3" />
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => onDownloadInvoice(inv)}
                              title="Download PDF"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-400 dark:hover:bg-white/[0.05]"
                            >
                              <Download className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditInvoice(inv)}
                              className="inline-flex h-7 items-center rounded-md border border-zinc-200 px-2 text-[11.5px] text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
                            >
                              Edit
                            </button>
                            {statusMeta.key !== 'approved' && statusMeta.key !== 'paid' ? (
                              <button
                                type="button"
                                disabled={isUpdatingInvoice}
                                onClick={() => onApproveInvoice(inv)}
                                className={cn(FORM_BTN_PRIMARY, 'h-7 px-2.5 text-[11.5px]')}
                              >
                                Approve
                              </button>
                            ) : null}
                            {statusMeta.key !== 'rejected' ? (
                              <button
                                type="button"
                                disabled={isUpdatingInvoice}
                                onClick={() => onRejectInvoice(inv)}
                                className="inline-flex h-7 items-center rounded-md border border-zinc-200 px-2 text-[11.5px] text-zinc-500 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400 dark:border-white/[0.1] dark:text-neutral-300"
                              >
                                Reject
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </BoundedCanvasRegion>
          </>
        )}
      </section>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* TAB 4: COST & WASTE INSIGHTS                                               */
/* -------------------------------------------------------------------------- */
export function CostWasteInsightsTab({
  analytics,
  alerts,
  timeline,
  currency = 'INR',
  onInspectLog,
}: {
  analytics: FoodBeverageAnalyticsRecord | undefined
  alerts: FoodBeverageVarianceAlertRecord[]
  timeline: FoodBeverageActivityLogRecord[]
  currency?: ProjectCurrency | string
  onInspectLog: (dateStr: string) => void
}) {
  const depts = analytics?.departmentConsumption ?? []
  const vendors = analytics?.vendorPerformance ?? []
  const costTrend = analytics?.costTrend ?? []
  const maxDeptPlates = Math.max(
    1,
    ...depts.map((d) => Math.max(d.forecastCount, d.servedCount)),
  )
  const maxBurn = Math.max(1, ...costTrend.map((c) => c.totalCost))

  return (
    <div className="space-y-6">
      {/* Row 1: 2-Column Visual Charts (Proportional lg:grid-cols-12 w/ Vertical TaperedDivider) */}
      <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Forecast vs. Served Bar Visualization */}
        <section className="min-w-0 space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
                Forecast vs. Served by Department
              </h3>
              <p className="text-[12px] text-zinc-500 dark:text-neutral-400">
                Grey = forecasted plates · Brand orange = actual served.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-neutral-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-zinc-400 dark:bg-neutral-500" />
                Forecast
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-orange-500" />
                Served
              </span>
            </div>
          </div>

          {depts.length === 0 ? (
            <EmptyCanvasState
              icon={BarChart3}
              title="No consumption trend yet"
              description="Forecast vs. actual bars appear automatically once meal logs are saved."
            />
          ) : (
            <div className="max-h-[260px] space-y-3 overflow-y-auto pr-1 settings-scrollbar">
              {depts.map((dept) => {
                const fPct = Math.round((dept.forecastCount / maxDeptPlates) * 100)
                const sPct = Math.round((dept.servedCount / maxDeptPlates) * 100)
                return (
                  <div key={dept.department} className="space-y-1">
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="font-medium text-zinc-800 dark:text-neutral-200">
                        {labelize(dept.department)}
                      </span>
                      <span className="tabular-nums text-zinc-500 dark:text-neutral-400">
                        {dept.servedCount} / {dept.forecastCount} plates
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/70 dark:bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-zinc-400 dark:bg-neutral-500"
                          style={{ width: `${fPct}%` }}
                        />
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200/70 dark:bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-orange-500"
                          style={{ width: `${sPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <div className="hidden lg:pointer-events-none lg:absolute lg:inset-y-0 lg:left-[58.3333%] lg:block">
          <TaperedDivider orientation="vertical" />
        </div>

        {/* Right: Daily Spend & Waste Rate Summary */}
        <section className="min-w-0 space-y-3 lg:col-span-5 lg:pl-2">
          <div>
            <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
              Daily Burn & Accuracy
            </h3>
            <p className="text-[12px] text-zinc-500 dark:text-neutral-400">
              Recent catering spend trend and forecast alignment.
            </p>
          </div>

          <div className="grid grid-cols-2 divide-x divide-zinc-200/70 border-y border-zinc-200/70 py-2.5 dark:divide-white/[0.08] dark:border-white/[0.08]">
            <div className="pr-3">
              <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                Submitted Coverage
              </p>
              <p className="mt-0.5 text-[15px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                {analytics?.forecastCoverage.submitted ?? 0} / {analytics?.forecastCoverage.total ?? 0}
              </p>
            </div>
            <div className="pl-3">
              <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                Avg Variance
              </p>
              <p className="mt-0.5 text-[15px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                {analytics?.forecastAccuracy.averageVariancePercent?.toFixed(1) ?? '0.0'}%
              </p>
            </div>
          </div>

          {costTrend.length === 0 ? (
            <p className="py-6 text-center text-[12.5px] text-zinc-500 dark:text-neutral-400">
              No daily cost trend data yet.
            </p>
          ) : (
            <div className="max-h-[190px] space-y-2.5 overflow-y-auto pr-1 settings-scrollbar">
              {costTrend.slice(-7).map((point) => {
                const wPct = Math.round((point.totalCost / maxBurn) * 100)
                return (
                  <div key={point.date} className="space-y-1">
                    <div className="flex items-center justify-between text-[12px] tabular-nums">
                      <span className="text-zinc-600 dark:text-neutral-300">{formatDate(point.date)}</span>
                      <span className="font-medium text-zinc-900 dark:text-neutral-100">
                        {formatCurrency(point.totalCost, currency as ProjectCurrency)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200/70 dark:bg-white/[0.06]">
                      <div className="h-full rounded-full bg-orange-500" style={{ width: `${wPct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      <TaperedDivider />

      {/* Row 2: 2-Column Proportional Tables (Department Consumption | Vendor Performance) */}
      <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="min-w-0 space-y-2.5">
          <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
            Department Consumption
          </h3>
          {depts.length === 0 ? (
            <p className="py-4 text-[12.5px] text-zinc-500 dark:text-neutral-400">
              No department consumption logged yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className={CANVAS_THEAD_ROW}>
                    <th className={CANVAS_TH}>Dept</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Served</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Variance</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {depts.map((item) => (
                    <tr key={item.department} className={CANVAS_ROW}>
                      <td className="px-3 py-2.5 text-[13px] font-medium text-zinc-900 dark:text-neutral-100">
                        {labelize(item.department)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[12.5px] tabular-nums text-zinc-600 dark:text-neutral-300">
                        {item.servedCount}/{item.forecastCount}
                      </td>
                      <td
                        className={cn(
                          'px-3 py-2.5 text-right text-[12.5px] tabular-nums',
                          item.varianceCount > 0 ? 'text-amber-400' : 'text-zinc-600 dark:text-neutral-300',
                        )}
                      >
                        {item.varianceCount}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[13px] font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
                        {formatCurrency(item.totalCost, currency as ProjectCurrency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="hidden lg:pointer-events-none lg:absolute lg:inset-y-0 lg:left-1/2 lg:block">
          <TaperedDivider orientation="vertical" />
        </div>

        <section className="min-w-0 space-y-2.5 lg:pl-2">
          <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
            Vendor Performance
          </h3>
          {vendors.length === 0 ? (
            <p className="py-4 text-[12.5px] text-zinc-500 dark:text-neutral-400">
              Vendor metrics populate after invoices & meal logs sync.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className={CANVAS_THEAD_ROW}>
                    <th className={CANVAS_TH}>Vendor</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Served</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Variance %</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Billed</th>
                  </tr>
                </thead>
                <tbody>
                  {vendors.map((v) => (
                    <tr key={v.vendorName} className={CANVAS_ROW}>
                      <td className="px-3 py-2.5 text-[13px] font-medium text-zinc-900 dark:text-neutral-100">
                        {v.vendorName}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[12.5px] tabular-nums text-zinc-600 dark:text-neutral-300">
                        {v.servedCount}/{v.forecastCount}
                      </td>
                      <td
                        className={cn(
                          'px-3 py-2.5 text-right text-[12.5px] tabular-nums',
                          v.variancePercent > 10 ? 'text-red-400' : 'text-zinc-600 dark:text-neutral-300',
                        )}
                      >
                        {v.variancePercent.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2.5 text-right text-[13px] font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
                        {formatCurrency(v.invoiceTotal, currency as ProjectCurrency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <TaperedDivider />

      {/* Row 3: 2-Column Bounded Audit Panels (Variance Alerts | Activity Audit Timeline) */}
      <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="min-w-0 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
              Variance Alerts ({alerts.length})
            </h3>
          </div>
          {alerts.length === 0 ? (
            <div className="border-y border-zinc-200/70 py-6 text-center text-[12.5px] text-zinc-500 dark:border-white/[0.08] dark:text-neutral-400">
              No meal variance alerts detected.
            </div>
          ) : (
            <div className="max-h-[340px] divide-y divide-zinc-200/70 overflow-y-auto border-y border-zinc-200/70 dark:divide-white/[0.06] dark:border-white/[0.08] settings-scrollbar">
              {alerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-start justify-between gap-3 py-3 pr-1"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <AlertTriangle
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          alert.severity === 'critical' ? 'text-red-500' : 'text-amber-400',
                        )}
                      />
                      <span className="text-[13px] font-medium text-zinc-900 dark:text-neutral-100">
                        {labelize(alert.department)}
                      </span>
                      <span className="text-[11.5px] tabular-nums text-amber-400">
                        {alert.variancePercent.toFixed(1)}%
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] text-zinc-500 dark:text-neutral-400">
                      {alert.message} · {formatDate(alert.alertDate)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspectLog(alert.alertDate)}
                    className="shrink-0 text-[12px] font-medium text-orange-500 hover:underline"
                  >
                    Inspect Log →
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="hidden lg:pointer-events-none lg:absolute lg:inset-y-0 lg:left-1/2 lg:block">
          <TaperedDivider orientation="vertical" />
        </div>

        <section className="min-w-0 space-y-2.5 lg:pl-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
              Activity Audit Timeline
            </h3>
          </div>
          {timeline.length === 0 ? (
            <div className="border-y border-zinc-200/70 py-6 text-center text-[12.5px] text-zinc-500 dark:border-white/[0.08] dark:text-neutral-400">
              <History className="mx-auto mb-1.5 h-4 w-4 text-zinc-400" />
              No recent Food & Beverages activity logged.
            </div>
          ) : (
            <div className="max-h-[340px] divide-y divide-zinc-200/70 overflow-y-auto border-y border-zinc-200/70 dark:divide-white/[0.06] dark:border-white/[0.08] settings-scrollbar">
              {timeline.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-2.5 pr-1">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-zinc-900 dark:text-neutral-100">
                      {item.summary}
                    </p>
                    <p className="text-[11.5px] text-zinc-500 dark:text-neutral-400">
                      {item.actorUserName ?? 'ProdSync User'} · {timeAgo(item.createdAt)}
                    </p>
                  </div>
                  <span className="shrink-0 rounded border border-zinc-200 px-2 py-0.5 text-[10.5px] uppercase tracking-wider text-zinc-500 dark:border-white/[0.08] dark:text-neutral-400">
                    {labelize(item.action)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
