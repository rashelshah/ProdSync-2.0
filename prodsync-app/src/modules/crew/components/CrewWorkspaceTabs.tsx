import { Fragment, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  KeyRound,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react'
import {
  BoundedCanvasRegion,
  CANVAS_ROW,
  CANVAS_SUBROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
} from '@/components/shared/DepartmentCanvas'
import { AppSelect } from '@/components/shared/AppSelect'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import type {
  CrewMember,
  CrewProjectLocation,
  CrewShiftSnapshot,
  ProjectCurrency,
  WagePayout,
} from '@/types'
import { cn, formatCurrency, formatDate, formatTime } from '@/utils'
import type { CrewLocationSearchResult } from '@/services/crew.service'
import type { GeofenceReading, GeofenceStatusState } from '../hooks/useGeofenceAttendance'
import {
  buildSetQrPayload,
  formatDurationSeconds,
  getOtCountdownLabel,
  type AttendanceViewMode,
  type BattaResolutionRecord,
  type CrewShiftRulesConfig,
  type EnrichedHistoryItem,
  type ManualWrapRecord,
  type OfflinePunchItem,
} from '../utils/crewAttendanceAdapter'
import { CrewGeofenceMap } from './CrewGeofenceMap'

export type CrewTabId = 'roll-call' | 'wages-batta' | 'geofence-rules' | 'history'
export type CrewSelfTabId = 'shifts' | 'batta'
export type AttendanceHistoryPreset = 'last_5_days' | 'last_30_days' | 'last_2_months' | 'custom'

function ShiftOtMicroBar({
  durationMinutes,
  otMinutes,
  isOpen,
}: {
  durationMinutes: number
  otMinutes: number
  isOpen?: boolean
}) {
  const regularMin = Math.max(0, durationMinutes - otMinutes)
  const cap = Math.max(600, durationMinutes)
  const regularPct = Math.min(100, Math.round((regularMin / cap) * 100))
  const otPct = Math.min(100 - regularPct, Math.round((otMinutes / cap) * 100))

  return (
    <div
      className="flex h-1.5 w-[72px] shrink-0 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]"
      title={`Regular: ${(regularMin / 60).toFixed(1)}h · OT: ${(otMinutes / 60).toFixed(1)}h`}
      aria-hidden="true"
    >
      {regularPct > 0 ? (
        <div
          className="h-full bg-zinc-500 dark:bg-neutral-400"
          style={{ width: `${regularPct}%` }}
        />
      ) : null}
      {otPct > 0 ? (
        <div
          className="h-full bg-brand-500"
          style={{ width: `${otPct}%` }}
        />
      ) : null}
      {isOpen ? (
        <div
          className="h-full flex-1 border-l border-dashed border-brand-400/70 bg-brand-500/20"
        />
      ) : null}
    </div>
  )
}

function VerificationPill({
  state,
  anomalies,
}: {
  state: 'Verified' | 'Flagged' | 'Offline Sync'
  anomalies?: string[]
}) {
  if (state === 'Offline Sync') {
    return (
      <span
        title={anomalies?.join(', ') || 'Queued offline for sync'}
        className="inline-flex items-center gap-1 rounded-md border border-warn-fill/35 bg-warn-fill/10 px-2 py-0.5 text-[11px] font-medium text-warn"
      >
        <WifiOff className="h-3 w-3" />
        Offline Sync
      </span>
    )
  }
  if (state === 'Flagged') {
    return (
      <span
        title={anomalies?.join(', ') || 'Flagged shift'}
        className="inline-flex items-center gap-1 rounded-md border border-red-500/35 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-600 dark:text-red-400"
      >
        <AlertTriangle className="h-3 w-3" />
        Flagged
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
      <ShieldCheck className="h-3 w-3" />
      Verified
    </span>
  )
}

function ToolbarSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (next: string) => void
  placeholder: string
}) {
  return (
    <div className="relative w-full sm:w-64">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-neutral-500"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.preventDefault()
            onChange('')
          }
        }}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-8 pr-8 text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:border-brand-500 focus:outline-none dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-neutral-100 dark:placeholder:text-neutral-500"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:text-zinc-800 dark:text-neutral-500 dark:hover:text-neutral-200"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      ) : null}
    </div>
  )
}

function EmptyCanvasBlock({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: typeof Clock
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
          {actionLabel}
        </button>
      ) : null}
    </div>
  )
}

