import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  Clock,
  FileSpreadsheet,
  History,
  MapPin,
  Radio,
  Users,
  Wallet,
} from 'lucide-react'
import { OpenKpiStrip, OperationalAlertBanner, type OpenKpiItem } from '@/components/shared/DepartmentCanvas'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { EmptyState, ErrorState, PageLoader } from '@/components/system/SystemStates'
import { invalidateProjectData } from '@/context/project-sync'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useDepartmentBudget } from '@/hooks/useDepartmentBudget'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import {
  normalizeCrewPlanningDepartments,
  summarizeCrewPlanningDepartments,
} from '@/modules/projects/planningTemplates'
import { crewService, type CrewLocationSearchResult } from '@/services/crew.service'
import { projectsService } from '@/services/projects.service'
import type { WagePayout } from '@/types'
import { formatCurrency } from '@/utils'
import { canEditGeofence, canViewCrewTable, canViewFullCrew } from '@/utils/permissionGuard'
import {
  BulkWrapConfirmModal,
  CrewSelfieLightbox,
  ImportPlannedRolesDrawer,
  RejectBattaModal,
  RequestBattaModal,
  ResolveFlaggedShiftModal,
  SettleBattaModal,
  ShiftVerificationModal,
} from '../components/CrewModals'
import {
  CrewAttendanceHistoryTab,
  CrewGeofenceRulesTab,
  CrewPunchZone,
  CrewRollCallTab,
  CrewSelfBattaTab,
  CrewSelfShiftsTab,
  CrewWagesBattaTab,
  type AttendanceHistoryPreset,
  type CrewSelfTabId,
  type CrewTabId,
} from '../components/CrewWorkspaceTabs'
import { useCrewData } from '../hooks/useCrewData'
import { useGeofenceAttendance } from '../hooks/useGeofenceAttendance'
import {
  buildCrewPayrollRows,
  downloadCsvFile,
  enrichAttendanceHistory,
  loadBattaResolutions,
  loadCrewShiftRules,
  loadManualWraps,
  regenerateDailySetPin,
  saveAttendanceProof,
  saveBattaResolution,
  saveCrewShiftRules,
  saveManualWraps,
  type BattaResolutionRecord,
  type CrewShiftRulesConfig,
  type EnrichedHistoryItem,
  type ManualWrapRecord,
} from '../utils/crewAttendanceAdapter'

const ADMIN_TABS: readonly ModuleTabItem<CrewTabId>[] = [
  { id: 'roll-call', label: 'Live Roll Call', icon: Radio },
  { id: 'wages-batta', label: 'Wages & Batta', icon: Wallet },
  { id: 'geofence-rules', label: 'Geofence & Shift Rules', icon: MapPin },
  { id: 'history', label: 'Attendance History', icon: History },
]

const SELF_TABS: readonly ModuleTabItem<CrewSelfTabId>[] = [
  { id: 'shifts', label: 'My Shifts & Hours', icon: Clock },
  { id: 'batta', label: 'My Batta & Payouts', icon: Wallet },
]

function toIsoDate(date: Date) {
  return date.toISOString().slice(0, 10)
}

function resolveAttendanceRange(
  preset: AttendanceHistoryPreset,
  customStart: string,
  customEnd: string,
) {
  const end = new Date()
  const endDate = toIsoDate(end)
  if (preset === 'custom') {
    return {
      startDate: customStart || toIsoDate(new Date(end.getTime() - 29 * 86_400_000)),
      endDate: customEnd || endDate,
    }
  }
  const days = preset === 'last_5_days' ? 4 : preset === 'last_2_months' ? 59 : 29
  const start = new Date(end.getTime() - days * 86_400_000)
  return {
    startDate: toIsoDate(start),
    endDate,
  }
}

