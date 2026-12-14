import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Check,
  Copy,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { AppModal } from '@/components/shared/AppModal'
import {
  BoundedCanvasRegion,
  CANVAS_ROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
} from '@/components/shared/DepartmentCanvas'
import { ImageLightboxModal, type LightboxItem } from '@/components/shared/ImageLightboxModal'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import {
  projectsService,
  type ScheduleShiftPreview,
} from '@/services/projects.service'
import type {
  ActorAlert,
  ActorCallSheetAssignment,
  ActorCallSheetGroup,
  ActorLook,
  ActorPayment,
  ActorPaymentStatus,
  JuniorArtistLog,
} from '@/modules/actors/types'
import type { ProjectCurrency } from '@/types'
import { cn, formatCurrency, formatDate } from '@/utils'

export type ActorsTabId = 'call-sheets' | 'juniors' | 'payments' | 'looks' | 'alerts'

function describeAssignment(assignment: ActorCallSheetAssignment) {
  if (assignment.assignmentType === 'crew') {
    return [assignment.crewName, assignment.department, assignment.designation]
      .filter(Boolean)
      .join(' · ')
  }
  return [assignment.actorName, assignment.characterName].filter(Boolean).join(' · ')
}

function isDateWithinProject(date: string, startDate?: string, endDate?: string) {
  if (!date) return false
  if (startDate && date < startDate) return false
  if (endDate && date > endDate) return false
  return true
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // fall through to textarea fallback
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
    const copied = document.execCommand('copy')
    textarea.remove()
    return copied
  } catch {
    return false
  }
}

function buildWhatsAppCallSheetText(projectName: string, group: ActorCallSheetGroup): string {
  const lines: string[] = [
    `*CALL SHEET — ${projectName}*`,
    `📅 *Date:* ${formatDate(group.shootDate)}`,
    '',
  ]

  for (const entry of group.entries) {
    const timeRange = `${entry.timeIn ?? entry.callTime} – ${entry.timeOut ?? entry.callTime}`
    lines.push(`📍 *Location:* ${entry.location}`)
    lines.push(`🕒 *Shift:* ${timeRange}`)

    const assignments = entry.assignments?.length
      ? entry.assignments
      : [{ assignmentType: 'actor' as const, actorName: entry.actorName, characterName: entry.characterName }]

    for (const assignment of assignments) {
      if (assignment.assignmentType === 'crew') {
        const meta = [assignment.department, assignment.designation].filter(Boolean).join(' / ')
        lines.push(`• ${assignment.crewName ?? 'Crew'}${meta ? ` (${meta})` : ''}`)
      } else {
        lines.push(
          `• ${assignment.actorName ?? 'Cast'}${assignment.characterName ? ` as *${assignment.characterName}*` : ''}`,
        )
      }
    }

    if (entry.notes) {
      lines.push(`📝 _Notes:_ ${entry.notes}`)
    }
    lines.push('')
  }

  return lines.join('\n').trim()
}

function ToolbarSearch({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string
  onChange: (next: string) => void
  placeholder: string
  className?: string
}) {
  return (
    <div className={cn('relative w-full sm:w-64', className)}>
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
        className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-8 pr-8 text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:border-orange-500 focus:outline-none dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-neutral-100 dark:placeholder:text-neutral-500"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 transition-colors hover:text-zinc-700 dark:text-neutral-500 dark:hover:text-neutral-200"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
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
  icon: typeof CalendarDays
  title: string
  description: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/[0.04] dark:text-neutral-400">
        <Icon className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
      </div>
      <p className="mt-3 text-[14px] font-medium text-zinc-900 dark:text-neutral-100">{title}</p>
      <p className="mt-1 max-w-md text-[12.5px] text-zinc-500 dark:text-neutral-400">{description}</p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12.5px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          {actionLabel}
        </button>
      ) : null}
    </div>
  )
}

