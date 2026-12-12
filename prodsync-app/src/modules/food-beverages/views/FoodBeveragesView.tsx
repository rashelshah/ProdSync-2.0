import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { BarChart3, CalendarClock, Plus, Receipt, Utensils } from 'lucide-react'
import {
  OpenKpiStrip,
  OperationalAlertBanner,
  type OpenKpiItem,
} from '@/components/shared/DepartmentCanvas'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { ErrorState, PageLoader } from '@/components/system/SystemStates'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { normalizeCrewPlanningDepartments } from '@/modules/projects/planningTemplates'
import { actorsService } from '@/services/actors.service'
import { crewService } from '@/services/crew.service'
import { projectsService } from '@/services/projects.service'
import { formatCurrency } from '@/utils'
import {
  AutoFillConflictModal,
  FoodInvoiceModal,
  InvoicePdfPreviewModal,
  LogMealServedModal,
  QuickForecastModal,
  RejectInvoiceModal,
  VendorRateCardModal,
} from '../components/FoodBeveragesModals'
import {
  CostWasteInsightsTab,
  DailyMealBoardTab,
  MealLogsWasteTab,
  VendorsInvoicesTab,
  type FoodCanvasTabId,
} from '../components/FoodBeveragesWorkspaceTabs'
import { foodBeveragesService } from '../service'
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
  resolveExclusiveInvoiceStatus,
  saveForecastWindowTag,
  saveVendorRateCard,
  type ExtendedMealWindow,
} from '../utils/foodBeveragesAdapter'

const ALL_TABS: readonly ModuleTabItem<FoodCanvasTabId>[] = [
  { id: 'daily-board', label: 'Daily Meal Board', icon: CalendarClock },
  { id: 'meal-logs', label: 'Meal Logs & Waste', icon: Utensils },
  { id: 'vendors-invoices', label: 'Vendors & Invoices', icon: Receipt },
  { id: 'insights', label: 'Cost & Waste Insights', icon: BarChart3 },
]

function todayIso() {
  return new Date().toISOString().slice(0, 10)
}

