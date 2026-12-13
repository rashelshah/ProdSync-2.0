import { useState } from 'react'
import {
  Check,
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  History,
  Maximize2,
  MapPin,
} from 'lucide-react'
import { AppModal } from '@/components/shared/AppModal'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { cn, formatCurrency, formatDate } from '@/utils'
import type { ProjectCurrency } from '@/types'
import type { LocationDetailRecord } from '../types'
import {
  buildDirectionsUrl,
  formatShootDateRange,
  labelizeLocationText,
  locationStatusVariant,
  riskStatusVariant,
} from '../utils/exifGps'
import { LocationPreviewMap } from './LocationPreviewMap'

export type LocationDetailTabId = 'overview' | 'scouting' | 'permissions' | 'amenities' | 'documents'

export function LocationOverviewTab({
  detail,
  currency,
  mediaCount,
  documentCount,
  onNavigateTab,
  onOpenHistory,
}: {
  detail: LocationDetailRecord
  currency: ProjectCurrency
  mediaCount: number
  documentCount: number
  onNavigateTab: (tab: LocationDetailTabId) => void
  onOpenHistory: () => void
}) {
  const [copiedCoords, setCopiedCoords] = useState(false)
  const [expandMapOpen, setExpandMapOpen] = useState(false)

  const { location, permissions, timeline, comments, costs } = detail
  const readiness = location.readiness
  const score = readiness?.readinessScore ?? 0
  const readinessPct = Math.round((score / 4) * 100)

  const activePermissions = permissions.filter((p) => !p.deletedAt)
  const approvedPermits = activePermissions.filter((p) => p.status === 'approved').length
  const totalPermits = activePermissions.length

  const permitFeesTotal = activePermissions.reduce((sum, p) => sum + (p.feeAmount ?? 0), 0)
  const costsTotal = costs.reduce((sum, c) => sum + c.amount, 0)
  const totalSpend = costsTotal + permitFeesTotal

  const hasCoords = location.latitude != null && location.longitude != null
  const coordString = hasCoords
    ? `${location.latitude!.toFixed(5)}, ${location.longitude!.toFixed(5)}`
    : null
  const directionsUrl = buildDirectionsUrl(location.latitude, location.longitude)

  const milestones: Array<{
    label: string
    done: boolean
    tab: LocationDetailTabId
  }> = [
    { label: 'Recce Photos', done: Boolean(readiness?.recceComplete), tab: 'scouting' },
    { label: 'Permits Cleared', done: Boolean(readiness?.permissionsComplete), tab: 'permissions' },
    { label: 'Amenities Logged', done: Boolean(readiness?.amenitiesAdded), tab: 'amenities' },
    { label: 'Documents Uploaded', done: Boolean(readiness?.documentsUploaded), tab: 'documents' },
  ]

  const latestTimeline = timeline[0] ?? null
  const latestComment = comments[0] ?? null
  const latestUpdate = latestTimeline
    ? {
        title: latestTimeline.title,
        subtitle: latestTimeline.description,
        meta: `${latestTimeline.createdByName ?? 'ProdSync'} · ${formatDate(latestTimeline.eventAt)}`,
      }
    : latestComment
      ? {
          title: `Note by ${latestComment.userName ?? 'Crew Member'}`,
          subtitle: latestComment.message,
          meta: formatDate(latestComment.createdAt),
        }
      : null

  const handleCopyCoords = async () => {
    if (!coordString) return
    try {
      await navigator.clipboard.writeText(coordString)
      setCopiedCoords(true)
      window.setTimeout(() => setCopiedCoords(false), 1800)
    } catch {
      setCopiedCoords(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Readiness, Open KPIs & Compact Facts */}
        <div className="relative min-w-0 space-y-5 lg:col-span-7">
          {/* Shoot Readiness Progress & Milestone Links */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  Shoot Readiness
                </p>
                <p className="mt-0.5 text-[13px] text-[color:var(--app-text-secondary)]">
                  {readiness?.summary ?? 'Complete all four readiness checkpoints before filming.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-semibold tabular-nums text-[color:var(--app-text)]">
                  {readinessPct}%
                </span>
                <StatusBadge
                  variant={
                    readiness?.readinessStatus === 'ready'
                      ? 'approved'
                      : readiness?.readinessStatus === 'almost_ready'
                        ? 'warning'
                        : 'pending'
                  }
                  label={labelizeLocationText(readiness?.readinessStatus ?? 'not_ready')}
                />
              </div>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--app-surface-muted)]">
              <div
                className="h-full rounded-full bg-[color:var(--app-accent)] transition-[width] duration-300"
                style={{ width: `${readinessPct}%` }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {milestones.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onNavigateTab(item.tab)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-[12px] font-medium transition-colors',
                    item.done
                      ? 'border-emerald-500/25 bg-emerald-500/[0.06] text-emerald-700 dark:text-emerald-300'
                      : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-text-secondary)] hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]',
                  )}
                >
                  {item.done ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 shrink-0 text-[color:var(--app-muted)]" />
                  )}
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <TaperedDivider />

          {/* 4-Column Open KPI Strip */}
          <div className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
            <div className="relative min-w-0 pr-2">
              <p className="truncate text-[10.5px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Permits Approved
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-[color:var(--app-text)]">
                {approvedPermits}/{totalPermits}
              </p>
              <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                {totalPermits === 0 ? 'Add checklist' : 'Authority clearance'}
              </p>
            </div>

            <div className="relative min-w-0 sm:border-l sm:border-[color:var(--app-hairline)] sm:pl-4">
              <p className="truncate text-[10.5px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Recce Media
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-[color:var(--app-text)]">
                {mediaCount}
              </p>
              <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                Photos &amp; clips
              </p>
            </div>

            <div className="relative min-w-0 sm:border-l sm:border-[color:var(--app-hairline)] sm:pl-4">
              <p className="truncate text-[10.5px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Documents
              </p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-[color:var(--app-text)]">
                {documentCount}
              </p>
              <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                NOCs &amp; contracts
              </p>
            </div>

            <div className="relative min-w-0 sm:border-l sm:border-[color:var(--app-hairline)] sm:pl-4">
              <p className="truncate text-[10.5px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Location Spend
              </p>
              <p className="mt-1 truncate text-xl font-semibold tabular-nums text-[color:var(--app-text)]">
                {formatCurrency(totalSpend, currency)}
              </p>
              <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                {permitFeesTotal > 0 ? `Incl. ${formatCurrency(permitFeesTotal, currency)} fees` : 'Rent & permits'}
              </p>
            </div>
          </div>

          <TaperedDivider />

          {/* Compact Location Facts Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Status &amp; Risk
              </span>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <StatusBadge variant={locationStatusVariant(location.status)} label={labelizeLocationText(location.status)} />
                <StatusBadge variant={riskStatusVariant(location.riskLevel)} label={`${labelizeLocationText(location.riskLevel)} Risk`} />
                <span className="rounded-md border border-[color:var(--app-border)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)]">
                  {labelizeLocationText(location.locationType)}
                </span>
              </div>
            </div>

            <div className="min-w-0 space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Shoot Window
              </span>
              <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                {formatShootDateRange(location.shootStartDate, location.shootEndDate)}
              </p>
            </div>

            <div className="min-w-0 space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Address
              </span>
              <p className="flex items-start gap-1.5 text-[13px] leading-relaxed text-[color:var(--app-text-secondary)]">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[color:var(--app-muted)]" />
                <span>{location.address}</span>
              </p>
            </div>

            <div className="min-w-0 space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                GPS Coordinates
              </span>
              {coordString ? (
                <div className="flex items-center gap-2">
                  <code className="rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2 py-1 font-mono text-[12px] text-[color:var(--app-text)]">
                    {coordString}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyCoords()}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] font-medium text-[color:var(--app-text-secondary)] transition-colors hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
                  >
                    {copiedCoords ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <p className="text-[13px] text-[color:var(--app-muted)]">Not pinned yet</p>
              )}
            </div>
          </div>

          {location.notes ? (
            <div className="border-l-2 border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-recessed)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[color:var(--app-text-secondary)]">
              <span className="block text-[10.5px] font-medium uppercase tracking-wider text-[color:var(--app-muted)]">
                Recce Notes
              </span>
              <p className="mt-0.5">{location.notes}</p>
            </div>
          ) : null}

          <TaperedDivider orientation="vertical" className="absolute -right-3 bottom-0 top-0 hidden lg:block" />
        </div>

        {/* Right Column: Theme-Matched Map + Directions + Latest Update */}
        <div className="min-w-0 space-y-4 lg:col-span-5">
          <LocationPreviewMap
            latitude={location.latitude}
            longitude={location.longitude}
            name={location.name}
            address={location.address}
            heightClassName="h-[260px]"
            onExpandClick={hasCoords ? () => setExpandMapOpen(true) : undefined}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            {directionsUrl ? (
              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-xs')}
              >
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Open Directions</span>
              </a>
            ) : (
              <span className="text-xs text-[color:var(--app-muted)]">
                Pin GPS coordinates to unlock route directions.
              </span>
            )}

            {hasCoords ? (
              <button
                type="button"
                onClick={() => setExpandMapOpen(true)}
                className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-xs')}
              >
                <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Expand Map</span>
              </button>
            ) : null}
          </div>

          {/* Latest Update Compact Tonal Strip */}
          <div className="flex items-start justify-between gap-3 border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] px-3.5 py-2.5">
            <div className="min-w-0">
              <span className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Latest Update
              </span>
              {latestUpdate ? (
                <>
                  <p className="mt-0.5 truncate text-[13px] font-medium text-[color:var(--app-text)]">
                    {latestUpdate.title}
                  </p>
                  {latestUpdate.subtitle ? (
                    <p className="mt-0.5 line-clamp-2 text-[12px] text-[color:var(--app-text-secondary)]">
                      {latestUpdate.subtitle}
                    </p>
                  ) : null}
                  <p className="mt-1 text-[11px] text-[color:var(--app-muted)]">{latestUpdate.meta}</p>
                </>
              ) : (
                <p className="mt-0.5 text-[12.5px] text-[color:var(--app-muted)]">
                  No milestones or crew notes recorded yet.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenHistory}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-muted)]"
            >
              <History className="h-3 w-3" />
              <span>History</span>
            </button>
          </div>
        </div>
      </div>

      {/* Expand Fullscreen Map Modal */}
      <AppModal
        open={expandMapOpen}
        onClose={() => setExpandMapOpen(false)}
        kicker="LOCATION PIN"
        title={location.name}
        subtitle={location.address}
        maxWidthClassName="max-w-5xl"
        footer={
          <div className="flex w-full items-center justify-between gap-3">
            {directionsUrl ? (
              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={FORM_BTN_SECONDARY}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open in Maps</span>
              </a>
            ) : <span />}
            <button
              type="button"
              onClick={() => setExpandMapOpen(false)}
              className={FORM_BTN_SECONDARY}
            >
              Close
            </button>
          </div>
        }
      >
        <LocationPreviewMap
          latitude={location.latitude}
          longitude={location.longitude}
          name={location.name}
          address={location.address}
          heightClassName="h-[62dvh]"
          interactive
          zoom={15}
        />
      </AppModal>
    </div>
  )
}