function ShiftProofSubrow({
  item,
  canSeeFinancials,
  currency,
  onOpenSelfie,
  onResolveFlag,
}: {
  item: EnrichedHistoryItem
  canSeeFinancials: boolean
  currency: ProjectCurrency
  onOpenSelfie: (src: string, title: string) => void
  onResolveFlag?: (item: EnrichedHistoryItem) => void
}) {
  return (
    <div className="grid grid-cols-1 gap-4 px-3 py-3 text-[12.5px] sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <p className="text-[10.5px] font-medium uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
          Geofence & GPS
        </p>
        <p className="mt-1 font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
          {item.distanceMeters !== null ? `${item.distanceMeters}m from base` : item.geoVerified ? 'GPS Verified' : 'Distance unavailable'}
          {item.accuracyMeters !== null ? ` · ±${item.accuracyMeters}m` : ''}
        </p>
        {item.anomalies.length > 0 ? (
          <p className="mt-0.5 text-[11.5px] text-warn">
            Flags: {item.anomalies.join(' · ')}
          </p>
        ) : item.resolutionStatus ? (
          <p className="mt-0.5 text-[11.5px] text-emerald-700 dark:text-emerald-400">
            Resolved ({item.resolutionStatus === 'adjusted' && item.adjustedOutTime ? `Wrap adjusted to ${item.adjustedOutTime}` : 'Approved by EP'})
          </p>
        ) : (
          <p className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-neutral-400">No anomalies recorded</p>
        )}
      </div>

      <div>
        <p className="text-[10.5px] font-medium uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
          Anti-Proxy Checks
        </p>
        <div className="mt-1 flex items-center gap-2.5">
          {item.selfieDataUrl ? (
            <button
              type="button"
              onClick={() => onOpenSelfie(item.selfieDataUrl!, `${item.name ?? 'Crew'} · ${formatDate(item.dateKey)}`)}
              className="group relative h-9 w-9 shrink-0 overflow-hidden rounded-md border border-white/[0.12] hover:border-brand-500"
              title="Inspect check-in selfie"
            >
              <img src={item.selfieDataUrl} alt="Check-in selfie" className="h-full w-full object-cover" />
            </button>
          ) : (
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 bg-zinc-100 text-zinc-400 dark:border-white/[0.08] dark:bg-white/[0.03]">
              <Camera className="h-3.5 w-3.5" />
            </span>
          )}
          <div className="text-[12px] text-zinc-600 dark:text-neutral-300">
            <p>{item.selfieDataUrl ? 'Selfie attached (click)' : 'No selfie required'}</p>
            <p className="text-[11px] text-zinc-500 dark:text-neutral-400">
              Daily PIN: {item.pinVerified ? 'Verified' : 'Not required / unverified'}
            </p>
          </div>
        </div>
      </div>

      {canSeeFinancials ? (
        <div>
          <p className="text-[10.5px] font-medium uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
            Itemized Wage Math
          </p>
          <p className="mt-1 font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
            Base {formatCurrency(item.estimatedBasePay, currency)} + OT {formatCurrency(item.estimatedOtPay, currency)} ={' '}
            <span className="text-brand-500">{formatCurrency(item.estimatedTotalPay, currency)}</span>
          </p>
          <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500 dark:text-neutral-400">
            Est. day rate {formatCurrency(item.dailyRateUsed, currency)} · OT {Math.round(item.otMinutes)}m
          </p>
        </div>
      ) : (
        <div>
          <p className="text-[10.5px] font-medium uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
            Shift Timing
          </p>
          <p className="mt-1 font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
            {(item.durationMinutes / 60).toFixed(1)}h total ({Math.round(item.otMinutes)}m OT)
          </p>
        </div>
      )}

      <div className="flex items-center justify-start lg:justify-end">
        {onResolveFlag && (item.verificationState === 'Flagged' || item.verificationState === 'Offline Sync') ? (
          <button
            type="button"
            onClick={() => onResolveFlag(item)}
            className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-[12px]')}
          >
            <ShieldAlert className="h-3.5 w-3.5 text-warn" />
            Resolve Flag / Adjust
          </button>
        ) : item.mapLink ? (
          <a
            href={item.mapLink}
            target="_blank"
            rel="noreferrer"
            className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-[12px]')}
          >
            <MapPin className="h-3.5 w-3.5" />
            Open Coordinates
          </a>
        ) : null}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 1. ONE-TAP ATTENDANCE PUNCH ZONE (CREW & OPTIONAL EP SELF-PUNCH)            */
/* -------------------------------------------------------------------------- */
export function CrewPunchZone({
  myShift,
  projectLocation,
  geofenceStatus,
  geofenceMessage,
  reading,
  isOnline,
  isPunching,
  isSyncingQueue,
  offlineQueue,
  shiftRules,
  canRequestBatta,
  onRefreshGps,
  onSyncOffline,
  onPunchAction,
  onOpenRequestBatta,
}: {
  myShift: CrewShiftSnapshot
  projectLocation: CrewProjectLocation | null
  geofenceStatus: GeofenceStatusState
  geofenceMessage: string
  reading: GeofenceReading | null
  isOnline: boolean
  isPunching: boolean
  isSyncingQueue: boolean
  offlineQueue: OfflinePunchItem[]
  shiftRules: CrewShiftRulesConfig
  canRequestBatta: boolean
  onRefreshGps: () => void
  onSyncOffline: () => void
  onPunchAction: (action: 'check_in' | 'check_out') => void
  onOpenRequestBatta: () => void
}) {
  const [nowTick, setNowTick] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])

  const elapsedSeconds = useMemo(() => {
    if (myShift.state !== 'checked_in' || !myShift.checkInTime) {
      return myShift.workingSeconds
    }
    const startMs = new Date(myShift.checkInTime).getTime()
    if (!Number.isFinite(startMs)) return myShift.workingSeconds
    return Math.max(myShift.workingSeconds, Math.floor((nowTick - startMs) / 1000))
  }, [myShift.checkInTime, myShift.state, myShift.workingSeconds, nowTick])

  const otInfo = useMemo(
    () => getOtCountdownLabel(shiftRules.shiftCutoffTime, new Date(nowTick)),
    [nowTick, shiftRules.shiftCutoffTime],
  )

  const statusToneClass =
    geofenceStatus === 'inside'
      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
      : geofenceStatus === 'outside' || geofenceStatus === 'gps_error'
        ? 'border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-400'
        : geofenceStatus === 'weak_gps' || geofenceStatus === 'offline'
          ? 'border-warn-fill/35 bg-warn-fill/10 text-warn'
          : 'border-zinc-300 bg-zinc-100 text-zinc-600 dark:border-white/[0.12] dark:bg-white/[0.04] dark:text-neutral-300'

  const isCheckedIn = myShift.state === 'checked_in'
  const isCheckedOut = myShift.state === 'checked_out'

  return (
    <section aria-label="Attendance punch console" className="w-full">
      <TaperedDivider />
      <div className="flex flex-col gap-4 py-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11.5px] font-medium', statusToneClass)}>
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{geofenceMessage}</span>
            </span>

            {projectLocation?.source === 'call_sheet' ? (
              <span
                title={`Active geofence resolved from today's Call Sheet (${projectLocation.shootLocationName ?? projectLocation.name})`}
                className="inline-flex items-center gap-1 rounded-md border border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-accent-soft-text)]"
              >
                Call Sheet Geofence
              </span>
            ) : null}

            {reading?.accuracy !== null && reading?.accuracy !== undefined ? (
              <span className="text-[11.5px] tabular-nums text-zinc-500 dark:text-neutral-400">
                ±{reading.accuracy}m accuracy
              </span>
            ) : null}

            <button
              type="button"
              onClick={onRefreshGps}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-zinc-200 px-2 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.06]"
            >
              <RefreshCw className={cn('h-3 w-3', geofenceStatus === 'checking' && 'animate-spin')} />
              Recheck GPS
            </button>

            {offlineQueue.length > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-warn-fill/35 bg-warn-fill/10 px-2 py-0.5 text-[11px] font-medium text-warn">
                <WifiOff className="h-3 w-3" />
                <span>{offlineQueue.length} Pending Sync (Offline)</span>
                {isOnline ? (
                  <button
                    type="button"
                    disabled={isSyncingQueue}
                    onClick={onSyncOffline}
                    className="ml-1 underline"
                  >
                    {isSyncingQueue ? 'Syncing...' : 'Sync now'}
                  </button>
                ) : null}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
            <div>
              <p className="text-[10.5px] uppercase tracking-[0.14em] text-zinc-500 dark:text-neutral-400">
                {isCheckedIn ? 'Active Shift Elapsed' : isCheckedOut ? 'Today’s Shift Completed' : 'Ready to Start Shift'}
              </p>
              <p className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight text-zinc-900 dark:text-neutral-100">
                {formatDurationSeconds(elapsedSeconds)}
              </p>
            </div>

            <div className="border-l border-zinc-200/80 pl-4 dark:border-white/[0.08]">
              <p className="text-[10.5px] uppercase tracking-[0.14em] text-zinc-500 dark:text-neutral-400">
                Shift / OT Threshold
              </p>
              <p
                className={cn(
                  'mt-0.5 text-[13px] font-medium tabular-nums',
                  otInfo.inOt ? 'text-brand-500' : 'text-zinc-700 dark:text-neutral-300',
                )}
              >
                {otInfo.label}
              </p>
            </div>

            {myShift.checkInTime ? (
              <div className="border-l border-zinc-200/80 pl-4 dark:border-white/[0.08]">
                <p className="text-[10.5px] uppercase tracking-[0.14em] text-zinc-500 dark:text-neutral-400">
                  Checked In At
                </p>
                <p className="mt-0.5 text-[13px] font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
                  {formatTime(myShift.checkInTime)}
                  {projectLocation ? ` · ${projectLocation.name}` : ''}
                </p>
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          {canRequestBatta && (isCheckedIn || isCheckedOut) ? (
            <button
              type="button"
              onClick={onOpenRequestBatta}
              className={cn(FORM_BTN_SECONDARY, 'w-full sm:w-auto')}
            >
              Request Batta
            </button>
          ) : null}

          {!isCheckedOut ? (
            <button
              type="button"
              disabled={isPunching || !projectLocation}
              onClick={() => onPunchAction(isCheckedIn ? 'check_out' : 'check_in')}
              className={cn(
                FORM_BTN_PRIMARY,
                'h-10 w-full px-5 sm:h-9 sm:w-auto',
                isCheckedIn && 'border border-brand-500/40 bg-brand-500/15 text-brand-400 hover:bg-brand-500/25',
              )}
            >
              {isPunching ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Navigation className="h-3.5 w-3.5" />
              )}
              <span>
                {isPunching
                  ? 'Verifying...'
                  : isCheckedIn
                    ? 'Check Out (Wrap)'
                    : 'Check In to Set'}
              </span>
            </button>
          ) : (
            <span className="inline-flex h-9 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 text-[13px] font-medium text-emerald-700 dark:text-emerald-400">
              <Check className="mr-1.5 h-4 w-4" />
              Shift Wrapped for Today
            </span>
          )}
        </div>
      </div>
      <TaperedDivider />
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* 2. CREW SELF-SERVICE TABS                                                  */
/* -------------------------------------------------------------------------- */
export function CrewSelfShiftsTab({
  records,
  currency,
  canSeeFinancials,
  onOpenSelfie,
}: {
  records: EnrichedHistoryItem[]
  currency: ProjectCurrency
  canSeeFinancials: boolean
  onOpenSelfie: (src: string, caption: string) => void
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null)

  if (records.length === 0) {
    return (
      <EmptyCanvasBlock
        icon={Clock}
        title="No recorded shifts yet"
        description="Once you check in to set within the geofence, your shift hours, OT, and verification proof appear here."
      />
    )
  }

  return (
    <div className="space-y-3">
      {/* Mobile stacked 2-line hairline items */}
      <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] md:hidden">
        {records.map((item) => {
          const isExpanded = expandedId === item.id
          return (
            <div key={item.id} className="py-3">
              <button
                type="button"
                onClick={() => setExpandedId(isExpanded ? null : item.id)}
                className="flex w-full items-start justify-between gap-3 text-left"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                      {formatDate(item.dateKey)}
                    </span>
                    <VerificationPill state={item.verificationState} anomalies={item.anomalies} />
                  </div>
                  <p className="text-[12px] tabular-nums text-zinc-500 dark:text-neutral-400">
                    {item.checkInTime ? formatTime(item.checkInTime) : '—'} →{' '}
                    {item.checkOutTime ? formatTime(item.checkOutTime) : 'Active'} ·{' '}
                    {(item.durationMinutes / 60).toFixed(1)}h
                    {item.otMinutes > 0 ? ` (+${Math.round(item.otMinutes)}m OT)` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <ShiftOtMicroBar
                    durationMinutes={item.durationMinutes}
                    otMinutes={item.otMinutes}
                    isOpen={item.state === 'checked_in'}
                  />
                  {isExpanded ? (
                    <ChevronDown className="h-4 w-4 text-zinc-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-zinc-400" />
                  )}
                </div>
              </button>
              {isExpanded ? (
                <div className={cn(CANVAS_SUBROW, 'mt-2.5')}>
                  <ShiftProofSubrow
                    item={item}
                    canSeeFinancials={canSeeFinancials}
                    currency={currency}
                    onOpenSelfie={onOpenSelfie}
                  />
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      {/* Desktop Tier-2 Table */}
      <BoundedCanvasRegion className="hidden md:block">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className={CANVAS_THEAD_ROW}>
              <th className={CANVAS_TH}>Shoot Date</th>
              <th className={CANVAS_TH}>Check-In / Out</th>
              <th className={CANVAS_TH}>Hours & OT</th>
              <th className={CANVAS_TH}>Verification</th>
              <th className={cn(CANVAS_TH, 'text-right')}>Status / Proof</th>
            </tr>
          </thead>
          <tbody>
            {records.map((item) => {
              const isExpanded = expandedId === item.id
              return (
                <Fragment key={item.id}>
                  <tr
                    onClick={() => setExpandedId(isExpanded ? null : item.id)}
                    className={cn(CANVAS_ROW, 'cursor-pointer')}
                  >
                    <td className="px-3 py-3.5 text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                      {formatDate(item.dateKey)}
                    </td>
                    <td className="px-3 py-3.5 text-[13px] tabular-nums text-zinc-600 dark:text-neutral-300">
                      {item.checkInTime ? formatTime(item.checkInTime) : '—'} →{' '}
                      {item.checkOutTime ? formatTime(item.checkOutTime) : 'Working'}
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <ShiftOtMicroBar
                          durationMinutes={item.durationMinutes}
                          otMinutes={item.otMinutes}
                          isOpen={item.state === 'checked_in'}
                        />
                        <span className="text-[12.5px] tabular-nums text-zinc-800 dark:text-neutral-200">
                          {(item.durationMinutes / 60).toFixed(1)}h
                          {item.otMinutes > 0 ? (
                            <span className="ml-1 text-brand-500">+{Math.round(item.otMinutes)}m</span>
                          ) : null}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      <VerificationPill state={item.verificationState} anomalies={item.anomalies} />
                    </td>
                    <td className="px-3 py-3.5 text-right">
                      <span className="inline-flex items-center gap-1 text-[12px] text-zinc-500 dark:text-neutral-400">
                        {item.shiftStatus}
                        {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      </span>
                    </td>
                  </tr>
                  {isExpanded ? (
                    <tr className={CANVAS_SUBROW}>
                      <td colSpan={5} className="p-0">
                        <ShiftProofSubrow
                          item={item}
                          canSeeFinancials={canSeeFinancials}
                          currency={currency}
                          onOpenSelfie={onOpenSelfie}
                        />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </BoundedCanvasRegion>
    </div>
  )
}

export function CrewSelfBattaTab({
  payouts,
  resolutions,
  currency,
  canRequestBatta,
  onOpenRequestBatta,
}: {
  payouts: WagePayout[]
  resolutions: Record<string, BattaResolutionRecord>
  currency: ProjectCurrency
  canRequestBatta: boolean
  onOpenRequestBatta: () => void
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-zinc-500 dark:text-neutral-400">
          Daily Batta allowance requests and settled payouts.
        </p>
        {canRequestBatta ? (
          <button type="button" onClick={onOpenRequestBatta} className={FORM_BTN_PRIMARY}>
            + Request Batta
          </button>
        ) : null}
      </div>

      {payouts.length === 0 ? (
        <EmptyCanvasBlock
          icon={UserCheck}
          title="No Batta requests yet"
          description="Submit an allowance request during an active shift to track approval and payout settlement."
          actionLabel={canRequestBatta ? 'Request Batta' : undefined}
          onAction={canRequestBatta ? onOpenRequestBatta : undefined}
        />
      ) : (
        <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
          {payouts.map((payout) => {
            const clientRes = resolutions[payout.id]
            const status = clientRes?.status === 'rejected'
              ? 'rejected'
              : clientRes?.status === 'settled'
                ? 'paid'
                : payout.status
            const badgeVariant =
              status === 'paid'
                ? 'completed'
                : status === 'approved'
                  ? 'approved'
                  : status === 'rejected'
                    ? 'rejected'
                    : 'pending'
            return (
              <div
                key={payout.id}
                className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span className="text-[14px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                      {formatCurrency(payout.amount, currency)}
                    </span>
                    <StatusBadge
                      variant={badgeVariant}
                      label={status === 'paid' ? 'Settled' : status.charAt(0).toUpperCase() + status.slice(1)}
                    />
                  </div>
                  <p className="mt-1 text-[12px] text-zinc-500 dark:text-neutral-400">
                    {formatDate(payout.timestamp)} · {clientRes?.paymentMethod ?? payout.method}
                    {clientRes?.paymentReference ? ` · Ref: ${clientRes.paymentReference}` : ''}
                  </p>
                  {clientRes?.status === 'rejected' && clientRes.reason ? (
                    <p className="mt-1 text-[12px] text-red-600 dark:text-red-400">Reason: {clientRes.reason}</p>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 3. EP / MANAGER TAB 1: LIVE ROLL CALL                                      */
/* -------------------------------------------------------------------------- */
export function CrewRollCallTab({
  crew,
  historyToday,
  manualWraps,
  shiftRules,
  canSeeFinancials,
  currency,
  onBulkWrap,
  onOpenResolveFlag,
  onOpenSelfie,
}: {
  crew: CrewMember[]
  historyToday: EnrichedHistoryItem[]
  manualWraps: Record<string, ManualWrapRecord>
  shiftRules: CrewShiftRulesConfig
  canSeeFinancials: boolean
  currency: ProjectCurrency
  onBulkWrap: () => void
  onOpenResolveFlag: (item: EnrichedHistoryItem) => void
  onOpenSelfie: (src: string, caption: string) => void
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'on_set' | 'in_ot' | 'flagged' | 'wrapped'>('all')
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null)

  const todayKey = new Date().toISOString().slice(0, 10)

  const historyByUser = useMemo(() => {
    const map = new Map<string, EnrichedHistoryItem>()
    for (const row of historyToday) {
      if (row.userId && !map.has(row.userId)) {
        map.set(row.userId, row)
      }
    }
    return map
  }, [historyToday])

  const enrichedCrew = useMemo(() => {
    return crew.map((member) => {
      const memberKey = member.userId ?? member.attendanceId ?? member.id
      const otMinutes = member.otMinutes ?? 0
      const wrappedManual = manualWraps[`${memberKey}:${todayKey}`]
      const hist = historyByUser.get(memberKey)
      const isCheckedOut = member.state === 'checked_out' || Boolean(wrappedManual)
      const isFlagged = Boolean(
        hist ? hist.verificationState === 'Flagged' || hist.verificationState === 'Offline Sync' : !member.geoVerified,
      )
      const isOt = otMinutes > 0 || member.status === 'ot'
      const durationMin = Math.round(member.shiftHours * 60)
      const hourly = 2500 / 10
      const otPay = Math.round((otMinutes / 60) * hourly * shiftRules.otMultiplier)
      const estPay = 2500 + otPay

      return {
        member,
        memberKey,
        otMinutes,
        hist,
        wrappedManual,
        isCheckedOut,
        isFlagged,
        isOt,
        durationMin,
        estPay,
        otPay,
      }
    })
  }, [crew, historyByUser, manualWraps, shiftRules.otMultiplier, todayKey])

  const activeCheckedInCount = useMemo(
    () => enrichedCrew.filter((row) => !row.isCheckedOut).length,
    [enrichedCrew],
  )

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return enrichedCrew.filter((row) => {
      if (filter === 'on_set' && row.isCheckedOut) return false
      if (filter === 'in_ot' && !row.isOt) return false
      if (filter === 'flagged' && !row.isFlagged) return false
      if (filter === 'wrapped' && !row.isCheckedOut) return false

      if (!q) return true
      return (
        row.member.name.toLowerCase().includes(q) ||
        row.member.role.toLowerCase().includes(q) ||
        row.member.department.toLowerCase().includes(q)
      )
    })
  }, [enrichedCrew, filter, search])

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToolbarSearch
            value={search}
            onChange={setSearch}
            placeholder="Search name, role, dept..."
          />
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'on_set', label: 'On Set' },
                { id: 'in_ot', label: 'In OT' },
                { id: 'flagged', label: 'Flagged' },
                { id: 'wrapped', label: 'Wrapped' },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  filter === pill.id
                    ? 'border border-brand-500/40 bg-brand-500/15 text-brand-400'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {activeCheckedInCount > 0 ? (
          <button
            type="button"
            onClick={onBulkWrap}
            className={cn(FORM_BTN_SECONDARY, 'h-9 text-[12.5px]')}
          >
            <Check className="h-3.5 w-3.5 text-brand-500" />
            Bulk Mark Wrap ({activeCheckedInCount})
          </button>
        ) : null}
      </div>

      {crew.length === 0 ? (
        <EmptyCanvasBlock
          icon={UserCheck}
          title="No crew checked in today"
          description="Live attendance rolls appear automatically as crew members check in inside the project geofence."
        />
      ) : filteredRows.length === 0 ? (
        <EmptyCanvasBlock
          icon={Search}
          title="No crew match your filters"
          description="Try clearing the search query or switching roll-call filters."
          actionLabel="Reset Filters"
          onAction={() => {
            setSearch('')
            setFilter('all')
          }}
        />
      ) : (
        <>
          {/* Mobile 2-line stacked hairline items */}
          <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] md:hidden">
            {filteredRows.map(({ member, memberKey, otMinutes, hist, wrappedManual, isCheckedOut, isFlagged, estPay }) => {
              const isExpanded = expandedUserId === memberKey
              const verificationState = hist?.verificationState ?? (isFlagged ? 'Flagged' : 'Verified')
              return (
                <div key={member.attendanceId} className="py-3">
                  <button
                    type="button"
                    onClick={() => setExpandedUserId(isExpanded ? null : memberKey)}
                    className="flex w-full items-start justify-between gap-3 text-left"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                          {member.name}
                        </span>
                        <VerificationPill state={verificationState} anomalies={hist?.anomalies} />
                      </div>
                      <p className="truncate text-[12px] text-zinc-500 dark:text-neutral-400">
                        {member.role} · {member.department} · {member.checkInTime} →{' '}
                        {wrappedManual ? 'Wrapped' : isCheckedOut ? member.checkOutTime : 'On Set'}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[13px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                        {canSeeFinancials ? formatCurrency(estPay, currency) : `${member.shiftHours.toFixed(1)}h`}
                      </p>
                      <p className="text-[11px] tabular-nums text-zinc-500 dark:text-neutral-400">
                        {otMinutes > 0 ? `+${Math.round(otMinutes)}m OT` : 'Regular'}
                      </p>
                    </div>
                  </button>
                  {isExpanded && hist ? (
                    <div className={cn(CANVAS_SUBROW, 'mt-2')}>
                      <ShiftProofSubrow
                        item={hist}
                        canSeeFinancials={canSeeFinancials}
                        currency={currency}
                        onOpenSelfie={onOpenSelfie}
                        onResolveFlag={onOpenResolveFlag}
                      />
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>

          {/* Desktop 6-Col Tier-2 Ledger */}
          <BoundedCanvasRegion className="hidden md:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={CANVAS_TH}>Crew & Role</th>
                  <th className={CANVAS_TH}>Check-In / Out</th>
                  <th className={CANVAS_TH}>Hours & OT</th>
                  <th className={CANVAS_TH}>Verification</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>
                    {canSeeFinancials ? 'Est. Wage / OT' : 'Shift Status'}
                  </th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map(({ member, memberKey, otMinutes, hist, wrappedManual, isCheckedOut, isFlagged, durationMin, estPay, otPay }) => {
                  const isExpanded = expandedUserId === memberKey
                  const verificationState = hist?.verificationState ?? (isFlagged ? 'Flagged' : 'Verified')
                  const outLabel = wrappedManual
                    ? 'Manual Wrap'
                    : isCheckedOut
                      ? member.checkOutTime
                      : 'On Set'

                  return (
                    <Fragment key={member.attendanceId}>
                      <tr className={CANVAS_ROW}>
                        <td className="px-3 py-3.5">
                          <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                            {member.name}
                          </p>
                          <p className="text-[12px] text-zinc-500 dark:text-neutral-400">
                            {member.role} · {member.department}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 text-[13px] tabular-nums text-zinc-700 dark:text-neutral-300">
                          {member.checkInTime} →{' '}
                          <span className={!isCheckedOut ? 'text-brand-500 font-medium' : ''}>
                            {outLabel}
                          </span>
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <ShiftOtMicroBar
                              durationMinutes={durationMin}
                              otMinutes={otMinutes}
                              isOpen={!isCheckedOut}
                            />
                            <span className="text-[12.5px] tabular-nums text-zinc-800 dark:text-neutral-200">
                              {member.shiftHours.toFixed(1)}h
                              {otMinutes > 0 ? (
                                <span className="ml-1 text-brand-500">+{Math.round(otMinutes)}m</span>
                              ) : null}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <VerificationPill state={verificationState} anomalies={hist?.anomalies} />
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums">
                          {canSeeFinancials ? (
                            <div>
                              <p className="text-[13.5px] font-semibold text-zinc-900 dark:text-neutral-100">
                                {formatCurrency(estPay, currency)}
                              </p>
                              {otPay > 0 ? (
                                <p className="text-[11px] text-brand-500">incl. {formatCurrency(otPay, currency)} OT</p>
                              ) : null}
                            </div>
                          ) : (
                            <StatusBadge
                              variant={otMinutes > 0 ? 'warning' : 'active'}
                              label={member.status}
                            />
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {hist && verificationState === 'Flagged' ? (
                              <button
                                type="button"
                                onClick={() => onOpenResolveFlag(hist)}
                                className="inline-flex h-7 items-center gap-1 rounded-md border border-warn-fill/35 px-2 text-[11.5px] font-medium text-warn hover:bg-warn-fill/10"
                              >
                                Resolve
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => setExpandedUserId(isExpanded ? null : memberKey)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200 px-2 text-[11.5px] text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
                            >
                              {isExpanded ? 'Hide' : 'Proof'}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && hist ? (
                        <tr className={CANVAS_SUBROW}>
                          <td colSpan={6} className="p-0">
                            <ShiftProofSubrow
                              item={hist}
                              canSeeFinancials={canSeeFinancials}
                              currency={currency}
                              onOpenSelfie={onOpenSelfie}
                              onResolveFlag={onOpenResolveFlag}
                            />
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
/* 4. EP / MANAGER TAB 2: WAGES & BATTA                                       */
/* -------------------------------------------------------------------------- */
export function CrewWagesBattaTab({
  battaQueue,
  payrollRows,
  resolutions,
  currency,
  canApproveBatta,
  canMarkBattaPaid,
  approvingPayoutId,
  onApproveBatta,
  onRejectBatta,
  onSettlePayout,
  onExportPayrollCsv,
}: {
  battaQueue: WagePayout[]
  payrollRows: Array<{
    userId: string
    name: string
    role: string
    department: string
    daysWorked: number
    totalMinutes: number
    otMinutes: number
    basePay: number
    otPay: number
    battaRequested: number
    battaPaid: number
    netPayable: number
    payoutIds: string[]
    settlementStatus: 'Settled' | 'Pending Batta' | 'Ready to Settle'
  }>
  resolutions: Record<string, BattaResolutionRecord>
  currency: ProjectCurrency
  canApproveBatta: boolean
  canMarkBattaPaid: boolean
  approvingPayoutId: string | null
  onApproveBatta: (payoutId: string) => void
  onRejectBatta: (payout: WagePayout) => void
  onSettlePayout: (payout: WagePayout) => void
  onExportPayrollCsv: () => void
}) {
  const actionableBatta = useMemo(
    () =>
      battaQueue.filter((item) => {
        const res = resolutions[item.id]
        if (res?.status === 'rejected' || res?.status === 'settled') return false
        return item.status !== 'paid' && item.status !== 'rejected'
      }),
    [battaQueue, resolutions],
  )

  return (
    <div className="space-y-6">
      {/* Zone A: Pending Batta Approvals (collapses cleanly when empty) */}
      <section aria-label="Pending Batta Approvals" className="space-y-3">
        {actionableBatta.length === 0 ? (
          <div className="flex items-center justify-between border-y border-zinc-200/70 py-2.5 text-[13px] text-zinc-500 dark:border-white/[0.06] dark:text-neutral-400">
            <span className="inline-flex items-center gap-2">
              <Check className="h-4 w-4 text-emerald-500" />
              All batta requests settled
            </span>
            <span className="text-[11.5px] uppercase tracking-wider">0 pending</span>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
                Pending Batta Approvals ({actionableBatta.length})
              </h3>
            </div>
            <div className="divide-y divide-zinc-200/70 border-y border-zinc-200/70 dark:divide-white/[0.06] dark:border-white/[0.06]">
              {actionableBatta.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                        {item.crewName}
                      </span>
                      <span className="text-[13.5px] font-semibold tabular-nums text-brand-500">
                        {formatCurrency(item.amount, currency)}
                      </span>
                      <StatusBadge
                        variant={item.status === 'approved' ? 'approved' : 'pending'}
                        label={item.status === 'approved' ? 'Approved' : 'Requested'}
                      />
                    </div>
                    <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                      {item.department} · {formatDate(item.timestamp)} · {item.method}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canApproveBatta && item.status === 'requested' ? (
                      <>
                        <button
                          type="button"
                          disabled={approvingPayoutId === item.id}
                          onClick={() => onApproveBatta(item.id)}
                          className={cn(FORM_BTN_PRIMARY, 'h-8 px-3 text-[12px]')}
                        >
                          {approvingPayoutId === item.id ? 'Approving...' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRejectBatta(item)}
                          className="inline-flex h-8 items-center justify-center rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-zinc-600 transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400 dark:border-white/[0.1] dark:text-neutral-300"
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                    {canMarkBattaPaid ? (
                      <button
                        type="button"
                        onClick={() => onSettlePayout(item)}
                        className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-[12px]')}
                      >
                        Mark Settled
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <TaperedDivider />

      {/* Zone B: Crew Payroll & Settlement Ledger */}
      <section aria-label="Crew Payroll and Settlement Ledger" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
              Crew Payroll & Settlement Ledger
            </h3>
            <p className="text-[12.5px] text-zinc-500 dark:text-neutral-400">
              Combined shift base, OT estimates, and Batta advances per crew member.
            </p>
          </div>
          <button type="button" onClick={onExportPayrollCsv} className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-[12px]')}>
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export Payroll CSV
          </button>
        </div>

        {payrollRows.length === 0 ? (
          <EmptyCanvasBlock
            icon={FileSpreadsheet}
            title="No payroll entries yet"
            description="Crew payroll totals generate automatically from logged shifts and Batta disbursements."
          />
        ) : (
          <>
            {/* Mobile stacked rows */}
            <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] md:hidden">
              {payrollRows.map((row) => {
                const pendingPayout = battaQueue.find(
                  (p) => row.payoutIds.includes(p.id) && p.status !== 'paid' && !resolutions[p.id],
                )
                return (
                  <div key={row.userId} className="space-y-2 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                          {row.name}
                        </p>
                        <p className="text-[12px] text-zinc-500 dark:text-neutral-400">
                          {row.role} · {row.daysWorked}d · {(row.totalMinutes / 60).toFixed(1)}h
                        </p>
                      </div>
                      <p className="text-[14px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                        {formatCurrency(row.netPayable, currency)}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="tabular-nums text-zinc-500 dark:text-neutral-400">
                        Base+OT: {formatCurrency(row.basePay + row.otPay, currency)} · Batta:{' '}
                        {formatCurrency(row.battaRequested + row.battaPaid, currency)}
                      </span>
                      {pendingPayout && canMarkBattaPaid ? (
                        <button
                          type="button"
                          onClick={() => onSettlePayout(pendingPayout)}
                          className="text-[12px] font-medium text-brand-500 hover:text-brand-400"
                        >
                          Mark Settled
                        </button>
                      ) : (
                        <span className="text-[11.5px] text-zinc-400">{row.settlementStatus}</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Desktop 6-Col Table */}
            <BoundedCanvasRegion className="hidden md:block">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className={CANVAS_THEAD_ROW}>
                    <th className={CANVAS_TH}>Crew & Role</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Days / Hours</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Base + OT</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Batta / Paid</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Net Payable</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Settlement</th>
                  </tr>
                </thead>
                <tbody>
                  {payrollRows.map((row) => {
                    const pendingPayout = battaQueue.find(
                      (p) => row.payoutIds.includes(p.id) && p.status !== 'paid' && !resolutions[p.id],
                    )
                    return (
                      <tr key={row.userId} className={CANVAS_ROW}>
                        <td className="px-3 py-3.5">
                          <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                            {row.name}
                          </p>
                          <p className="text-[12px] text-zinc-500 dark:text-neutral-400">
                            {row.role} · {row.department}
                          </p>
                        </td>
                        <td className="px-3 py-3.5 text-right text-[13px] tabular-nums text-zinc-700 dark:text-neutral-300">
                          {row.daysWorked}d · {(row.totalMinutes / 60).toFixed(1)}h
                        </td>
                        <td className="px-3 py-3.5 text-right text-[13px] tabular-nums text-zinc-700 dark:text-neutral-300">
                          {formatCurrency(row.basePay + row.otPay, currency)}
                        </td>
                        <td className="px-3 py-3.5 text-right text-[13px] tabular-nums text-zinc-600 dark:text-neutral-400">
                          {formatCurrency(row.battaRequested + row.battaPaid, currency)}
                        </td>
                        <td className="px-3 py-3.5 text-right text-[13.5px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                          {formatCurrency(row.netPayable, currency)}
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          {pendingPayout && canMarkBattaPaid ? (
                            <button
                              type="button"
                              onClick={() => onSettlePayout(pendingPayout)}
                              className={cn(FORM_BTN_SECONDARY, 'h-7 px-2.5 text-[11.5px]')}
                            >
                              Mark Settled
                            </button>
                          ) : (
                            <StatusBadge
                              variant={row.settlementStatus === 'Settled' ? 'completed' : 'stable'}
                              label={row.settlementStatus}
                            />
                          )}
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
/* 5. EP / MANAGER TAB 3: GEOFENCE & SHIFT RULES                              */
/* -------------------------------------------------------------------------- */
export function CrewGeofenceRulesTab({
  projectId,
  projectLocation,
  canManageLocation,
  isEditingGeofence,
  onToggleEditGeofence,
  mapCenter,
  onMapCenterChange,
  radiusMeters,
  onRadiusChange,
  locationName,
  onLocationNameChange,
  locationSearch,
  onLocationSearchChange,
  searchResults,
  isSearchingLocation,
  onSearchLocations,
  onSelectSearchResult,
  onUseMyGps,
  isSavingLocation,
  onSaveLocation,
  shiftRules,
  onUpdateShiftRules,
  onRegeneratePin,
}: {
  projectId: string
  projectLocation: CrewProjectLocation | null
  canManageLocation: boolean
  isEditingGeofence: boolean
  onToggleEditGeofence: (editing: boolean) => void
  mapCenter: { lat: number; lng: number }
  onMapCenterChange: (center: { lat: number; lng: number }) => void
  radiusMeters: number
  onRadiusChange: (radius: number) => void
  locationName: string
  onLocationNameChange: (name: string) => void
  locationSearch: string
  onLocationSearchChange: (q: string) => void
  searchResults: CrewLocationSearchResult[]
  isSearchingLocation: boolean
  onSearchLocations: () => void
  onSelectSearchResult: (res: CrewLocationSearchResult) => void
  onUseMyGps: () => void
  isSavingLocation: boolean
  onSaveLocation: () => void
  shiftRules: CrewShiftRulesConfig
  onUpdateShiftRules: (next: CrewShiftRulesConfig) => void
  onRegeneratePin: () => void
}) {
  const [pinCopied, setPinCopied] = useState(false)
  const [qrCopied, setQrCopied] = useState(false)

  const qrPayload = buildSetQrPayload(projectId, shiftRules.dailyPinCode, shiftRules.dailyPinDate)

  const handleCopy = async (text: string, mode: 'pin' | 'qr') => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // ignore fallback
    }
    if (mode === 'pin') {
      setPinCopied(true)
      window.setTimeout(() => setPinCopied(false), 1800)
    } else {
      setQrCopied(true)
      window.setTimeout(() => setQrCopied(false), 1800)
    }
  }

  return (
    <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Dark-themed Geofence Map & Single Hairline Metadata Strip */}
      <div className="min-w-0 space-y-4 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
              Set Base Geofence
            </h3>
            <p className="text-[12.5px] text-zinc-500 dark:text-neutral-400">
              GPS boundary enforced for mobile crew check-in.
            </p>
          </div>
          {canManageLocation ? (
            isEditingGeofence ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onToggleEditGeofence(false)}
                  className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-[12px]')}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSavingLocation}
                  onClick={onSaveLocation}
                  className={cn(FORM_BTN_PRIMARY, 'h-8 px-3 text-[12px]')}
                >
                  {isSavingLocation ? 'Saving...' : 'Save Location'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onToggleEditGeofence(true)}
                className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-[12px]')}
              >
                Edit Geofence
              </button>
            )
          ) : null}
        </div>

        {isEditingGeofence ? (
          <div className="space-y-3 border-y border-zinc-200/70 py-3 dark:border-white/[0.08]">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto]">
              <div className="relative">
                <input
                  type="text"
                  value={locationSearch}
                  onChange={(e) => onLocationSearchChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      onSearchLocations()
                    }
                  }}
                  placeholder="Search studio, address, or landmark..."
                  className={FORM_INPUT_CLASS}
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSearchingLocation}
                  onClick={onSearchLocations}
                  className={cn(FORM_BTN_SECONDARY, 'flex-1 sm:flex-none')}
                >
                  {isSearchingLocation ? 'Searching...' : 'Find'}
                </button>
                <button
                  type="button"
                  onClick={onUseMyGps}
                  className={cn(FORM_BTN_SECONDARY, 'flex-1 sm:flex-none')}
                >
                  <Navigation className="h-3.5 w-3.5 text-brand-500" />
                  My GPS
                </button>
              </div>
            </div>

            {searchResults.length > 0 ? (
              <div className="max-h-36 divide-y divide-zinc-200/70 overflow-y-auto border-y border-zinc-200/70 dark:divide-white/[0.06] dark:border-white/[0.08] settings-scrollbar">
                {searchResults.map((res, idx) => (
                  <button
                    key={`${res.name}-${idx}`}
                    type="button"
                    onClick={() => onSelectSearchResult(res)}
                    className="flex w-full items-center justify-between px-2 py-2 text-left text-[12.5px] text-zinc-700 hover:bg-zinc-100 dark:text-neutral-200 dark:hover:bg-white/[0.04]"
                  >
                    <span className="truncate">{res.name}</span>
                    <span className="ml-2 shrink-0 text-[11px] tabular-nums text-zinc-400">
                      {res.lat.toFixed(4)}, {res.lng.toFixed(4)}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-neutral-400">
                  Location Label
                </label>
                <input
                  type="text"
                  value={locationName}
                  onChange={(e) => onLocationNameChange(e.target.value)}
                  placeholder="e.g., Film City Stage 4"
                  className={FORM_INPUT_CLASS}
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-zinc-500 dark:text-neutral-400">
                  <span>Radius Limit</span>
                  <span className="tabular-nums text-brand-500">{radiusMeters}m</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={1000}
                  step={25}
                  value={radiusMeters}
                  onChange={(e) => onRadiusChange(Number(e.target.value))}
                  className="mt-2 w-full accent-brand-500"
                />
              </div>
            </div>
          </div>
        ) : null}

        <CrewGeofenceMap
          center={mapCenter}
          radiusMeters={radiusMeters}
          editable={canManageLocation && isEditingGeofence}
          onCenterChange={onMapCenterChange}
          heightClassName="h-[270px] sm:h-[330px]"
        />

        {/* Single Hairline-Divided Horizontal Metadata Strip */}
        <div className="grid grid-cols-2 divide-x divide-zinc-200/70 border-y border-zinc-200/70 py-2.5 dark:divide-white/[0.08] dark:border-white/[0.08] sm:grid-cols-4">
          <div className="min-w-0 pr-3">
            <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">Location</p>
            <p className="mt-0.5 truncate text-[13px] font-medium text-zinc-900 dark:text-neutral-100">
              {projectLocation?.name ?? (locationName || 'Unconfigured')}
            </p>
          </div>
          <div className="min-w-0 px-3">
            <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">Radius</p>
            <p className="mt-0.5 text-[13px] font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
              {projectLocation?.radiusMeters ?? radiusMeters}m
            </p>
          </div>
          <div className="min-w-0 pt-2 pr-3 sm:px-3 sm:pt-0">
            <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">Coordinates</p>
            <p className="mt-0.5 truncate text-[12.5px] font-mono tabular-nums text-zinc-600 dark:text-neutral-300">
              {mapCenter.lat.toFixed(4)}, {mapCenter.lng.toFixed(4)}
            </p>
          </div>
          <div className="min-w-0 pt-2 pl-3 sm:pt-0">
            <p className="text-[10.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">Updated</p>
            <p className="mt-0.5 truncate text-[12.5px] text-zinc-600 dark:text-neutral-300">
              {projectLocation?.createdAt ? formatDate(projectLocation.createdAt) : 'Draft'}
            </p>
          </div>
        </div>
      </div>

      {/* Vertical Tapered Hairline on lg+ */}
      <div className="hidden lg:pointer-events-none lg:absolute lg:inset-y-0 lg:left-[58.3333%] lg:block">
        <TaperedDivider orientation="vertical" />
      </div>

      {/* Right: Shift, OT & Anti-Proxy Rules */}
      <div className="min-w-0 space-y-5 lg:col-span-5 lg:pl-2">
        <div>
          <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
            Shift, OT & Anti-Proxy Rules
          </h3>
          <p className="text-[12.5px] text-zinc-500 dark:text-neutral-400">
            Overtime thresholds and on-set tamper prevention.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-zinc-700 dark:text-neutral-300">
              Shift Cutoff Time
            </label>
            <input
              type="time"
              value={shiftRules.shiftCutoffTime}
              onChange={(e) =>
                onUpdateShiftRules({ ...shiftRules, shiftCutoffTime: e.target.value || '18:00' })
              }
              className={FORM_INPUT_CLASS}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-zinc-700 dark:text-neutral-300">
              OT Multiplier
            </label>
            <AppSelect
              value={String(shiftRules.otMultiplier)}
              ariaLabel="OT Multiplier"
              onChange={(value) =>
                onUpdateShiftRules({ ...shiftRules, otMultiplier: Number(value) || 1.5 })
              }
              options={[
                { value: '1.25', label: '1.25× Hourly' },
                { value: '1.5', label: '1.5× Standard FEFSI' },
                { value: '2', label: '2.0× Double Call' },
              ]}
            />
          </div>
          <div className="sm:col-span-3 lg:col-span-2">
            <label className="mb-1 block text-[11.5px] font-medium text-zinc-700 dark:text-neutral-300">
              GPS Accuracy Threshold
            </label>
            <AppSelect
              value={String(shiftRules.gpsAccuracyThresholdMeters)}
              ariaLabel="GPS Accuracy Threshold"
              onChange={(value) =>
                onUpdateShiftRules({
                  ...shiftRules,
                  gpsAccuracyThresholdMeters: Number(value) || 75,
                })
              }
              options={[
                { value: '50', label: 'Strict (±50m outdoor GPS)' },
                { value: '75', label: 'Recommended (±75m reject IP/tower)' },
                { value: '120', label: 'Relaxed (±120m semi-indoor)' },
              ]}
            />
          </div>
        </div>

        <TaperedDivider />

        {/* Toggle Switches */}
        <div className="space-y-3.5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                Require Live Camera Selfie
              </p>
              <p className="text-[12px] text-zinc-500 dark:text-neutral-400">
                Captures camera-only selfie proof on check-in and stamps set metadata.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={shiftRules.requireLiveSelfie}
              onClick={() =>
                onUpdateShiftRules({
                  ...shiftRules,
                  requireLiveSelfie: !shiftRules.requireLiveSelfie,
                })
              }
              className={cn(
                'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors',
                shiftRules.requireLiveSelfie
                  ? 'border-brand-500 bg-brand-500'
                  : 'border-zinc-300 bg-zinc-200 dark:border-white/[0.15] dark:bg-white/[0.08]',
              )}
            >
              <span
                className={cn(
                  'inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform',
                  shiftRules.requireLiveSelfie ? 'translate-x-4 bg-brand-fg' : 'translate-x-0.5',
                )}
              />
            </button>
          </div>

          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                Require Daily 4-Digit On-Set PIN
              </p>
              <p className="text-[12px] text-zinc-500 dark:text-neutral-400">
                Prevents remote GPS spoofing using a rotating PIN or Set QR posted at base camp.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={shiftRules.requireDailyPin}
              onClick={() =>
                onUpdateShiftRules({
                  ...shiftRules,
                  requireDailyPin: !shiftRules.requireDailyPin,
                })
              }
              className={cn(
                'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors',
                shiftRules.requireDailyPin
                  ? 'border-brand-500 bg-brand-500'
                  : 'border-zinc-300 bg-zinc-200 dark:border-white/[0.15] dark:bg-white/[0.08]',
              )}
            >
              <span
                className={cn(
                  'inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform',
                  shiftRules.requireDailyPin ? 'translate-x-4 bg-brand-fg' : 'translate-x-0.5',
                )}
              />
            </button>
          </div>
        </div>

        {/* Tier-3 Daily Rotating PIN & Set QR Strip */}
        <div className="border-l-2 border-brand-500/70 bg-zinc-50 px-3.5 py-3 dark:bg-white/[0.025]">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[10.5px] font-medium uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                Today’s Active On-Set PIN
              </p>
              <p className="mt-1 font-mono text-2xl font-semibold tracking-[0.28em] text-zinc-900 dark:text-neutral-100">
                {shiftRules.dailyPinCode}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopy(shiftRules.dailyPinCode, 'pin')}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200 px-2.5 text-[11.5px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
              >
                {pinCopied ? <Check className="h-3 w-3 text-emerald-700 dark:text-emerald-400" /> : <Copy className="h-3 w-3" />}
                {pinCopied ? 'Copied' : 'Copy PIN'}
              </button>
              <button
                type="button"
                onClick={() => void handleCopy(qrPayload, 'qr')}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200 px-2.5 text-[11.5px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
              >
                <KeyRound className="h-3 w-3 text-brand-500" />
                {qrCopied ? 'QR Copied' : 'Set QR Code'}
              </button>
              <button
                type="button"
                onClick={onRegeneratePin}
                title="Generate new 4-digit daily PIN"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200 px-2 text-[11.5px] text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 6. EP / MANAGER TAB 4: STRUCTURED ATTENDANCE HISTORY LEDGER                */
/* -------------------------------------------------------------------------- */
export function CrewAttendanceHistoryTab({
  records,
  isLoading,
  preset,
  onPresetChange,
  customStartDate,
  customEndDate,
  onCustomDatesChange,
  canSeeFinancials,
  currency,
  onExportCsv,
  onExportPdf,
  onOpenSelfie,
  onOpenResolveFlag,
}: {
  records: EnrichedHistoryItem[]
  isLoading: boolean
  preset: AttendanceHistoryPreset
  onPresetChange: (preset: AttendanceHistoryPreset) => void
  customStartDate: string
  customEndDate: string
  onCustomDatesChange: (start: string, end: string) => void
  canSeeFinancials: boolean
  currency: ProjectCurrency
  onExportCsv: () => void
  onExportPdf: () => void
  onOpenSelfie: (src: string, caption: string) => void
  onOpenResolveFlag: (item: EnrichedHistoryItem) => void
}) {
  const [viewMode, setViewMode] = useState<AttendanceViewMode>('shoot_day')
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null)
  const [collapsedDays, setCollapsedDays] = useState<Record<string, boolean>>({})
  const [expandedCrewId, setExpandedCrewId] = useState<string | null>(null)

  const rollup = useMemo(() => {
    const daySet = new Set(records.map((r) => r.dateKey))
    const totalOtMin = records.reduce((sum, r) => sum + (r.otMinutes ?? 0), 0)
    const totalPayout = records.reduce((sum, r) => sum + r.estimatedTotalPay, 0)
    const flaggedCount = records.filter((r) => r.verificationState !== 'Verified').length

    return {
      shootDays: daySet.size,
      shifts: records.length,
      otHours: (totalOtMin / 60).toFixed(1),
      totalPayout,
      flaggedCount,
    }
  }, [records])

  const groupedByDay = useMemo(() => {
    const map = new Map<string, EnrichedHistoryItem[]>()
    for (const r of records) {
      const list = map.get(r.dateKey) ?? []
      list.push(r)
      map.set(r.dateKey, list)
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]))
  }, [records])

  const groupedByCrew = useMemo(() => {
    const map = new Map<
      string,
      {
        userId: string
        name: string
        role: string
        department: string
        shifts: EnrichedHistoryItem[]
        regularHours: number
        otHours: number
        verifiedCount: number
        flaggedCount: number
        totalPayout: number
      }
    >()

    for (const r of records) {
      const key = r.userId ?? r.name ?? r.id
      const existing = map.get(key) ?? {
        userId: key,
        name: r.name ?? 'Crew Member',
        role: r.role ?? 'Crew',
        department: r.department ?? 'Production',
        shifts: [],
        regularHours: 0,
        otHours: 0,
        verifiedCount: 0,
        flaggedCount: 0,
        totalPayout: 0,
      }
      existing.shifts.push(r)
      const regMin = Math.max(0, r.durationMinutes - r.otMinutes)
      existing.regularHours += regMin / 60
      existing.otHours += r.otMinutes / 60
      if (r.verificationState === 'Verified') existing.verifiedCount += 1
      else existing.flaggedCount += 1
      existing.totalPayout += r.estimatedTotalPay
      map.set(key, existing)
    }

    return Array.from(map.values()).sort((a, b) => b.totalPayout - a.totalPayout)
  }, [records])

  const musterData = useMemo(() => {
    const dates = Array.from(new Set(records.map((r) => r.dateKey))).sort()
    const cellMap = new Map<string, EnrichedHistoryItem>()
    for (const r of records) {
      const uid = r.userId ?? r.name ?? r.id
      cellMap.set(`${uid}:${r.dateKey}`, r)
    }
    return { dates, cellMap }
  }, [records])

  return (
    <div className="space-y-4">
      {/* Single Aligned Toolbar Row (Glow-Free Segmented Controls + View Switcher + Exports) */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Date Range Segmented Control */}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'last_5_days', label: 'Last 5d' },
                { id: 'last_30_days', label: '30d' },
                { id: 'last_2_months', label: '2m' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onPresetChange(opt.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  preset === opt.id
                    ? 'border border-brand-500/45 bg-brand-500/15 text-brand-400'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* 3-Mode View Switcher */}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'shoot_day', label: 'By Shoot Day' },
                { id: 'crew_member', label: 'By Crew Member' },
                { id: 'muster_grid', label: 'Muster Grid' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setViewMode(mode.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  viewMode === mode.id
                    ? 'bg-brand-500 text-brand-fg'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onExportCsv} className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-[12px]')}>
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button type="button" onClick={onExportPdf} className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-[12px]')}>
            <Download className="h-3.5 w-3.5" />
            Export PDF
          </button>
        </div>
      </div>

      {preset === 'custom' ? (
        <div className="grid max-w-md grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-neutral-400">
              Start Date
            </label>
            <input
              type="date"
              value={customStartDate}
              onChange={(e) => onCustomDatesChange(e.target.value, customEndDate)}
              className={FORM_INPUT_CLASS}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-500 dark:text-neutral-400">
              End Date
            </label>
            <input
              type="date"
              value={customEndDate}
              onChange={(e) => onCustomDatesChange(customStartDate, e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </div>
        </div>
      ) : null}

      {/* Live Range Roll-Up Strip */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-y border-zinc-200/70 py-2.5 text-[12.5px] tabular-nums dark:border-white/[0.08]">
        <span>
          <strong className="font-semibold text-zinc-900 dark:text-neutral-100">{rollup.shootDays}</strong>{' '}
          <span className="text-zinc-500 dark:text-neutral-400">Shoot Days</span>
        </span>
        <span>
          <strong className="font-semibold text-zinc-900 dark:text-neutral-100">{rollup.shifts}</strong>{' '}
          <span className="text-zinc-500 dark:text-neutral-400">Shifts</span>
        </span>
        <span>
          <strong className="font-semibold text-brand-500">{rollup.otHours} OT hrs</strong>
        </span>
        {canSeeFinancials ? (
          <span>
            <strong className="font-semibold text-zinc-900 dark:text-neutral-100">
              {formatCurrency(rollup.totalPayout, currency)}
            </strong>{' '}
            <span className="text-zinc-500 dark:text-neutral-400">Est. Payout</span>
          </span>
        ) : null}
        {rollup.flaggedCount > 0 ? (
          <span className="text-warn">
            <strong>{rollup.flaggedCount}</strong> Flagged
          </span>
        ) : (
          <span className="text-emerald-700 dark:text-emerald-400">0 Flagged</span>
        )}
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-[13px] text-zinc-500 dark:text-neutral-400">
          Loading attendance ledger...
        </div>
      ) : records.length === 0 ? (
        <EmptyCanvasBlock
          icon={Clock}
          title="No attendance logs in this range"
          description="Widen the date range above or switch presets to view historical crew shifts."
        />
      ) : viewMode === 'shoot_day' ? (
        <div className="space-y-4">
          {groupedByDay.map(([dateKey, dayItems]) => {
            const isCollapsed = Boolean(collapsedDays[dateKey])
            const dayOtHrs = (dayItems.reduce((s, r) => s + r.otMinutes, 0) / 60).toFixed(1)
            const dayFlagged = dayItems.filter((r) => r.verificationState !== 'Verified').length
            return (
              <div key={dateKey} className="space-y-1">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedDays((prev) => ({ ...prev, [dateKey]: !prev[dateKey] }))
                  }
                  className="flex w-full items-center justify-between border-b border-zinc-200/80 py-2 text-left dark:border-white/[0.08]"
                >
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    {isCollapsed ? (
                      <ChevronRight className="h-4 w-4 text-zinc-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-zinc-400" />
                    )}
                    <span className="font-semibold text-zinc-900 dark:text-neutral-100">
                      {formatDate(dateKey)}
                    </span>
                    <span className="tabular-nums text-zinc-500 dark:text-neutral-400">
                      · {dayItems.length} crew · {dayOtHrs} OT hrs
                    </span>
                    {dayFlagged > 0 ? (
                      <span className="text-[12px] font-medium text-warn">
                        · {dayFlagged} flagged
                      </span>
                    ) : null}
                  </div>
                </button>

                {!isCollapsed ? (
                  <>
                    {/* Mobile 2-line stacked hairline items */}
                    <div className="divide-y divide-zinc-200/60 dark:divide-white/[0.06] md:hidden">
                      {dayItems.map((item) => {
                        const isOpen = expandedRowId === item.id
                        return (
                          <div key={item.id} className="py-2.5">
                            <button
                              type="button"
                              onClick={() => setExpandedRowId(isOpen ? null : item.id)}
                              className="flex w-full items-start justify-between gap-3 text-left"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[13px] font-medium text-zinc-900 dark:text-neutral-100">
                                    {item.name ?? 'Crew Member'}
                                  </span>
                                  <VerificationPill state={item.verificationState} anomalies={item.anomalies} />
                                </div>
                                <p className="mt-0.5 text-[12px] tabular-nums text-zinc-500 dark:text-neutral-400">
                                  {item.checkInTime ? formatTime(item.checkInTime) : '—'} →{' '}
                                  {item.checkOutTime ? formatTime(item.checkOutTime) : 'Open'} ·{' '}
                                  {(item.durationMinutes / 60).toFixed(1)}h
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                {canSeeFinancials ? (
                                  <p className="text-[13px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                                    {formatCurrency(item.estimatedTotalPay, currency)}
                                  </p>
                                ) : null}
                                <ShiftOtMicroBar
                                  durationMinutes={item.durationMinutes}
                                  otMinutes={item.otMinutes}
                                  isOpen={item.state === 'checked_in'}
                                />
                              </div>
                            </button>
                            {isOpen ? (
                              <div className={cn(CANVAS_SUBROW, 'mt-2')}>
                                <ShiftProofSubrow
                                  item={item}
                                  canSeeFinancials={canSeeFinancials}
                                  currency={currency}
                                  onOpenSelfie={onOpenSelfie}
                                  onResolveFlag={onOpenResolveFlag}
                                />
                              </div>
                            ) : null}
                          </div>
                        )
                      })}
                    </div>

                    {/* Desktop 5-col ledger */}
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className={CANVAS_THEAD_ROW}>
                            <th className={CANVAS_TH}>Crew Member</th>
                            <th className={CANVAS_TH}>In → Out</th>
                            <th className={CANVAS_TH}>Shift & OT Bar</th>
                            <th className={CANVAS_TH}>Verification</th>
                            <th className={cn(CANVAS_TH, 'text-right')}>
                              {canSeeFinancials ? 'Est. Payout' : 'Status'}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {dayItems.map((item) => {
                            const isOpen = expandedRowId === item.id
                            return (
                              <Fragment key={item.id}>
                                <tr
                                  onClick={() => setExpandedRowId(isOpen ? null : item.id)}
                                  className={cn(CANVAS_ROW, 'cursor-pointer')}
                                >
                                  <td className="px-3 py-3">
                                    <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                                      {item.name ?? 'Crew Member'}
                                    </p>
                                    <p className="text-[12px] text-zinc-500 dark:text-neutral-400">
                                      {item.role ?? 'Crew'} · {item.department ?? 'Production'}
                                    </p>
                                  </td>
                                  <td className="px-3 py-3 text-[13px] tabular-nums text-zinc-700 dark:text-neutral-300">
                                    {item.checkInTime ? formatTime(item.checkInTime) : '—'} →{' '}
                                    {item.checkOutTime ? formatTime(item.checkOutTime) : 'Working'}
                                  </td>
                                  <td className="px-3 py-3">
                                    <div className="flex items-center gap-2.5">
                                      <ShiftOtMicroBar
                                        durationMinutes={item.durationMinutes}
                                        otMinutes={item.otMinutes}
                                        isOpen={item.state === 'checked_in'}
                                      />
                                      <span className="text-[12.5px] tabular-nums text-zinc-800 dark:text-neutral-200">
                                        {(item.durationMinutes / 60).toFixed(1)}h
                                        {item.otMinutes > 0 ? (
                                          <span className="ml-1 text-brand-500">+{(item.otMinutes / 60).toFixed(1)}h</span>
                                        ) : null}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="px-3 py-3">
                                    <VerificationPill state={item.verificationState} anomalies={item.anomalies} />
                                  </td>
                                  <td className="px-3 py-3 text-right text-[13.5px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                                    {canSeeFinancials
                                      ? formatCurrency(item.estimatedTotalPay, currency)
                                      : item.shiftStatus}
                                  </td>
                                </tr>
                                {isOpen ? (
                                  <tr className={CANVAS_SUBROW}>
                                    <td colSpan={5} className="p-0">
                                      <ShiftProofSubrow
                                        item={item}
                                        canSeeFinancials={canSeeFinancials}
                                        currency={currency}
                                        onOpenSelfie={onOpenSelfie}
                                        onResolveFlag={onOpenResolveFlag}
                                      />
                                    </td>
                                  </tr>
                                ) : null}
                              </Fragment>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : viewMode === 'crew_member' ? (
        <BoundedCanvasRegion>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={CANVAS_THEAD_ROW}>
                <th className={CANVAS_TH}>Crew Member</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Days</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Reg + OT Hours</th>
                <th className={CANVAS_TH}>Compliance</th>
                <th className={cn(CANVAS_TH, 'text-right')}>
                  {canSeeFinancials ? 'Total Est. Payout' : 'Shifts'}
                </th>
              </tr>
            </thead>
            <tbody>
              {groupedByCrew.map((person) => {
                const isOpen = expandedCrewId === person.userId
                return (
                  <Fragment key={person.userId}>
                    <tr
                      onClick={() => setExpandedCrewId(isOpen ? null : person.userId)}
                      className={cn(CANVAS_ROW, 'cursor-pointer')}
                    >
                      <td className="px-3 py-3.5">
                        <div className="flex items-center gap-2">
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                          )}
                          <div>
                            <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                              {person.name}
                            </p>
                            <p className="text-[12px] text-zinc-500 dark:text-neutral-400">
                              {person.role} · {person.department}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-right text-[13px] tabular-nums text-zinc-800 dark:text-neutral-200">
                        {person.shifts.length}
                      </td>
                      <td className="px-3 py-3.5 text-right text-[13px] tabular-nums text-zinc-700 dark:text-neutral-300">
                        {person.regularHours.toFixed(1)}h{' '}
                        {person.otHours > 0 ? (
                          <span className="text-brand-500">+ {person.otHours.toFixed(1)}h OT</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-3.5 text-[12.5px] tabular-nums">
                        <span className="text-emerald-700 dark:text-emerald-400">{person.verifiedCount} ok</span>
                        {person.flaggedCount > 0 ? (
                          <span className="ml-2 text-warn">· {person.flaggedCount} flagged</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-3.5 text-right text-[13.5px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                        {canSeeFinancials
                          ? formatCurrency(person.totalPayout, currency)
                          : `${person.shifts.length} shifts`}
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr className={CANVAS_SUBROW}>
                        <td colSpan={5} className="px-4 py-2">
                          <div className="divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
                            {person.shifts.map((shift) => (
                              <div
                                key={shift.id}
                                className="flex flex-wrap items-center justify-between gap-2 py-2 text-[12.5px]"
                              >
                                <div className="flex items-center gap-2.5">
                                  <span className="font-medium text-zinc-800 dark:text-neutral-200">
                                    {formatDate(shift.dateKey)}
                                  </span>
                                  <span className="tabular-nums text-zinc-500 dark:text-neutral-400">
                                    {shift.checkInTime ? formatTime(shift.checkInTime) : '—'} →{' '}
                                    {shift.checkOutTime ? formatTime(shift.checkOutTime) : 'Working'}
                                  </span>
                                  <VerificationPill state={shift.verificationState} anomalies={shift.anomalies} />
                                </div>
                                <div className="flex items-center gap-3">
                                  {shift.verificationState !== 'Verified' ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        onOpenResolveFlag(shift)
                                      }}
                                      className="text-[11.5px] font-medium text-warn hover:underline"
                                    >
                                      Resolve
                                    </button>
                                  ) : null}
                                  {canSeeFinancials ? (
                                    <span className="font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
                                      {formatCurrency(shift.estimatedTotalPay, currency)}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            ))}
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
      ) : (
        /* Muster Grid Matrix */
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-4 text-[11.5px] text-zinc-500 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-zinc-400 dark:bg-neutral-500" />
              Present
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-brand-500" />
              Overtime
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-red-500" />
              Flagged / Offline
            </span>
            <span>· Absent (—)</span>
          </div>

          <BoundedCanvasRegion>
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={cn(CANVAS_TH, 'sticky left-0 z-20 min-w-[160px] bg-zinc-50 dark:bg-[#0b0b0d]')}>
                    Crew Member
                  </th>
                  {musterData.dates.map((dateKey) => (
                    <th key={dateKey} className={cn(CANVAS_TH, 'whitespace-nowrap text-center')}>
                      {dateKey.slice(5)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groupedByCrew.map((person) => (
                  <tr key={person.userId} className={CANVAS_ROW}>
                    <td className="sticky left-0 z-10 border-r border-zinc-200/60 bg-white px-3 py-2.5 dark:border-white/[0.06] dark:bg-[#09090b]">
                      <p className="truncate text-[13px] font-medium text-zinc-900 dark:text-neutral-100">
                        {person.name}
                      </p>
                      <p className="truncate text-[11px] text-zinc-500 dark:text-neutral-400">
                        {person.role}
                      </p>
                    </td>
                    {musterData.dates.map((dateKey) => {
                      const cell = musterData.cellMap.get(`${person.userId}:${dateKey}`)
                      if (!cell) {
                        return (
                          <td
                            key={dateKey}
                            className="px-2.5 py-2.5 text-center text-[12px] text-zinc-400 dark:text-neutral-600"
                          >
                            —
                          </td>
                        )
                      }

                      const tooltip = `${cell.checkInTime ? formatTime(cell.checkInTime) : '—'} – ${
                        cell.checkOutTime ? formatTime(cell.checkOutTime) : 'Open'
                      } · ${(cell.durationMinutes / 60).toFixed(1)}h (${
                        cell.otMinutes > 0 ? `+${(cell.otMinutes / 60).toFixed(1)}h OT` : 'No OT'
                      })`

                      const dotColor =
                        cell.verificationState !== 'Verified'
                          ? 'bg-red-500'
                          : cell.otMinutes > 0
                            ? 'bg-brand-500'
                            : 'bg-zinc-400 dark:bg-neutral-500'

                      return (
                        <td key={dateKey} className="px-2.5 py-2.5 text-center">
                          <button
                            type="button"
                            title={tooltip}
                            onClick={() => {
                              if (cell.verificationState !== 'Verified') {
                                onOpenResolveFlag(cell)
                              } else if (cell.selfieDataUrl) {
                                onOpenSelfie(cell.selfieDataUrl, `${person.name} · ${formatDate(dateKey)}`)
                              }
                            }}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
                          >
                            <span className={cn('h-2.5 w-2.5 rounded-full', dotColor)} />
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </BoundedCanvasRegion>
        </div>
      )}
    </div>
  )
}