function tomorrowIso() {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function yesterdayOf(dateStr: string) {
  const base = new Date(`${dateStr}T00:00:00Z`)
  if (Number.isNaN(base.getTime())) return todayIso()
  base.setUTCDate(base.getUTCDate() - 1)
  return base.toISOString().slice(0, 10)
}

function mapTabFromParam(raw: string | null, allowed: FoodCanvasTabId[]): FoodCanvasTabId {
  if (raw === 'daily-board' || raw === 'overview' || raw === 'forecasting') {
    return allowed.includes('daily-board') ? 'daily-board' : allowed[0]
  }
  if (raw === 'meal-logs') {
    return allowed.includes('meal-logs') ? 'meal-logs' : allowed[0]
  }
  if (raw === 'vendors-invoices' || raw === 'invoices') {
    return allowed.includes('vendors-invoices') ? 'vendors-invoices' : allowed[0]
  }
  if (raw === 'insights' || raw === 'analytics' || raw === 'timeline') {
    return allowed.includes('insights') ? 'insights' : allowed[0]
  }
  return allowed[0]
}

function normalizeDepartmentToken(raw: string) {
  const token = raw.trim().toLowerCase()
  if (token.includes('camera')) return 'camera'
  if (token.includes('art')) return 'art'
  if (token.includes('transport')) return 'transport'
  if (token.includes('direct')) return 'direction'
  if (token.includes('wardrobe') || token.includes('costume')) return 'wardrobe'
  if (token.includes('actor') || token.includes('cast')) return 'actors'
  if (token.includes('post')) return 'post'
  return 'production'
}

export function FoodBeveragesView() {
  const queryClient = useQueryClient()
  const user = useProjectUser()
  const { activeProjectId, activeProject, isLoadingProjectContext, isErrorProjectContext } =
    useResolvedProjectContext()
  const [searchParams, setSearchParams] = useSearchParams()

  const isForecastOnly = user?.role === 'HOD'
  const canManage = !isForecastOnly
  const currency = activeProject?.currency ?? 'INR'

  const allowedTabs = useMemo<FoodCanvasTabId[]>(
    () => (isForecastOnly ? ['daily-board'] : ['daily-board', 'meal-logs', 'vendors-invoices', 'insights']),
    [isForecastOnly],
  )
  const selectedTab = mapTabFromParam(searchParams.get('tab'), allowedTabs)

  const setTab = useCallback(
    (nextTab: FoodCanvasTabId) => {
      setSearchParams(
        (params) => {
          params.set('tab', nextTab)
          return params
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  // Dates for Forecast Board and Meal Logs
  const [forecastDate, setForecastDate] = useState(tomorrowIso)
  const [mealDate, setMealDate] = useState(todayIso)

  // Queries
  const overviewQ = useQuery({
    queryKey: ['food-beverages-overview', activeProjectId],
    queryFn: () => foodBeveragesService.getOverview(activeProjectId!),
    enabled: Boolean(activeProjectId && canManage),
    staleTime: 20_000,
  })
  const forecastsQ = useQuery({
    queryKey: ['food-beverages-forecasts', activeProjectId, forecastDate],
    queryFn: () => foodBeveragesService.getForecasts(activeProjectId!, forecastDate),
    enabled: Boolean(activeProjectId),
    staleTime: 20_000,
  })
  const mealLogsQ = useQuery({
    queryKey: ['food-beverages-meal-logs', activeProjectId, mealDate],
    queryFn: () => foodBeveragesService.getMealLogs(activeProjectId!, mealDate),
    enabled: Boolean(activeProjectId && canManage),
    staleTime: 20_000,
  })
  const vendorsQ = useQuery({
    queryKey: ['food-beverages-vendors', activeProjectId],
    queryFn: () => foodBeveragesService.getVendors(activeProjectId!),
    enabled: Boolean(activeProjectId),
    staleTime: 30_000,
  })
  const invoicesQ = useQuery({
    queryKey: ['food-beverages-invoices', activeProjectId],
    queryFn: () => foodBeveragesService.getInvoices(activeProjectId!),
    enabled: Boolean(activeProjectId && canManage),
    staleTime: 20_000,
  })
  const analyticsQ = useQuery({
    queryKey: ['food-beverages-analytics', activeProjectId],
    queryFn: () => foodBeveragesService.getAnalytics(activeProjectId!),
    enabled: Boolean(activeProjectId && canManage),
    staleTime: 30_000,
  })
  const alertsQ = useQuery({
    queryKey: ['food-beverages-alerts', activeProjectId],
    queryFn: () => foodBeveragesService.getAlerts(activeProjectId!),
    enabled: Boolean(activeProjectId && canManage),
    staleTime: 20_000,
  })
  const timelineQ = useQuery({
    queryKey: ['food-beverages-timeline', activeProjectId],
    queryFn: () => foodBeveragesService.getTimeline(activeProjectId!),
    enabled: Boolean(activeProjectId && canManage),
    staleTime: 20_000,
  })

  // Modal & Action states
  const [quickForecastOpen, setQuickForecastOpen] = useState(false)
  const [forecastError, setForecastError] = useState<string | null>(null)

  const [logMealOpen, setLogMealOpen] = useState(false)
  const [prefillForecast, setPrefillForecast] = useState<FoodBeverageForecastRecord | null>(null)
  const [mealLogError, setMealLogError] = useState<string | null>(null)

  const [vendorModalOpen, setVendorModalOpen] = useState(false)
  const [editingVendor, setEditingVendor] = useState<FoodBeverageVendorRecord | null>(null)
  const [vendorError, setVendorError] = useState<string | null>(null)

  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false)
  const [editingInvoice, setEditingInvoice] = useState<FoodBeverageInvoiceRecord | null>(null)
  const [invoiceError, setInvoiceError] = useState<string | null>(null)
  const [rejectInvoiceTarget, setRejectInvoiceTarget] = useState<FoodBeverageInvoiceRecord | null>(null)

  const [autoFillModalOpen, setAutoFillModalOpen] = useState(false)
  const [pendingDeptEstimates, setPendingDeptEstimates] = useState<Array<{ dept: string; count: number }>>([])
  const [isAutoFilling, setIsAutoFilling] = useState(false)
  const [isCloningYesterday, setIsCloningYesterday] = useState(false)

  // Invoice PDF preview
  const [invoicePreview, setInvoicePreview] = useState<{
    invoiceId: string
    invoiceNumber: string
    url: string | null
    loading: boolean
    error: string | null
  } | null>(null)
  const previewReqRef = useRef(0)

  useEffect(() => {
    const currentUrl = invoicePreview?.url
    return () => {
      if (currentUrl) window.URL.revokeObjectURL(currentUrl)
    }
  }, [invoicePreview?.url])

  const openInvoicePreview = async (invoiceId: string, invoiceNumber: string) => {
    if (!activeProjectId) return
    const reqId = previewReqRef.current + 1
    previewReqRef.current = reqId
    setInvoicePreview({ invoiceId, invoiceNumber, url: null, loading: true, error: null })
    try {
      const { blob } = await foodBeveragesService.getInvoicePdf(invoiceId, activeProjectId)
      if (previewReqRef.current !== reqId) return
      const url = window.URL.createObjectURL(blob)
      setInvoicePreview({ invoiceId, invoiceNumber, url, loading: false, error: null })
    } catch (error) {
      if (previewReqRef.current !== reqId) return
      setInvoicePreview({
        invoiceId,
        invoiceNumber,
        url: null,
        loading: false,
        error: resolveErrorMessage(error, 'Could not load invoice PDF.'),
      })
    }
  }

  const downloadInvoicePdf = async (invoiceId: string) => {
    if (!activeProjectId) return
    try {
      await foodBeveragesService.downloadInvoicePdf(invoiceId, activeProjectId)
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not download invoice PDF.'))
    }
  }

  const invalidateFoodQueries = useCallback(async () => {
    if (!activeProjectId) return
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['food-beverages-forecasts', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['food-beverages-meal-logs', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['food-beverages-vendors', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['food-beverages-invoices', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['food-beverages-overview', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['food-beverages-analytics', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['food-beverages-alerts', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['food-beverages-timeline', activeProjectId] }),
    ])
  }, [activeProjectId, queryClient])

  // Mutations
  const createForecastMutation = useMutation({
    mutationFn: async ({
      payload,
      windowType,
    }: {
      payload: FoodBeverageForecastInput
      windowType: ExtendedMealWindow
    }) => {
      const created = await foodBeveragesService.createForecast(payload)
      saveForecastWindowTag(activeProjectId!, created.id, windowType)
      saveForecastWindowTag(
        activeProjectId!,
        `${created.forecastDate}:${created.department}:${created.mealPeriod ?? 'all'}`,
        windowType,
      )
      return created
    },
    onSuccess: async () => {
      setForecastError(null)
      setQuickForecastOpen(false)
      showSuccess('Forecast saved to Daily Meal Board.')
      await invalidateFoodQueries()
    },
    onError: (error) => {
      setForecastError(resolveErrorMessage(error, 'Could not save forecast.'))
    },
  })

  const createMealLogMutation = useMutation({
    mutationFn: ({
      payload,
    }: {
      payload: FoodBeverageMealLogInput
      generateDraftInvoice: boolean
    }) => foodBeveragesService.createMealLog(payload),
    onSuccess: async (_data, variables) => {
      setMealLogError(null)
      setLogMealOpen(false)
      setPrefillForecast(null)
      showSuccess(
        variables.generateDraftInvoice
          ? 'Meal log saved & Draft invoice generated.'
          : 'Meal log saved.',
      )
      await invalidateFoodQueries()
    },
    onError: (error) => {
      setMealLogError(resolveErrorMessage(error, 'Could not save meal log.'))
    },
  })

  const saveVendorMutation = useMutation({
    mutationFn: async ({
      payload,
      rates,
      vendorId,
    }: {
      payload: FoodBeverageVendorInput
      rates: { defaultPlateRate: number; defaultTeaRate: number }
      vendorId?: string
    }) => {
      const vendor = vendorId
        ? await foodBeveragesService.updateVendor(vendorId, payload)
        : await foodBeveragesService.createVendor(payload)
      saveVendorRateCard(activeProjectId!, {
        vendorId: vendor.id,
        defaultPlateRate: rates.defaultPlateRate,
        defaultTeaRate: rates.defaultTeaRate,
        specialty: payload.category ?? undefined,
      })
      return vendor
    },
    onSuccess: async (_vendor, vars) => {
      setVendorError(null)
      setVendorModalOpen(false)
      setEditingVendor(null)
      showSuccess(vars.vendorId ? 'Vendor rate card updated.' : 'Vendor added.')
      await invalidateFoodQueries()
    },
    onError: (error) => {
      setVendorError(resolveErrorMessage(error, 'Could not save vendor.'))
    },
  })

  const saveInvoiceMutation = useMutation({
    mutationFn: ({
      payload,
      file,
      invoiceId,
    }: {
      payload: FoodBeverageInvoiceInput
      file?: File | null
      invoiceId?: string | null
    }) =>
      invoiceId
        ? foodBeveragesService.updateInvoice(invoiceId, payload, file)
        : foodBeveragesService.createInvoice(payload, file),
    onSuccess: async (_inv, vars) => {
      setInvoiceError(null)
      setInvoiceModalOpen(false)
      setEditingInvoice(null)
      setRejectInvoiceTarget(null)
      showSuccess(
        vars.payload.status === 'approved'
          ? 'Invoice approved.'
          : vars.payload.status === 'rejected'
            ? 'Invoice rejected.'
            : vars.invoiceId
              ? 'Invoice updated.'
              : 'Invoice created.',
      )
      await invalidateFoodQueries()
    },
    onError: (error) => {
      setInvoiceError(resolveErrorMessage(error, 'Could not update invoice.'))
      showError(resolveErrorMessage(error, 'Could not update invoice.'))
    },
  })

  // Auto-Fill & Clone Yesterday automation handlers
  const forecasts = useMemo(() => forecastsQ.data ?? [], [forecastsQ.data])
  const dayForecasts = useMemo(
    () => forecasts.filter((f) => f.forecastDate === forecastDate),
    [forecastDate, forecasts],
  )

  const commitAutoFillForecasts = async (
    estimates: Array<{ dept: string; count: number }>,
    mode: 'missing_only' | 'overwrite_all',
  ) => {
    if (!activeProjectId) return
    setIsAutoFilling(true)
    try {
      const existingDepts = new Set(
        dayForecasts.filter((f) => !f.isEstimated).map((f) => f.department.toLowerCase()),
      )
      const targets =
        mode === 'missing_only'
          ? estimates.filter((e) => !existingDepts.has(e.dept.toLowerCase()))
          : estimates

      if (targets.length === 0) {
        showSuccess('All planned departments already have forecasts for this date.')
        setAutoFillModalOpen(false)
        return
      }

      for (const item of targets) {
        const veg = Math.ceil(item.count * 0.55)
        const nonVeg = Math.max(0, item.count - veg)
        await foodBeveragesService.createForecast({
          projectId: activeProjectId,
          forecastDate,
          department: item.dept,
          expectedCrewCount: item.count,
          vegCount: veg,
          nonVegCount: nonVeg,
          eggCount: 0,
          jainCount: 0,
          veganCount: 0,
          medicalCount: 0,
          mealPeriod: 'lunch',
          notes: 'Auto-filled from Crew & Call Sheet data',
        })
      }

      setAutoFillModalOpen(false)
      showSuccess(`Auto-filled ${targets.length} department forecast${targets.length === 1 ? '' : 's'}.`)
      await invalidateFoodQueries()
    } catch (error) {
      showError(resolveErrorMessage(error, 'Auto-fill could not complete all forecasts.'))
    } finally {
      setIsAutoFilling(false)
    }
  }

  const handleAutoFillTrigger = async () => {
    if (!activeProjectId) return
    setIsAutoFilling(true)
    try {
      const [planningRes, crewRes, callSheetsRes] = await Promise.all([
        projectsService.getProjectPlanning(activeProjectId).catch(() => null),
        crewService.getCrew(activeProjectId).catch(() => []),
        actorsService.getCallSheets(activeProjectId).catch(() => ({ callSheets: [], groupedByDate: [] })),
      ])

      const deptCounts = new Map<string, number>()

      // 1. From project planning crew sections
      const crewSection = planningRes?.sections?.find((s) => s.sectionType === 'crew_planning')
      const plannedDepts = normalizeCrewPlanningDepartments(crewSection?.payload)
      for (const dept of plannedDepts) {
        const sum = dept.roles
          .filter((r) => r.isPlanned)
          .reduce((s, r) => s + r.estimatedCount, 0)
        if (sum > 0) {
          const key = normalizeDepartmentToken(dept.moduleKey || dept.name)
          deptCounts.set(key, Math.max(deptCounts.get(key) ?? 0, sum))
        }
      }

      // 2. From live crew records
      for (const member of crewRes) {
        const key = normalizeDepartmentToken(member.department)
        deptCounts.set(key, (deptCounts.get(key) ?? 0) + 1)
      }

      // 3. From call sheets on forecastDate (or cast count baseline)
      const matchingSheets = (callSheetsRes.callSheets ?? []).filter(
        (s) => s.shootDate === forecastDate,
      )
      if (matchingSheets.length > 0) {
        const castTotal = matchingSheets.reduce(
          (sum, sheet) => sum + Math.max(1, sheet.assignments?.length ?? 1),
          0,
        )
        deptCounts.set('actors', Math.max(deptCounts.get('actors') ?? 0, castTotal))
      }

      const estimates = Array.from(deptCounts.entries())
        .filter(([, count]) => count > 0)
        .map(([dept, count]) => ({ dept, count }))

      if (estimates.length === 0) {
        showError('No planned crew or call sheet assignments found to auto-fill.')
        return
      }

      const manualExisting = dayForecasts.filter((f) => !f.isEstimated).length
      if (manualExisting > 0) {
        setPendingDeptEstimates(estimates)
        setAutoFillModalOpen(true)
      } else {
        await commitAutoFillForecasts(estimates, 'overwrite_all')
      }
    } finally {
      setIsAutoFilling(false)
    }
  }

  const handleCloneYesterday = async () => {
    if (!activeProjectId) return
    setIsCloningYesterday(true)
    try {
      const yesterdayDate = yesterdayOf(forecastDate)
      const prevRows = await foodBeveragesService.getForecasts(activeProjectId, yesterdayDate)
      const source = prevRows.filter((r) => r.forecastDate === yesterdayDate)
      if (source.length === 0) {
        showError(`No forecasts found on ${yesterdayDate} to clone.`)
        return
      }

      const existingDepts = new Set(
        dayForecasts.filter((f) => !f.isEstimated).map((f) => f.department.toLowerCase()),
      )
      const missing = source.filter((s) => !existingDepts.has(s.department.toLowerCase()))
      if (missing.length === 0) {
        showSuccess('All departments from yesterday already exist on this date.')
        return
      }

      for (const src of missing) {
        await foodBeveragesService.createForecast({
          projectId: activeProjectId,
          forecastDate,
          department: src.department,
          expectedCrewCount: src.expectedCrewCount ?? src.mealCount,
          vegCount: src.vegCount,
          nonVegCount: src.nonVegCount,
          eggCount: src.eggCount,
          jainCount: src.jainCount,
          veganCount: src.veganCount,
          medicalCount: src.medicalCount,
          vendorName: src.vendorName ?? undefined,
          vendorContactNumber: src.vendorContactNumber ?? undefined,
          mealPeriod: src.mealPeriod,
          notes: src.notes ?? undefined,
        })
      }

      showSuccess(`Cloned ${missing.length} department forecast${missing.length === 1 ? '' : 's'} from ${yesterdayDate}.`)
      await invalidateFoodQueries()
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not clone previous day forecasts.'))
    } finally {
      setIsCloningYesterday(false)
    }
  }

  if (isLoadingProjectContext) {
    return <PageLoader open message="Loading Food & Beverages workspace..." />
  }

  if (isErrorProjectContext || !activeProjectId) {
    return (
      <ErrorState
        message="Project context is unavailable."
        retry={() => window.location.reload()}
      />
    )
  }

  if (forecastsQ.isError) {
    return (
      <ErrorState
        message="Could not load the Food & Beverages workspace."
        retry={() => void invalidateFoodQueries()}
      />
    )
  }

  const mealLogs = mealLogsQ.data ?? []
  const vendors = vendorsQ.data ?? []
  const invoices = invoicesQ.data ?? []
  const alerts = alertsQ.data ?? []
  const timeline = timelineQ.data ?? []
  const overview = overviewQ.data
  const analytics = analyticsQ.data

  const pendingInvoiceCount = invoices.filter(
    (inv) => resolveExclusiveInvoiceStatus(inv).key === 'pending_approval',
  ).length

  const wastePct = overview?.wastePercent ?? analytics?.wasteSummary.averageWastePercent ?? 0
  const kpiItems: OpenKpiItem[] = canManage
    ? [
        {
          id: 'todays-meals',
          label: "Today's Meals",
          value: `${overview?.mealsServed ?? 0} / ${overview?.todaysForecast ?? 0}`,
          subtext:
            overview?.variance && overview.variance !== 0
              ? `Variance: ${overview.variance > 0 ? `+${overview.variance}` : overview.variance} plates`
              : 'Aligned with scheduled meals',
          tone:
            overview?.variance && Math.abs(overview.variance) > 15 ? 'warning' : 'default',
        },
        {
          id: 'waste-rate',
          label: 'Waste Rate',
          value: `${wastePct.toFixed(1)}%`,
          subtext: `${analytics?.wasteSummary.totalWaste ?? 0} wasted meals overall`,
          tone: wastePct > 20 ? 'critical' : wastePct > 10 ? 'warning' : 'default',
        },
        {
          id: 'catering-spend',
          label: 'Catering Spend',
          value: formatCurrency(overview?.monthlyBurn ?? 0, currency),
          subtext: `Today: ${formatCurrency(overview?.costToday ?? 0, currency)} logged`,
        },
        {
          id: 'cost-per-head',
          label: 'Blended Cost / Head',
          value: formatCurrency(analytics?.costSummary.costPerPerson ?? 0, currency),
          subtext:
            pendingInvoiceCount > 0
              ? `${pendingInvoiceCount} invoice${pendingInvoiceCount === 1 ? '' : 's'} pending approval`
              : 'All invoices reviewed',
          tone: pendingInvoiceCount > 0 ? 'warning' : 'default',
        },
      ]
    : [
        {
          id: 'board-date',
          label: 'Forecast Date',
          value: forecastDate,
          subtext: `${dayForecasts.length} department rows planned`,
        },
        {
          id: 'total-plates',
          label: 'Scheduled Plates',
          value: String(dayForecasts.reduce((s, r) => s + (r.expectedCrewCount ?? r.mealCount), 0)),
          subtext: 'Submitted for unit catering',
        },
      ]

  const criticalAlertsCount = alerts.filter((a) => a.severity === 'critical').length
  const tabsWithCounts = ALL_TABS.filter((t) => allowedTabs.includes(t.id)).map((t) => {
    if (t.id === 'daily-board') return { ...t, badge: dayForecasts.length || undefined }
    if (t.id === 'meal-logs') return { ...t, badge: mealLogs.length || undefined }
    if (t.id === 'vendors-invoices') return { ...t, badge: pendingInvoiceCount || undefined }
    if (t.id === 'insights') return { ...t, badge: alerts.length || undefined }
    return t
  })

  return (
    <div className="page-shell space-y-5">
      <PageHeader
        eyebrow="CATERING & MEAL OPS"
        title="Food & Beverages"
        subtitle="Plan daily meal windows, track consumption waste, and manage caterer invoices."
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                setForecastError(null)
                setQuickForecastOpen(true)
              }}
              className={canManage ? FORM_BTN_SECONDARY : FORM_BTN_PRIMARY}
            >
              <Plus className="h-3.5 w-3.5" />
              Quick Forecast
            </button>
            {canManage ? (
              <button
                type="button"
                onClick={() => {
                  setPrefillForecast(null)
                  setMealLogError(null)
                  setLogMealOpen(true)
                }}
                className={FORM_BTN_PRIMARY}
              >
                <Plus className="h-3.5 w-3.5" />
                Log Meal Served
              </button>
            ) : null}
          </>
        }
      />

      <OpenKpiStrip items={kpiItems} />

      {canManage ? (
        <OperationalAlertBanner
          count={alerts.length}
          tone={criticalAlertsCount > 0 ? 'critical' : 'warning'}
          summary={`${alerts.length} catering variance alert${alerts.length === 1 ? '' : 's'}${
            criticalAlertsCount > 0 ? ` (${criticalAlertsCount} critical)` : ''
          }`}
          actionLabel="View Insights"
          onViewAlerts={() => setTab('insights')}
        />
      ) : null}

      <ModuleTabs
        tabs={tabsWithCounts}
        activeTab={selectedTab}
        onChange={setTab}
        ariaLabel="Food and beverages workspace navigation"
        idPrefix="fnb-tab"
      />

      {selectedTab === 'daily-board' ? (
        <DailyMealBoardTab
          projectId={activeProjectId}
          projectName={activeProject?.name ?? 'ProdSync Production'}
          targetDate={forecastDate}
          todayIso={todayIso()}
          tomorrowIso={tomorrowIso()}
          forecasts={forecasts}
          canManage={canManage}
          isAutoFilling={isAutoFilling}
          isCloningYesterday={isCloningYesterday}
          onDateChange={setForecastDate}
          onAutoFill={() => void handleAutoFillTrigger()}
          onCloneYesterday={() => void handleCloneYesterday()}
          onOpenQuickForecast={() => {
            setForecastError(null)
            setQuickForecastOpen(true)
          }}
          onOpenLogServedFromForecast={(forecast) => {
            setPrefillForecast(forecast)
            setMealDate(forecast.forecastDate)
            setMealLogError(null)
            setLogMealOpen(true)
          }}
        />
      ) : null}

      {selectedTab === 'meal-logs' && canManage ? (
        <MealLogsWasteTab
          projectId={activeProjectId}
          mealDate={mealDate}
          mealLogs={mealLogs}
          invoices={invoices}
          currency={currency}
          onDateChange={setMealDate}
          onOpenLogMeal={() => {
            setPrefillForecast(null)
            setMealLogError(null)
            setLogMealOpen(true)
          }}
          onPreviewInvoice={(inv) => void openInvoicePreview(inv.id, inv.invoiceNumber)}
        />
      ) : null}

      {selectedTab === 'vendors-invoices' && canManage ? (
        <VendorsInvoicesTab
          projectId={activeProjectId}
          vendors={vendors}
          invoices={invoices}
          currency={currency}
          isUpdatingInvoice={saveInvoiceMutation.isPending}
          onAddVendor={() => {
            setEditingVendor(null)
            setVendorError(null)
            setVendorModalOpen(true)
          }}
          onEditVendor={(vendor) => {
            setEditingVendor(vendor)
            setVendorError(null)
            setVendorModalOpen(true)
          }}
          onAddInvoice={() => {
            setEditingInvoice(null)
            setInvoiceError(null)
            setInvoiceModalOpen(true)
          }}
          onEditInvoice={(invoice) => {
            setEditingInvoice(invoice)
            setInvoiceError(null)
            setInvoiceModalOpen(true)
          }}
          onPreviewInvoice={(inv) => void openInvoicePreview(inv.id, inv.invoiceNumber)}
          onDownloadInvoice={(inv) => void downloadInvoicePdf(inv.id)}
          onApproveInvoice={(inv) =>
            saveInvoiceMutation.mutate({
              invoiceId: inv.id,
              payload: {
                projectId: activeProjectId,
                invoiceNumber: inv.invoiceNumber,
                invoiceDate: inv.invoiceDate,
                amount: inv.amount,
                currencyCode: inv.currencyCode,
                status: 'approved',
                approvalRequested: false,
                mealLogId: inv.mealLogId ?? undefined,
                forecastId: inv.forecastId ?? undefined,
                vendorId: inv.vendorId ?? undefined,
                vendorName: inv.vendorName ?? undefined,
                department: inv.department ?? undefined,
                generatedFromMealLog: inv.generatedFromMealLog,
              },
            })
          }
          onRejectInvoice={(inv) => setRejectInvoiceTarget(inv)}
        />
      ) : null}

      {selectedTab === 'insights' && canManage ? (
        <CostWasteInsightsTab
          analytics={analytics}
          alerts={alerts}
          timeline={timeline}
          currency={currency}
          onInspectLog={(alertDateStr) => {
            setMealDate(alertDateStr)
            setTab('meal-logs')
          }}
        />
      ) : null}

      {/* Portalized Modals */}
      <QuickForecastModal
        open={quickForecastOpen}
        projectId={activeProjectId}
        initialDate={forecastDate}
        vendors={vendors}
        isSubmitting={createForecastMutation.isPending}
        errorMessage={forecastError}
        onClose={() => {
          setForecastError(null)
          setQuickForecastOpen(false)
        }}
        onSubmit={(payload, windowType) => createForecastMutation.mutate({ payload, windowType })}
      />

      <LogMealServedModal
        open={logMealOpen}
        projectId={activeProjectId}
        initialDate={mealDate}
        prefillForecast={prefillForecast}
        forecasts={forecasts}
        vendors={vendors}
        currency={currency}
        isSubmitting={createMealLogMutation.isPending}
        errorMessage={mealLogError}
        onClose={() => {
          setMealLogError(null)
          setLogMealOpen(false)
          setPrefillForecast(null)
        }}
        onSubmit={(payload, generateDraftInvoice) =>
          createMealLogMutation.mutate({ payload, generateDraftInvoice })
        }
      />

      <VendorRateCardModal
        open={vendorModalOpen}
        projectId={activeProjectId}
        editingVendor={editingVendor}
        currency={currency}
        isSubmitting={saveVendorMutation.isPending}
        errorMessage={vendorError}
        onClose={() => {
          setVendorError(null)
          setVendorModalOpen(false)
          setEditingVendor(null)
        }}
        onSubmit={(payload, rates, vendorId) =>
          saveVendorMutation.mutate({ payload, rates, vendorId })
        }
      />

      <FoodInvoiceModal
        open={invoiceModalOpen}
        projectId={activeProjectId}
        editingInvoice={editingInvoice}
        defaultCurrency={currency}
        isSubmitting={saveInvoiceMutation.isPending}
        errorMessage={invoiceError}
        onClose={() => {
          setInvoiceError(null)
          setInvoiceModalOpen(false)
          setEditingInvoice(null)
        }}
        onSubmit={(payload, file, invoiceId) =>
          saveInvoiceMutation.mutate({ payload, file, invoiceId })
        }
      />

      <RejectInvoiceModal
        open={Boolean(rejectInvoiceTarget)}
        invoice={rejectInvoiceTarget}
        currency={currency}
        isSubmitting={saveInvoiceMutation.isPending}
        onClose={() => setRejectInvoiceTarget(null)}
        onConfirm={(reason) => {
          if (!rejectInvoiceTarget) return
          const inv = rejectInvoiceTarget
          saveInvoiceMutation.mutate({
            invoiceId: inv.id,
            payload: {
              projectId: activeProjectId,
              invoiceNumber: inv.invoiceNumber,
              invoiceDate: inv.invoiceDate,
              amount: inv.amount,
              currencyCode: inv.currencyCode,
              status: 'rejected',
              approvalRequested: false,
              notes: reason,
              mealLogId: inv.mealLogId ?? undefined,
              forecastId: inv.forecastId ?? undefined,
              vendorId: inv.vendorId ?? undefined,
              vendorName: inv.vendorName ?? undefined,
              department: inv.department ?? undefined,
              generatedFromMealLog: inv.generatedFromMealLog,
            },
          })
        }}
      />

      <AutoFillConflictModal
        open={autoFillModalOpen}
        targetDate={forecastDate}
        existingCount={dayForecasts.filter((f) => !f.isEstimated).length}
        plannedDeptCount={pendingDeptEstimates.length}
        isSubmitting={isAutoFilling}
        onClose={() => setAutoFillModalOpen(false)}
        onConfirm={(mode) => void commitAutoFillForecasts(pendingDeptEstimates, mode)}
      />

      <InvoicePdfPreviewModal
        preview={invoicePreview}
        onClose={() =>
          setInvoicePreview((curr) => {
            if (curr?.url) window.URL.revokeObjectURL(curr.url)
            return null
          })
        }
        onDownload={(id) => void downloadInvoicePdf(id)}
      />

      <TaperedDivider className="mt-4 opacity-50" />
    </div>
  )
}