export function ActorsCallSheetsTab({
  projectId,
  projectName,
  groups,
  projectStartDate,
  projectEndDate,
  canManageActors,
  onCreateCallSheet,
  onShiftApplied,
}: {
  projectId?: string
  projectName: string
  groups: ActorCallSheetGroup[]
  projectStartDate?: string
  projectEndDate?: string
  canManageActors: boolean
  onCreateCallSheet: () => void
  onShiftApplied?: () => void
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [copiedDate, setCopiedDate] = useState<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  const [shiftModalOpen, setShiftModalOpen] = useState(false)
  const [shiftDaysInput, setShiftDaysInput] = useState('1')
  const [shiftFromDate, setShiftFromDate] = useState('')
  const [shiftPreview, setShiftPreview] = useState<ScheduleShiftPreview | null>(null)
  const [isPreviewingShift, setIsPreviewingShift] = useState(false)
  const [isApplyingShift, setIsApplyingShift] = useState(false)
  const [shiftError, setShiftError] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  async function handlePreviewShift() {
    if (!projectId || isPreviewingShift) return
    const delta = Number(shiftDaysInput)
    if (!Number.isInteger(delta) || delta === 0) {
      setShiftError('Enter a non-zero integer number of days (e.g. +1 or -1).')
      return
    }
    setShiftError(null)
    setIsPreviewingShift(true)
    try {
      const preview = await projectsService.previewScheduleShift(projectId, {
        daysDelta: delta,
        fromDate: shiftFromDate || undefined,
      })
      setShiftPreview(preview)
    } catch (error) {
      const msg = resolveErrorMessage(error, 'Could not preview schedule shift.')
      setShiftError(msg)
    } finally {
      setIsPreviewingShift(false)
    }
  }

  async function handleApplyShift() {
    if (!projectId || !shiftPreview || isApplyingShift) return
    setShiftError(null)
    setIsApplyingShift(true)
    try {
      const result = await projectsService.applyScheduleShift(projectId, {
        daysDelta: shiftPreview.daysDelta,
        fromDate: shiftPreview.fromDate ?? undefined,
      })
      const total =
        result.applied.callSheets +
        result.applied.hotelAllocations +
        result.applied.foodForecasts
      showSuccess(
        `Shifted ${total} schedule record${total === 1 ? '' : 's'} across Call Sheets, Hotels & F&B.`,
      )
      setShiftModalOpen(false)
      setShiftPreview(null)
      onShiftApplied?.()
    } catch (error) {
      const msg = resolveErrorMessage(error, 'Could not apply schedule shift.')
      setShiftError(msg)
      showError(msg)
    } finally {
      setIsApplyingShift(false)
    }
  }

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return groups
    return groups.filter(
      (group) =>
        group.shootDate.toLowerCase().includes(q) ||
        formatDate(group.shootDate).toLowerCase().includes(q) ||
        group.entries.some(
          (entry) =>
            entry.location.toLowerCase().includes(q) ||
            entry.actorName.toLowerCase().includes(q) ||
            (entry.characterName ?? '').toLowerCase().includes(q) ||
            (entry.notes ?? '').toLowerCase().includes(q) ||
            entry.assignments?.some((a) => describeAssignment(a).toLowerCase().includes(q)),
        ),
    )
  }, [groups, searchQuery])

  async function handleCopyWhatsApp(group: ActorCallSheetGroup) {
    const formatted = buildWhatsAppCallSheetText(projectName, group)
    const ok = await copyTextSafe(formatted)
    if (!ok) return
    setCopiedDate(group.shootDate)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedDate(null)
    }, 2000)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToolbarSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search shoot date, location, actor..."
          />
          <span
            title="Today's published call sheet location automatically updates Crew GPS check-in geofences."
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-muted)]"
          >
            <MapPin className="h-3.5 w-3.5 text-[color:var(--app-accent-soft-text)]" aria-hidden="true" />
            <span>Syncs Crew Geofence</span>
          </span>
        </div>

        {canManageActors ? (
          <div className="flex flex-wrap items-center gap-2">
            {projectId ? (
              <button
                type="button"
                onClick={() => {
                  setShiftError(null)
                  setShiftPreview(null)
                  setShiftModalOpen(true)
                }}
                className={FORM_BTN_SECONDARY}
              >
                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Shift Shoot Dates</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={onCreateCallSheet}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-orange-500 px-3.5 text-[13px] font-medium text-black transition-colors hover:bg-orange-400"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              Create Call Sheet
            </button>
          </div>
        ) : null}
      </div>

      <AppModal
        open={shiftModalOpen}
        onClose={() => setShiftModalOpen(false)}
        isSubmitting={isApplyingShift}
        maxWidthClassName="max-w-xl"
        title="Schedule Shift Cascade"
        subtitle="Preview and atomically shift shoot dates across Call Sheets, Hotels, and Food Forecasts."
        footer={
          <>
            <button
              type="button"
              disabled={isApplyingShift}
              onClick={() => setShiftModalOpen(false)}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            {!shiftPreview ? (
              <button
                type="button"
                disabled={isPreviewingShift}
                onClick={() => void handlePreviewShift()}
                className={FORM_BTN_PRIMARY}
              >
                {isPreviewingShift ? 'Calculating Impact...' : 'Preview Impact'}
              </button>
            ) : (
              <button
                type="button"
                disabled={isApplyingShift}
                onClick={() => void handleApplyShift()}
                className={FORM_BTN_PRIMARY}
              >
                {isApplyingShift ? 'Shifting Dates...' : `Apply (${shiftPreview.daysDelta > 0 ? `+${shiftPreview.daysDelta}` : shiftPreview.daysDelta}d)`}
              </button>
            )}
          </>
        }
      >
        <div className="space-y-4">
          {shiftError ? (
            <div className="border-l-2 border-red-500 bg-red-500/[0.08] px-3 py-2 text-[12.5px] text-red-600 dark:text-red-300">
              {shiftError}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                Days Offset (+/-) *
              </label>
              <input
                type="number"
                value={shiftDaysInput}
                onChange={e => {
                  setShiftDaysInput(e.target.value)
                  setShiftPreview(null)
                }}
                placeholder="e.g. 1 or -2"
                className={FORM_INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                From Date Onward (Optional)
              </label>
              <input
                type="date"
                value={shiftFromDate}
                onChange={e => {
                  setShiftFromDate(e.target.value)
                  setShiftPreview(null)
                }}
                className={FORM_INPUT_CLASS}
              />
            </div>
          </div>

          {shiftPreview ? (
            <div className="space-y-3 border-t border-[color:var(--app-hairline)] pt-3">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-lg border border-[color:var(--app-hairline)] bg-[color:var(--app-surface-recessed)] p-2.5">
                  <p className="text-lg font-semibold tabular-nums text-[color:var(--app-text)]">
                    {shiftPreview.counts.callSheets}
                  </p>
                  <p className="text-[11px] uppercase tracking-wider text-[color:var(--app-muted)]">Call Sheets</p>
                </div>
                <div className="rounded-lg border border-[color:var(--app-hairline)] bg-[color:var(--app-surface-recessed)] p-2.5">
                  <p className="text-lg font-semibold tabular-nums text-[color:var(--app-text)]">
                    {shiftPreview.counts.hotelAllocations}
                  </p>
                  <p className="text-[11px] uppercase tracking-wider text-[color:var(--app-muted)]">Hotel Stays</p>
                </div>
                <div className="rounded-lg border border-[color:var(--app-hairline)] bg-[color:var(--app-surface-recessed)] p-2.5">
                  <p className="text-lg font-semibold tabular-nums text-[color:var(--app-text)]">
                    {shiftPreview.counts.foodForecasts}
                  </p>
                  <p className="text-[11px] uppercase tracking-wider text-[color:var(--app-muted)]">Food Forecasts</p>
                </div>
              </div>

              {shiftPreview.permissionCollisions.length > 0 ? (
                <div className="border-l-2 border-amber-500/80 bg-amber-500/[0.08] px-3.5 py-2.5 text-[12.5px] text-amber-700 dark:text-amber-300">
                  <p className="font-semibold">
                    {shiftPreview.permissionCollisions.length} Location Permit Collision{shiftPreview.permissionCollisions.length === 1 ? '' : 's'}
                  </p>
                  <ul className="mt-1 space-y-1 text-[12px]">
                    {shiftPreview.permissionCollisions.map(col => (
                      <li key={`${col.callSheetId}-${col.permissionLabel}`}>
                        {col.locationName}: {col.permissionLabel} expires {col.expiryDate ?? 'N/A'} (moved shoot: {col.newDate})
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="border-l-2 border-emerald-500/70 bg-emerald-500/[0.06] px-3 py-2 text-[12px] text-emerald-700 dark:text-emerald-300">
                  No location permission conflicts detected for shifted shoot dates.
                </div>
              )}
            </div>
          ) : null}
        </div>
      </AppModal>

      {groups.length === 0 ? (
        <EmptyCanvasState
          icon={CalendarDays}
          title="No call sheets yet"
          description="Create daily actor and crew call sheets grouped cleanly by shoot date."
          actionLabel={canManageActors ? 'Create Call Sheet' : undefined}
          onAction={canManageActors ? onCreateCallSheet : undefined}
        />
      ) : filteredGroups.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No call sheets match your search.
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {filteredGroups.map((group, groupIndex) => {
            const totalAssignees = group.entries.reduce(
              (sum, entry) => sum + Math.max(entry.assignments?.length ?? 0, 1),
              0,
            )
            const outOfTimeline = !isDateWithinProject(
              group.shootDate,
              projectStartDate,
              projectEndDate,
            )
            const isCopied = copiedDate === group.shootDate

            return (
              <div key={group.shootDate} className="space-y-3">
                {groupIndex > 0 ? <TaperedDivider /> : null}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-[15px] font-semibold text-zinc-900 dark:text-neutral-100">
                      {formatDate(group.shootDate)}
                    </h3>
                    <span className="text-[12px] tabular-nums text-zinc-500 dark:text-neutral-400">
                      {totalAssignees} {totalAssignees === 1 ? 'assignee' : 'assignees'}
                    </span>
                    {outOfTimeline ? (
                      <StatusBadge variant="warning" label="Outside Project Dates" />
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyWhatsApp(group)}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-medium transition-colors',
                      isCopied
                        ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-500 dark:text-emerald-400'
                        : 'border-zinc-200 text-zinc-700 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]',
                    )}
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                        <span>Copied ✓</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>Copy WhatsApp Call Sheet</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left">
                    <thead>
                      <tr className={CANVAS_THEAD_ROW}>
                        <th className={CANVAS_TH}>Actor &amp; Role</th>
                        <th className={CANVAS_TH}>Character / Dept</th>
                        <th className={CANVAS_TH}>Location &amp; Shift</th>
                        <th className={CANVAS_TH}>Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.entries.map((entry) => {
                        const assignees =
                          entry.assignments?.length
                            ? entry.assignments
                            : [
                                {
                                  assignmentType: 'actor' as const,
                                  actorName: entry.actorName,
                                  characterName: entry.characterName,
                                },
                              ]
                        const shiftText = `${entry.timeIn ?? entry.callTime} – ${entry.timeOut ?? entry.callTime}`

                        return assignees.map((assignment, idx) => (
                          <tr
                            key={`${entry.id}-${idx}-${describeAssignment(assignment)}`}
                            className={CANVAS_ROW}
                          >
                            <td className="px-3 py-3.5 align-middle">
                              <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                                {assignment.assignmentType === 'crew'
                                  ? assignment.crewName ?? 'Crew Member'
                                  : assignment.actorName ?? entry.actorName ?? 'Unassigned'}
                              </p>
                              <p className="mt-0.5 text-[11.5px] uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                                {assignment.assignmentType === 'crew' ? 'Crew' : 'Cast'}
                              </p>
                            </td>
                            <td className="px-3 py-3.5 align-middle text-[13px] text-zinc-700 dark:text-neutral-300">
                              {assignment.assignmentType === 'crew'
                                ? [assignment.department, assignment.designation]
                                    .filter(Boolean)
                                    .join(' · ') || '—'
                                : assignment.characterName ?? entry.characterName ?? '—'}
                            </td>
                            <td className="px-3 py-3.5 align-middle">
                              <p className="text-[13px] text-zinc-800 dark:text-neutral-200">
                                {entry.location}
                              </p>
                              <p className="mt-0.5 text-[12px] tabular-nums text-zinc-500 dark:text-neutral-400">
                                {shiftText}
                              </p>
                            </td>
                            <td className="px-3 py-3.5 align-middle text-[12.5px] text-zinc-600 dark:text-neutral-300">
                              {entry.notes?.trim() || '—'}
                            </td>
                          </tr>
                        ))
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function ActorsJuniorsTab({
  logs,
  currency,
  canManageActors,
  isDeleting,
  onLogJuniorSupply,
  onDeleteLog,
}: {
  logs: JuniorArtistLog[]
  currency: ProjectCurrency
  canManageActors: boolean
  isDeleting: boolean
  onLogJuniorSupply: () => void
  onDeleteLog: (log: JuniorArtistLog) => void
}) {
  const [searchQuery, setSearchQuery] = useState('')

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return logs
    return logs.filter(
      (log) =>
        log.agentName.toLowerCase().includes(q) ||
        log.shootDate.toLowerCase().includes(q) ||
        formatDate(log.shootDate).toLowerCase().includes(q),
    )
  }, [logs, searchQuery])

  const summary = useMemo(() => {
    return filteredLogs.reduce(
      (acc, log) => ({
        artists: acc.artists + Number(log.numberOfArtists || 0),
        totalCost: acc.totalCost + Number(log.totalCost || 0),
      }),
      { artists: 0, totalCost: 0 },
    )
  }, [filteredLogs])

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <ToolbarSearch
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search agent or shoot date..."
        />

        {canManageActors ? (
          <button
            type="button"
            onClick={onLogJuniorSupply}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Log Junior Supply
          </button>
        ) : null}
      </div>

      {logs.length === 0 ? (
        <EmptyCanvasState
          icon={Users}
          title="No junior artist logs yet"
          description="Daily crowd supply counts, agent rates, and total spend will appear here."
          actionLabel={canManageActors ? 'Log Junior Supply' : undefined}
          onAction={canManageActors ? onLogJuniorSupply : undefined}
        />
      ) : filteredLogs.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No junior supply logs match your search.
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Clear search
          </button>
        </div>
      ) : (
        <>
          <BoundedCanvasRegion>
            <table className="w-full min-w-[680px] border-collapse text-left">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={CANVAS_TH}>Shoot Date</th>
                  <th className={CANVAS_TH}>Agent</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Artists</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Rate / Artist</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Total Cost</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((log) => (
                  <tr key={log.id} className={CANVAS_ROW}>
                    <td className="px-3 py-3.5 align-middle text-[13px] tabular-nums text-zinc-700 dark:text-neutral-300">
                      {formatDate(log.shootDate)}
                    </td>
                    <td className="px-3 py-3.5 align-middle text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                      {log.agentName}
                    </td>
                    <td className="px-3 py-3.5 text-right align-middle text-[13px] font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
                      {log.numberOfArtists}
                    </td>
                    <td className="px-3 py-3.5 text-right align-middle text-[13px] tabular-nums text-zinc-600 dark:text-neutral-300">
                      {formatCurrency(log.ratePerArtist, currency)}
                    </td>
                    <td className="px-3 py-3.5 text-right align-middle text-[13.5px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                      {formatCurrency(log.totalCost, currency)}
                    </td>
                    <td className="px-3 py-3.5 text-right align-middle">
                      {canManageActors ? (
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => onDeleteLog(log)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-transparent px-2.5 text-[12px] font-medium text-zinc-400 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          Remove
                        </button>
                      ) : (
                        <span className="text-[12px] text-zinc-400 dark:text-neutral-500">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </BoundedCanvasRegion>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200/80 px-3 pt-3 text-[12.5px] tabular-nums dark:border-white/[0.08]">
            <span className="text-zinc-500 dark:text-neutral-400">
              {filteredLogs.length} supply {filteredLogs.length === 1 ? 'entry' : 'entries'}
            </span>
            <div className="flex flex-wrap items-center gap-5">
              <span className="text-zinc-600 dark:text-neutral-300">
                Total Artists:{' '}
                <strong className="font-semibold text-zinc-900 dark:text-neutral-100">
                  {summary.artists}
                </strong>
              </span>
              <span className="text-zinc-600 dark:text-neutral-300">
                Total Spend:{' '}
                <strong className="font-semibold text-zinc-900 dark:text-neutral-100">
                  {formatCurrency(summary.totalCost, currency)}
                </strong>
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export function ActorsPaymentsTab({
  payments,
  currency,
  canManageActors,
  togglingPaymentId,
  initialFilter = 'all',
  onAddPayment,
  onToggleStatus,
}: {
  payments: ActorPayment[]
  currency: ProjectCurrency
  canManageActors: boolean
  togglingPaymentId: string | null
  initialFilter?: 'all' | 'pending' | 'paid' | 'batta' | 'remuneration'
  onAddPayment: () => void
  onToggleStatus: (payment: ActorPayment, nextStatus: ActorPaymentStatus) => void
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'pending' | 'paid' | 'batta' | 'remuneration'>(
    initialFilter,
  )

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return payments.filter((p) => {
      if (filter === 'pending' && p.status !== 'pending') return false
      if (filter === 'paid' && p.status !== 'paid') return false
      if (filter === 'batta' && p.paymentType !== 'batta') return false
      if (filter === 'remuneration' && p.paymentType !== 'remuneration') return false
      if (!q) return true
      return p.actorName.toLowerCase().includes(q) || p.paymentType.toLowerCase().includes(q)
    })
  }, [filter, payments, searchQuery])

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToolbarSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search actor name..."
          />
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'pending', label: 'Pending' },
                { id: 'paid', label: 'Paid' },
                { id: 'batta', label: 'Batta' },
                { id: 'remuneration', label: 'Remuneration' },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  filter === pill.id
                    ? 'bg-orange-500 text-black'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {canManageActors ? (
          <button
            type="button"
            onClick={onAddPayment}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Add Payment
          </button>
        ) : null}
      </div>

      {payments.length === 0 ? (
        <EmptyCanvasState
          icon={Wallet}
          title="No actor payments logged"
          description="Track daily batta allowances and remuneration payouts with instant status updates."
          actionLabel={canManageActors ? 'Add Payment' : undefined}
          onAction={canManageActors ? onAddPayment : undefined}
        />
      ) : filteredPayments.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No payments match your filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setFilter('all')
            }}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <BoundedCanvasRegion>
          <table className="w-full min-w-[680px] border-collapse text-left">
            <thead>
              <tr className={CANVAS_THEAD_ROW}>
                <th className={CANVAS_TH}>Actor</th>
                <th className={CANVAS_TH}>Payment Type</th>
                <th className={CANVAS_TH}>Date</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Amount</th>
                <th className={CANVAS_TH}>Status</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredPayments.map((payment) => {
                const isPaid = payment.status === 'paid'
                const nextStatus: ActorPaymentStatus = isPaid ? 'pending' : 'paid'
                const isToggling = togglingPaymentId === payment.id

                return (
                  <tr key={payment.id} className={CANVAS_ROW}>
                    <td className="px-3 py-3.5 align-middle text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                      {payment.actorName}
                    </td>
                    <td className="px-3 py-3.5 align-middle text-[13px] capitalize text-zinc-700 dark:text-neutral-300">
                      {payment.paymentType}
                    </td>
                    <td className="px-3 py-3.5 align-middle text-[12.5px] tabular-nums text-zinc-500 dark:text-neutral-400">
                      {formatDate(payment.paymentDate)}
                    </td>
                    <td className="px-3 py-3.5 text-right align-middle text-[13.5px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
                      {formatCurrency(payment.amount, currency)}
                    </td>
                    <td className="px-3 py-3.5 align-middle">
                      <StatusBadge
                        variant={isPaid ? 'active' : 'warning'}
                        label={isPaid ? 'Paid' : 'Pending'}
                      />
                    </td>
                    <td className="px-3 py-3.5 text-right align-middle">
                      {canManageActors ? (
                        <button
                          type="button"
                          disabled={isToggling}
                          onClick={() => onToggleStatus(payment, nextStatus)}
                          className={cn(
                            'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition-colors disabled:opacity-55',
                            isPaid
                              ? 'border border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.05]'
                              : 'bg-orange-500 text-black hover:bg-orange-400',
                          )}
                        >
                          {isToggling ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : isPaid ? null : (
                            <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                          )}
                          <span>{isPaid ? 'Mark Pending' : 'Mark Paid'}</span>
                        </button>
                      ) : (
                        <span className="text-[12px] text-zinc-400 dark:text-neutral-500">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </BoundedCanvasRegion>
      )}
    </div>
  )
}

export function ActorsLookTestsTab({
  looks,
  actorFilter,
  characterFilter,
  onActorFilterChange,
  onCharacterFilterChange,
  canManageActors,
  onUploadLookTest,
  onDeleteLook,
}: {
  looks: ActorLook[]
  actorFilter: string
  characterFilter: string
  onActorFilterChange: (val: string) => void
  onCharacterFilterChange: (val: string) => void
  canManageActors: boolean
  onUploadLookTest: () => void
  onDeleteLook: (look: ActorLook) => void
}) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)

  const lightboxItems: LightboxItem[] = useMemo(
    () =>
      looks.map((look) => ({
        id: look.id,
        imageUrl: look.imageUrl,
        title: look.actorName,
        subtitle: look.characterName ?? undefined,
        badges: look.characterName ? [look.characterName] : undefined,
        notes: look.notes,
        timestamp: formatDate(look.createdAt),
      })),
    [looks],
  )

  return (
    <div className="space-y-4">
      <ImageLightboxModal
        items={lightboxItems}
        activeIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToolbarSearch
            value={actorFilter}
            onChange={onActorFilterChange}
            placeholder="Filter by actor..."
            className="sm:w-52"
          />
          <ToolbarSearch
            value={characterFilter}
            onChange={onCharacterFilterChange}
            placeholder="Filter by character..."
            className="sm:w-52"
          />
        </div>

        {canManageActors ? (
          <button
            type="button"
            onClick={onUploadLookTest}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Upload Look Test
          </button>
        ) : null}
      </div>

      {looks.length === 0 ? (
        <EmptyCanvasState
          icon={UserCheck}
          title={
            actorFilter || characterFilter
              ? 'No matching look tests found'
              : 'No look tests uploaded yet'
          }
          description={
            actorFilter || characterFilter
              ? 'Try clearing your actor or character filters to inspect all look references.'
              : 'Upload actor look references to keep hair, makeup, and wardrobe continuity aligned.'
          }
          actionLabel={
            actorFilter || characterFilter
              ? undefined
              : canManageActors
                ? 'Upload Look Test'
                : undefined
          }
          onAction={
            actorFilter || characterFilter
              ? undefined
              : canManageActors
                ? onUploadLookTest
                : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {looks.map((look, index) => (
            <div
              key={look.id}
              className="group relative overflow-hidden rounded-xl border border-zinc-200/80 bg-zinc-100 dark:border-white/[0.08] dark:bg-zinc-900"
            >
              <button
                type="button"
                onClick={() => setLightboxIndex(index)}
                className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                <div className="relative aspect-[4/5] w-full overflow-hidden bg-zinc-200 dark:bg-zinc-950">
                  {look.imageUrl ? (
                    <img
                      src={look.imageUrl}
                      alt={look.actorName}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-zinc-400 dark:text-neutral-600">
                      <ImageIcon className="h-10 w-10" strokeWidth={1.5} aria-hidden="true" />
                    </div>
                  )}

                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-3.5 text-white">
                    <p className="truncate text-[13.5px] font-semibold text-white">
                      {look.actorName}
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-neutral-300">
                      {look.characterName || 'Character not set'}
                    </p>
                    <p className="mt-1 text-[11px] tabular-nums text-neutral-400">
                      {formatDate(look.createdAt)}
                    </p>
                  </div>
                </div>
              </button>

              {canManageActors ? (
                <button
                  type="button"
                  onClick={() => onDeleteLook(look)}
                  aria-label={`Remove look test for ${look.actorName}`}
                  className="absolute right-2.5 top-2.5 z-10 inline-flex h-7 w-7 items-center justify-center rounded-md bg-black/65 text-neutral-200 backdrop-blur-sm transition-colors hover:bg-red-500 hover:text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function ActorsAlertsTab({
  alerts,
  knownActors,
  canManageActors,
  onUploadLookForActor,
  onInspectCallSheets,
  onInspectPendingBatta,
}: {
  alerts: ActorAlert[]
  knownActors: string[]
  canManageActors: boolean
  onUploadLookForActor: (actorName?: string) => void
  onInspectCallSheets: () => void
  onInspectPendingBatta: () => void
}) {
  if (alerts.length === 0) {
    return (
      <EmptyCanvasState
        icon={AlertTriangle}
        title="No actor alerts"
        description="Upcoming timeline conflicts, pending batta payouts, and missing look tests will appear here."
      />
    )
  }

  return (
    <BoundedCanvasRegion>
      <TaperedDivider className="opacity-60" />
      <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
        {alerts.map((alert, index) => {
          const msg = alert.message.toLowerCase()
          const isLookAlert = msg.includes('look')
          const isBattaAlert = msg.includes('batta') || msg.includes('payment')
          const matchedActor = knownActors.find((name) =>
            msg.includes(name.toLowerCase()),
          )

          return (
            <div
              key={`${alert.timestamp}-${index}`}
              className="flex flex-col justify-between gap-3 px-3 py-3.5 transition-colors hover:bg-zinc-50/80 dark:hover:bg-white/[0.03] sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                    alert.type === 'critical' ? 'bg-red-500' : 'bg-amber-500',
                  )}
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'text-[10.5px] font-semibold uppercase tracking-wider',
                        alert.type === 'critical'
                          ? 'text-red-500 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400',
                      )}
                    >
                      {alert.type}
                    </span>
                    <span className="text-[11.5px] tabular-nums text-zinc-500 dark:text-neutral-400">
                      {formatDate(alert.timestamp)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                    {alert.message}
                  </p>
                </div>
              </div>

              <div className="shrink-0 pl-5 sm:pl-0">
                {isLookAlert && canManageActors ? (
                  <button
                    type="button"
                    onClick={() => onUploadLookForActor(matchedActor)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-orange-600 transition-colors hover:bg-orange-500/10 dark:border-white/[0.1] dark:text-orange-400"
                  >
                    <span>Upload Look Test</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                ) : isBattaAlert ? (
                  <button
                    type="button"
                    onClick={onInspectPendingBatta}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-orange-600 transition-colors hover:bg-orange-500/10 dark:border-white/[0.1] dark:text-orange-400"
                  >
                    <span>Review Batta</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onInspectCallSheets}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-orange-600 transition-colors hover:bg-orange-500/10 dark:border-white/[0.1] dark:text-orange-400"
                  >
                    <span>Inspect Call Sheet</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </BoundedCanvasRegion>
  )
}