export function CrewView() {
  const queryClient = useQueryClient()
  const user = useProjectUser()
  const { activeProjectId, activeProject, isLoadingProjectContext, isErrorProjectContext } =
    useResolvedProjectContext()
  const [searchParams, setSearchParams] = useSearchParams()

  const {
    isLoading,
    isError,
    summary,
    permissions,
    projectLocation,
    myShift,
    myRecords,
    crew,
    payouts,
    battaQueue,
    serverNow,
    refetch,
  } = useCrewData()

  const currency = activeProject?.currency ?? 'INR'
  const isSelfServiceOnly =
    permissions.crewScope === 'self' || (!canViewCrewTable(user) && !permissions.canViewCrewTable)
  const canSeeFullCrew = canViewFullCrew(user) && permissions.crewScope === 'project'
  const canManageGeofence = canEditGeofence(user) || permissions.canManageLocation
  const canSeeFinancials = permissions.canViewFinancials

  const [shiftRules, setShiftRules] = useState<CrewShiftRulesConfig>(() =>
    loadCrewShiftRules(activeProjectId),
  )
  const [battaResolutions, setBattaResolutions] = useState<Record<string, BattaResolutionRecord>>(
    () => loadBattaResolutions(activeProjectId),
  )
  const [manualWraps, setManualWraps] = useState<Record<string, ManualWrapRecord>>(() =>
    loadManualWraps(activeProjectId),
  )
  const [proofVersion, setProofVersion] = useState(0)

  useEffect(() => {
    setShiftRules(loadCrewShiftRules(activeProjectId))
    setBattaResolutions(loadBattaResolutions(activeProjectId))
    setManualWraps(loadManualWraps(activeProjectId))
  }, [activeProjectId])

  const departmentBudget = useDepartmentBudget(activeProjectId, 'crew', {
    liveUsedBudget: summary.totalOTCost,
  })

  // Planning roles (only fetched when user can view full crew)
  const planningQ = useQuery({
    queryKey: ['project-planning', activeProjectId],
    queryFn: () => projectsService.getProjectPlanning(activeProjectId!),
    enabled: Boolean(activeProjectId && canSeeFullCrew),
    staleTime: 60_000,
  })

  const plannedDepartments = useMemo(() => {
    const crewSection = planningQ.data?.sections?.find((s) => s.sectionType === 'crew_planning')
    return normalizeCrewPlanningDepartments(crewSection?.payload)
  }, [planningQ.data?.sections])

  const plannedSummary = useMemo(
    () => summarizeCrewPlanningDepartments(plannedDepartments),
    [plannedDepartments],
  )

  // Tabs (URL ?tab= synced)
  const rawTab = searchParams.get('tab')
  const activeAdminTab: CrewTabId = useMemo(() => {
    if (
      rawTab === 'roll-call' ||
      rawTab === 'wages-batta' ||
      rawTab === 'geofence-rules' ||
      rawTab === 'history'
    ) {
      return rawTab
    }
    return 'roll-call'
  }, [rawTab])

  const activeSelfTab: CrewSelfTabId = useMemo(() => {
    return rawTab === 'batta' ? 'batta' : 'shifts'
  }, [rawTab])

  const setTab = useCallback(
    (tabId: string) => {
      setSearchParams(
        (params) => {
          params.set('tab', tabId)
          return params
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  // Attendance history query
  const [historyPreset, setHistoryPreset] = useState<AttendanceHistoryPreset>('last_30_days')
  const [customStartDate, setCustomStartDate] = useState('')
  const [customEndDate, setCustomEndDate] = useState('')

  const historyRange = useMemo(
    () => resolveAttendanceRange(historyPreset, customStartDate, customEndDate),
    [customEndDate, customStartDate, historyPreset],
  )

  const attendanceHistoryQ = useQuery({
    queryKey: [
      'crew-attendance-history',
      activeProjectId,
      historyRange.startDate,
      historyRange.endDate,
    ],
    queryFn: () =>
      crewService.getAttendanceHistory(activeProjectId!, {
        startDate: historyRange.startDate,
        endDate: historyRange.endDate,
        page: 1,
        limit: 100,
      }),
    enabled: Boolean(activeProjectId && permissions.canAccessModule),
    staleTime: 20_000,
  })

  // Geofence & anti-tamper punch engine
  const handleAfterPunch = useCallback(async () => {
    await refetch()
    if (activeProjectId) {
      await queryClient.invalidateQueries({ queryKey: ['crew-attendance-history', activeProjectId] })
      await invalidateProjectData(queryClient, { projectId: activeProjectId })
    }
    setProofVersion((v) => v + 1)
  }, [activeProjectId, queryClient, refetch])

  const geofence = useGeofenceAttendance({
    projectId: activeProjectId,
    userId: user?.id ?? null,
    projectLocation,
    myShift,
    serverNow,
    onSynced: handleAfterPunch,
  })

  // Verification gate state before check-in / check-out
  const [pendingPunchAction, setPendingPunchAction] = useState<'check_in' | 'check_out' | null>(null)
  const [showEpSelfPunch, setShowEpSelfPunch] = useState(false)

  const handlePunchRequest = (action: 'check_in' | 'check_out') => {
    if (action === 'check_in' && (shiftRules.requireLiveSelfie || shiftRules.requireDailyPin)) {
      setPendingPunchAction('check_in')
      return
    }
    void geofence.executePunch({ action })
  }

  // Enrich personal and project attendance records
  const enrichedSelfRecords = useMemo(() => {
    if (!activeProjectId) return []
    return enrichAttendanceHistory({
      projectId: activeProjectId,
      records: myRecords,
      projectLocation,
      shiftRules,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProjectId, myRecords, projectLocation, shiftRules, proofVersion])

  const enrichedProjectHistory = useMemo(() => {
    if (!activeProjectId) return []
    const items = attendanceHistoryQ.data?.data ?? []
    return enrichAttendanceHistory({
      projectId: activeProjectId,
      records: items,
      projectLocation,
      shiftRules,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProjectId, attendanceHistoryQ.data?.data, projectLocation, shiftRules, proofVersion])

  const todayKey = toIsoDate(new Date())
  const todayHistory = useMemo(
    () => enrichedProjectHistory.filter((item) => item.dateKey === todayKey),
    [enrichedProjectHistory, todayKey],
  )

  const payrollRows = useMemo(
    () =>
      buildCrewPayrollRows({
        crew,
        history: enrichedProjectHistory,
        payouts,
        battaResolutions,
        shiftRules,
      }),
    [battaResolutions, crew, enrichedProjectHistory, payouts, shiftRules],
  )

  // Modal & Drawer states
  const [battaModalOpen, setBattaModalOpen] = useState(false)
  const [battaError, setBattaError] = useState<string | null>(null)
  const [settleTarget, setSettleTarget] = useState<WagePayout | null>(null)
  const [settleError, setSettleError] = useState<string | null>(null)
  const [rejectTarget, setRejectTarget] = useState<WagePayout | null>(null)
  const [resolveTarget, setResolveTarget] = useState<EnrichedHistoryItem | null>(null)
  const [bulkWrapOpen, setBulkWrapOpen] = useState(false)
  const [plannedDrawerOpen, setPlannedDrawerOpen] = useState(false)
  const [selfieLightbox, setSelfieLightbox] = useState<{ src: string; caption: string } | null>(null)

  // Batta mutations
  const requestBattaMutation = useMutation({
    mutationFn: ({ amount }: { amount: number }) => crewService.requestBatta(activeProjectId!, amount),
    onSuccess: async () => {
      setBattaError(null)
      setBattaModalOpen(false)
      showSuccess('Batta request submitted.')
      await refetch()
    },
    onError: (error) => {
      setBattaError(resolveErrorMessage(error, 'Could not submit Batta request.'))
    },
  })

  const [approvingPayoutId, setApprovingPayoutId] = useState<string | null>(null)
  const approveBattaMutation = useMutation({
    mutationFn: (payoutId: string) => crewService.approveBatta(activeProjectId!, payoutId),
    onSuccess: async () => {
      setApprovingPayoutId(null)
      showSuccess('Batta approved.')
      await refetch()
    },
    onError: (error) => {
      setApprovingPayoutId(null)
      showError(resolveErrorMessage(error, 'Could not approve Batta request.'))
    },
  })

  const settleBattaMutation = useMutation({
    mutationFn: async ({
      payout,
      method,
      reference,
    }: {
      payout: WagePayout
      method: 'UPI' | 'CASH' | 'BANK'
      reference: string
    }) => {
      if (payout.status === 'requested') {
        await crewService.approveBatta(activeProjectId!, payout.id)
      }
      await crewService.markBattaPaid(activeProjectId!, payout.id, method)
      saveBattaResolution(activeProjectId!, {
        payoutId: payout.id,
        status: 'settled',
        paymentMethod: method,
        paymentReference: reference || undefined,
        updatedByName: user?.name ?? 'Producer',
        updatedAt: new Date().toISOString(),
      })
    },
    onSuccess: async () => {
      setSettleError(null)
      setSettleTarget(null)
      setBattaResolutions(loadBattaResolutions(activeProjectId))
      showSuccess('Payout marked as settled.')
      await refetch()
    },
    onError: (error) => {
      setSettleError(resolveErrorMessage(error, 'Could not settle payout.'))
    },
  })

  // Geofence editor state
  const [isEditingGeofence, setIsEditingGeofence] = useState(false)
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({
    lat: 19.1645,
    lng: 72.8856,
  })
  const [radiusMeters, setRadiusMeters] = useState(200)
  const [locationName, setLocationName] = useState('Project Base')
  const [locationSearch, setLocationSearch] = useState('')
  const [searchResults, setSearchResults] = useState<CrewLocationSearchResult[]>([])
  const [isSearchingLocation, setIsSearchingLocation] = useState(false)

  useEffect(() => {
    if (!projectLocation || isEditingGeofence) return
    setMapCenter({ lat: projectLocation.latitude, lng: projectLocation.longitude })
    setRadiusMeters(projectLocation.radiusMeters)
    setLocationName(projectLocation.name)
  }, [isEditingGeofence, projectLocation])

  const saveLocationMutation = useMutation({
    mutationFn: () =>
      crewService.updateProjectLocation({
        projectId: activeProjectId!,
        name: locationName.trim() || 'Project Base',
        lat: mapCenter.lat,
        lng: mapCenter.lng,
        radius: radiusMeters,
      }),
    onSuccess: async () => {
      setIsEditingGeofence(false)
      setSearchResults([])
      showSuccess('Project geofence updated.')
      await refetch()
    },
    onError: (error) => showError(resolveErrorMessage(error, 'Could not update project geofence.')),
  })

  const handleSearchLocations = async () => {
    if (!activeProjectId || !locationSearch.trim()) return
    setIsSearchingLocation(true)
    try {
      const results = await crewService.searchLocations(activeProjectId, locationSearch.trim())
      setSearchResults(results)
      if (results.length === 0) {
        showError('No matching locations found. Try clicking the map directly.')
      }
    } catch (error) {
      showError(resolveErrorMessage(error, 'Location search failed.'))
    } finally {
      setIsSearchingLocation(false)
    }
  }

  const handleUseMyGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      showError('Geolocation unavailable on this device.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const next = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        }
        setMapCenter(next)
        try {
          if (activeProjectId) {
            const rev = await crewService.reverseGeocode(activeProjectId, next)
            if (rev.name) setLocationName(rev.name)
          }
        } catch {
          // ignore reverse failure
        }
      },
      () => showError('Unable to read current GPS coordinates.'),
      { enableHighAccuracy: true, timeout: 10_000 },
    )
  }

  // Flag resolution + Bulk Wrap + Exports
  const handleResolveFlag = (payload: {
    mode: 'resolved' | 'adjusted'
    adjustedOutTime: string | null
    note: string
  }) => {
    if (!activeProjectId || !resolveTarget) return
    saveAttendanceProof(activeProjectId, {
      attendanceId: resolveTarget.id,
      userId: resolveTarget.userId ?? 'self',
      projectId: activeProjectId,
      dateKey: resolveTarget.dateKey,
      distanceMeters: resolveTarget.distanceMeters,
      accuracyMeters: resolveTarget.accuracyMeters,
      insideRadius: true,
      selfieDataUrl: resolveTarget.selfieDataUrl,
      pinVerified: resolveTarget.pinVerified,
      clockSkewSeconds: null,
      offlineQueuedAt: resolveTarget.offlinePending ? new Date().toISOString() : null,
      syncedAt: new Date().toISOString(),
      anomalies: resolveTarget.anomalies,
      resolutionStatus: payload.mode,
      adjustedOutTime: payload.adjustedOutTime,
      resolutionNote: payload.note || null,
      resolvedByName: user?.name ?? 'Producer',
      resolvedAt: new Date().toISOString(),
    })
    setProofVersion((v) => v + 1)
    setResolveTarget(null)
    showSuccess(
      payload.mode === 'adjusted' ? 'Wrap time override recorded.' : 'Flagged shift approved.',
    )
  }

  const handleConfirmBulkWrap = () => {
    if (!activeProjectId) return
    const activeMembers = crew.filter((m) => {
      const mKey = m.userId ?? m.attendanceId ?? m.id
      return m.state !== 'checked_out' && !manualWraps[`${mKey}:${todayKey}`]
    })
    saveManualWraps(
      activeProjectId,
      activeMembers.map((m) => ({
        userId: m.userId ?? m.attendanceId ?? m.id,
        dateKey: todayKey,
        wrappedAt: new Date().toISOString(),
        wrappedByName: user?.name ?? 'Producer',
      })),
    )
    setManualWraps(loadManualWraps(activeProjectId))
    setBulkWrapOpen(false)
    showSuccess(`Marked pack-up for ${activeMembers.length} active crew members.`)
  }

  const handleExportHistoryCsv = () => {
    downloadCsvFile(
      `crew-attendance-${historyRange.startDate}-to-${historyRange.endDate}.csv`,
      [
        'Date',
        'Name',
        'Role',
        'Department',
        'Check In',
        'Check Out',
        'Duration (min)',
        'OT (min)',
        'Verification',
        ...(canSeeFinancials ? ['Est Total Payout'] : []),
      ],
      enrichedProjectHistory.map((row) => [
        row.dateKey,
        row.name ?? 'Crew Member',
        row.role ?? 'Crew',
        row.department ?? 'Production',
        row.checkInTime ?? '',
        row.checkOutTime ?? 'Working',
        row.durationMinutes,
        row.otMinutes,
        row.verificationState,
        ...(canSeeFinancials ? [row.estimatedTotalPay] : []),
      ]),
    )
    showSuccess('Attendance CSV exported.')
  }

  const handleExportHistoryPdf = async () => {
    if (!activeProjectId) return
    try {
      await crewService.exportAttendancePdf(activeProjectId, {
        startDate: historyRange.startDate,
        endDate: historyRange.endDate,
      })
      showSuccess('Attendance PDF downloaded.')
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not export PDF.'))
    }
  }

  const handleExportPayrollCsv = () => {
    downloadCsvFile(
      `crew-payroll-${todayKey}.csv`,
      ['Name', 'Role', 'Department', 'Days', 'Total Hours', 'Base + OT', 'Batta', 'Net Payable', 'Status'],
      payrollRows.map((r) => [
        r.name,
        r.role,
        r.department,
        r.daysWorked,
        (r.totalMinutes / 60).toFixed(1),
        r.basePay + r.otPay,
        r.battaRequested + r.battaPaid,
        r.netPayable,
        r.settlementStatus,
      ]),
    )
    showSuccess('Payroll CSV exported.')
  }

  if (isLoadingProjectContext || isLoading) {
    return <PageLoader open message="Loading crew attendance workspace..." />
  }

  if (isErrorProjectContext || !activeProjectId) {
    return <ErrorState message="Select an active project to manage Crew & Wages." retry={() => window.location.reload()} />
  }

  if (isError) {
    return <ErrorState message="Could not load Crew & Wages workspace." retry={() => void refetch()} />
  }

  if (!permissions.canAccessModule) {
    return (
      <div className="page-shell">
        <EmptyState
          icon="lock"
          title="Crew & Wages Access Restricted"
          description="Your current project role does not include access to the Crew & Wages module."
        />
      </div>
    )
  }

  // Flagged count + pending batta for conditional alert strip
  const flaggedHistoryCount = enrichedProjectHistory.filter(
    (r) => r.verificationState === 'Flagged' || r.verificationState === 'Offline Sync',
  ).length
  const pendingBattaItems = battaQueue.filter((item) => {
    const res = battaResolutions[item.id]
    return !res && item.status !== 'paid' && item.status !== 'rejected'
  })
  const adminAlertCount = flaggedHistoryCount + pendingBattaItems.length

  const kpiItems: OpenKpiItem[] = [
    {
      id: 'on-set',
      label: 'On-Set Crew',
      value: `${crew.filter((m) => m.state !== 'checked_out' && !manualWraps[`${m.userId}:${todayKey}`]).length} / ${summary.totalCrew}`,
      subtext:
        summary.activeOTCrew > 0
          ? `${summary.activeOTCrew} crew in overtime`
          : 'All crew within standard hours',
      tone: summary.activeOTCrew > 0 ? 'warning' : 'default',
    },
    {
      id: 'dept-budget',
      label: 'Department Budget',
      value: canSeeFinancials
        ? formatCurrency(departmentBudget.allocatedBudget, currency)
        : `${summary.totalCrew} Active`,
      subtext: canSeeFinancials
        ? `${formatCurrency(departmentBudget.usedBudget, currency)} used · ${formatCurrency(departmentBudget.remainingBudget, currency)} left`
        : 'Department attendance scope',
      progress: canSeeFinancials && departmentBudget.allocatedBudget > 0
        ? { percent: departmentBudget.utilizationPercent, isExceeded: departmentBudget.isExceeded }
        : undefined,
      tone: departmentBudget.isExceeded ? 'critical' : 'default',
    },
    {
      id: 'live-ot',
      label: 'Live OT Liability',
      value: canSeeFinancials ? formatCurrency(summary.totalOTCost, currency) : `${summary.activeOTCrew} OT`,
      subtext: `${shiftRules.otMultiplier}× rule after ${shiftRules.shiftCutoffTime}`,
      tone: summary.totalOTCost > 0 ? 'warning' : 'default',
    },
    {
      id: 'batta',
      label: 'Batta & Settlements',
      value: canSeeFinancials
        ? formatCurrency(summary.battaRequested, currency)
        : `${myRecords.length} shifts`,
      subtext: canSeeFinancials
        ? `${formatCurrency(summary.battaPaid, currency)} settled this cycle`
        : `${payouts.filter((p) => p.status === 'requested').length} batta pending`,
    },
  ]

  // Tab counts
  const adminTabsWithBadges: ModuleTabItem<CrewTabId>[] = ADMIN_TABS.map((tab) => {
    if (tab.id === 'roll-call') return { ...tab, badge: crew.length || undefined }
    if (tab.id === 'wages-batta') return { ...tab, badge: pendingBattaItems.length || undefined }
    if (tab.id === 'history') return { ...tab, badge: flaggedHistoryCount || undefined }
    return tab
  })

  const selfTabsWithBadges: ModuleTabItem<CrewSelfTabId>[] = SELF_TABS.map((tab) => {
    if (tab.id === 'shifts') return { ...tab, badge: enrichedSelfRecords.length || undefined }
    if (tab.id === 'batta') return { ...tab, badge: payouts.length || undefined }
    return tab
  })

  return (
    <div className="page-shell space-y-5">
      <PageHeader
        eyebrow={isSelfServiceOnly ? 'MY SHIFT & PAY' : 'CREW & PAYROLL'}
        title="Crew & Wages"
        subtitle={
          isSelfServiceOnly
            ? 'Check in at set, log daily hours, and request Batta allowances.'
            : 'Track live attendance, geofence compliance, overtime, and settlements.'
        }
        actions={
          !isSelfServiceOnly ? (
            <>
              {canSeeFullCrew && plannedSummary.plannedRoleCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setPlannedDrawerOpen(true)}
                  className={FORM_BTN_SECONDARY}
                >
                  <Users className="h-3.5 w-3.5" />
                  Planned Roles ({plannedSummary.plannedRoleCount})
                </button>
              ) : null}
              {permissions.canCheckIn || canSeeFullCrew ? (
                <button
                  type="button"
                  onClick={() => setShowEpSelfPunch((v) => !v)}
                  className={FORM_BTN_SECONDARY}
                >
                  <Clock className="h-3.5 w-3.5 text-orange-500" />
                  {showEpSelfPunch ? 'Hide My Punch' : 'My Punch'}
                </button>
              ) : null}
              <button type="button" onClick={handleExportPayrollCsv} className={FORM_BTN_PRIMARY}>
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Export Payroll
              </button>
            </>
          ) : permissions.canRequestBatta ? (
            <button
              type="button"
              onClick={() => setBattaModalOpen(true)}
              className={FORM_BTN_PRIMARY}
            >
              + Request Batta
            </button>
          ) : undefined
        }
      />

      {/* CREW-LEVEL VIEW (Strict RBAC: only personal punch, shifts & batta) */}
      {isSelfServiceOnly ? (
        <div className="space-y-5">
          <CrewPunchZone
            myShift={myShift}
            projectLocation={projectLocation}
            geofenceStatus={geofence.status}
            geofenceMessage={geofence.statusMessage}
            reading={geofence.reading}
            isOnline={geofence.isOnline}
            isPunching={geofence.isPunching}
            isSyncingQueue={geofence.isSyncingQueue}
            offlineQueue={geofence.offlineQueue}
            shiftRules={shiftRules}
            canRequestBatta={permissions.canRequestBatta}
            onRefreshGps={() => void geofence.refreshGpsStatus()}
            onSyncOffline={() => void geofence.syncOfflineQueue()}
            onPunchAction={handlePunchRequest}
            onOpenRequestBatta={() => setBattaModalOpen(true)}
          />

          <ModuleTabs
            tabs={selfTabsWithBadges}
            activeTab={activeSelfTab}
            onChange={(tabId) => setTab(tabId)}
            ariaLabel="Personal attendance and batta tabs"
            idPrefix="crew-self-tab"
          />

          {activeSelfTab === 'shifts' ? (
            <CrewSelfShiftsTab
              records={enrichedSelfRecords}
              currency={currency}
              canSeeFinancials={canSeeFinancials}
              onOpenSelfie={(src, caption) => setSelfieLightbox({ src, caption })}
            />
          ) : (
            <CrewSelfBattaTab
              payouts={payouts}
              resolutions={battaResolutions}
              currency={currency}
              canRequestBatta={permissions.canRequestBatta}
              onOpenRequestBatta={() => setBattaModalOpen(true)}
            />
          )}
        </div>
      ) : (
        /* EP / LINE PRODUCER / HOD COMMAND CANVAS */
        <div className="space-y-5">
          {showEpSelfPunch ? (
            <CrewPunchZone
              myShift={myShift}
              projectLocation={projectLocation}
              geofenceStatus={geofence.status}
              geofenceMessage={geofence.statusMessage}
              reading={geofence.reading}
              isOnline={geofence.isOnline}
              isPunching={geofence.isPunching}
              isSyncingQueue={geofence.isSyncingQueue}
              offlineQueue={geofence.offlineQueue}
              shiftRules={shiftRules}
              canRequestBatta={permissions.canRequestBatta}
              onRefreshGps={() => void geofence.refreshGpsStatus()}
              onSyncOffline={() => void geofence.syncOfflineQueue()}
              onPunchAction={handlePunchRequest}
              onOpenRequestBatta={() => setBattaModalOpen(true)}
            />
          ) : null}

          <OpenKpiStrip items={kpiItems} />

          <OperationalAlertBanner
            count={adminAlertCount}
            tone={flaggedHistoryCount > 0 ? 'critical' : 'warning'}
            summary={`${adminAlertCount} active review item${adminAlertCount === 1 ? '' : 's'} · ${flaggedHistoryCount} flagged punch${flaggedHistoryCount === 1 ? '' : 'es'}, ${pendingBattaItems.length} Batta pending approval`}
            actionLabel={flaggedHistoryCount > 0 ? 'Review Flags' : 'Review Batta'}
            onViewAlerts={() => setTab(flaggedHistoryCount > 0 ? 'history' : 'wages-batta')}
          />

          <ModuleTabs
            tabs={adminTabsWithBadges}
            activeTab={activeAdminTab}
            onChange={(tabId) => setTab(tabId)}
            ariaLabel="Crew and wages navigation"
            idPrefix="crew-admin-tab"
          />

          {activeAdminTab === 'roll-call' ? (
            <CrewRollCallTab
              crew={crew}
              historyToday={todayHistory}
              manualWraps={manualWraps}
              shiftRules={shiftRules}
              canSeeFinancials={canSeeFinancials}
              currency={currency}
              onBulkWrap={() => setBulkWrapOpen(true)}
              onOpenResolveFlag={(item) => setResolveTarget(item)}
              onOpenSelfie={(src, caption) => setSelfieLightbox({ src, caption })}
            />
          ) : null}

          {activeAdminTab === 'wages-batta' ? (
            <CrewWagesBattaTab
              battaQueue={battaQueue}
              payrollRows={payrollRows}
              resolutions={battaResolutions}
              currency={currency}
              canApproveBatta={permissions.canApproveBatta}
              canMarkBattaPaid={permissions.canMarkBattaPaid}
              approvingPayoutId={approvingPayoutId}
              onApproveBatta={(id) => {
                setApprovingPayoutId(id)
                approveBattaMutation.mutate(id)
              }}
              onRejectBatta={(payout) => setRejectTarget(payout)}
              onSettlePayout={(payout) => {
                setSettleError(null)
                setSettleTarget(payout)
              }}
              onExportPayrollCsv={handleExportPayrollCsv}
            />
          ) : null}

          {activeAdminTab === 'geofence-rules' ? (
            <CrewGeofenceRulesTab
              projectId={activeProjectId}
              projectLocation={projectLocation}
              canManageLocation={canManageGeofence}
              isEditingGeofence={isEditingGeofence}
              onToggleEditGeofence={(editing) => {
                setIsEditingGeofence(editing)
                if (!editing && projectLocation) {
                  setMapCenter({ lat: projectLocation.latitude, lng: projectLocation.longitude })
                  setRadiusMeters(projectLocation.radiusMeters)
                  setLocationName(projectLocation.name)
                  setSearchResults([])
                }
              }}
              mapCenter={mapCenter}
              onMapCenterChange={async (next) => {
                setMapCenter(next)
                try {
                  const rev = await crewService.reverseGeocode(activeProjectId, next)
                  if (rev.name) setLocationName(rev.name)
                } catch {
                  // non-blocking
                }
              }}
              radiusMeters={radiusMeters}
              onRadiusChange={setRadiusMeters}
              locationName={locationName}
              onLocationNameChange={setLocationName}
              locationSearch={locationSearch}
              onLocationSearchChange={setLocationSearch}
              searchResults={searchResults}
              isSearchingLocation={isSearchingLocation}
              onSearchLocations={() => void handleSearchLocations()}
              onSelectSearchResult={(res) => {
                setMapCenter({ lat: res.lat, lng: res.lng })
                setLocationName(res.name)
                setSearchResults([])
              }}
              onUseMyGps={handleUseMyGps}
              isSavingLocation={saveLocationMutation.isPending}
              onSaveLocation={() => saveLocationMutation.mutate()}
              shiftRules={shiftRules}
              onUpdateShiftRules={(next) => {
                saveCrewShiftRules(activeProjectId, next)
                setShiftRules(next)
                showSuccess('Shift & anti-proxy rules updated.')
              }}
              onRegeneratePin={() => {
                const updated = regenerateDailySetPin(activeProjectId)
                setShiftRules(updated)
                showSuccess(`New daily PIN active: ${updated.dailyPinCode}`)
              }}
            />
          ) : null}

          {activeAdminTab === 'history' ? (
            <CrewAttendanceHistoryTab
              records={enrichedProjectHistory}
              isLoading={attendanceHistoryQ.isLoading}
              preset={historyPreset}
              onPresetChange={setHistoryPreset}
              customStartDate={customStartDate}
              customEndDate={customEndDate}
              onCustomDatesChange={(s, e) => {
                setCustomStartDate(s)
                setCustomEndDate(e)
              }}
              canSeeFinancials={canSeeFinancials}
              currency={currency}
              onExportCsv={handleExportHistoryCsv}
              onExportPdf={() => void handleExportHistoryPdf()}
              onOpenSelfie={(src, caption) => setSelfieLightbox({ src, caption })}
              onOpenResolveFlag={(item) => setResolveTarget(item)}
            />
          ) : null}
        </div>
      )}

      {/* Shared Portalized Modals & Drawers */}
      <RequestBattaModal
        open={battaModalOpen}
        currency={currency}
        isSubmitting={requestBattaMutation.isPending}
        errorMessage={battaError}
        onClose={() => {
          setBattaError(null)
          setBattaModalOpen(false)
        }}
        onSubmit={(amount) => requestBattaMutation.mutate({ amount })}
      />

      <ShiftVerificationModal
        open={Boolean(pendingPunchAction)}
        actionLabel={pendingPunchAction === 'check_out' ? 'Check-Out' : 'Check-In'}
        requireLiveSelfie={shiftRules.requireLiveSelfie}
        requireDailyPin={shiftRules.requireDailyPin}
        expectedPin={shiftRules.dailyPinCode}
        isSubmitting={geofence.isPunching}
        onClose={() => setPendingPunchAction(null)}
        onConfirm={async ({ selfieDataUrl, pinVerified }) => {
          const action = pendingPunchAction
          if (!action) return
          const ok = await geofence.executePunch({ action, selfieDataUrl, pinVerified })
          if (ok) {
            setPendingPunchAction(null)
          }
        }}
      />

      <SettleBattaModal
        open={Boolean(settleTarget)}
        payout={settleTarget}
        currency={currency}
        isSubmitting={settleBattaMutation.isPending}
        errorMessage={settleError}
        onClose={() => {
          setSettleError(null)
          setSettleTarget(null)
        }}
        onConfirm={(method, reference) => {
          if (!settleTarget) return
          settleBattaMutation.mutate({ payout: settleTarget, method, reference })
        }}
      />

      <RejectBattaModal
        open={Boolean(rejectTarget)}
        payout={rejectTarget}
        currency={currency}
        isSubmitting={false}
        onClose={() => setRejectTarget(null)}
        onConfirm={(reason) => {
          if (!rejectTarget) return
          saveBattaResolution(activeProjectId, {
            payoutId: rejectTarget.id,
            status: 'rejected',
            reason,
            updatedByName: user?.name ?? 'Producer',
            updatedAt: new Date().toISOString(),
          })
          setBattaResolutions(loadBattaResolutions(activeProjectId))
          setRejectTarget(null)
          showSuccess('Batta request declined.')
        }}
      />

      <ResolveFlaggedShiftModal
        open={Boolean(resolveTarget)}
        shift={resolveTarget}
        isSubmitting={false}
        onClose={() => setResolveTarget(null)}
        onConfirm={handleResolveFlag}
      />

      <BulkWrapConfirmModal
        open={bulkWrapOpen}
        activeCount={
          crew.filter((m) => m.state !== 'checked_out' && !manualWraps[`${m.userId}:${todayKey}`])
            .length
        }
        isSubmitting={false}
        onClose={() => setBulkWrapOpen(false)}
        onConfirm={handleConfirmBulkWrap}
      />

      <ImportPlannedRolesDrawer
        open={plannedDrawerOpen}
        onClose={() => setPlannedDrawerOpen(false)}
        departments={plannedDepartments}
        currency={currency}
      />

      <CrewSelfieLightbox
        src={selfieLightbox?.src ?? null}
        caption={selfieLightbox?.caption ?? ''}
        onClose={() => setSelfieLightbox(null)}
      />

      <TaperedDivider className="mt-4 opacity-50" />
    </div>
  )
}
