import { useState } from 'react'
import { Check, Download, Lock, Plus, Trash2, Users } from 'lucide-react'
import { AppModal } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { formatProjectPhase } from '@/features/workflow/projectWorkflow'
import type { ProjectInviteInfo } from '@/services/projects.service'
import type { ProjectCurrency, ProjectDepartment, ProjectPhase } from '@/types'
import { cn, formatDate } from '@/utils'
import { DEPARTMENTS, type ProjectSettingsFormFields } from '../types'
import {
  CopyableField,
  SETTINGS_INPUT_CLASS,
  SETTINGS_READONLY_CLASS,
  SettingsField,
} from './SettingsControls'

const OT_RULE_PRESETS = [
  { value: 'FEFSI Standard', label: 'FEFSI Standard' },
  { value: 'Web Series / OTT', label: 'Web Series / OTT' },
  { value: 'Ad Film / TVC', label: 'Ad Film / TVC' },
  { value: 'Feature Film', label: 'Feature Film' },
  { value: 'custom', label: 'Custom Rule...' },
] as const

interface GeneralTabProps {
  form: ProjectSettingsFormFields
  activeCrewCount: number
  canEditProject: boolean
  isOwner: boolean
  projectCode?: string | null
  ownerName?: string | null
  inviteInfo?: ProjectInviteInfo
  currency: ProjectCurrency
  projectPhase: ProjectPhase
  isArchiving?: boolean
  onFieldChange: <K extends keyof ProjectSettingsFormFields>(
    field: K,
    value: ProjectSettingsFormFields[K],
  ) => void
  onToggleDepartment: (department: ProjectDepartment) => void
  onExportSnapshot: () => void
  onArchiveProject: () => Promise<void>
}

export function GeneralTab({
  form,
  activeCrewCount,
  canEditProject,
  isOwner,
  projectCode,
  ownerName,
  inviteInfo,
  currency,
  projectPhase,
  isArchiving = false,
  onFieldChange,
  onToggleDepartment,
  onExportSnapshot,
  onArchiveProject,
}: GeneralTabProps) {
  const crewLabel = `${activeCrewCount} ${activeCrewCount === 1 ? 'member' : 'members'}`
  const isPresetMatch = OT_RULE_PRESETS.some(
    p => p.value !== 'custom' && p.value === form.otRulesLabel,
  )
  const [customOtSelected, setCustomOtSelected] = useState(
    () => Boolean(form.otRulesLabel.trim()) && !isPresetMatch,
  )
  const otSelectValue =
    isPresetMatch && !customOtSelected
      ? form.otRulesLabel
      : customOtSelected || Boolean(form.otRulesLabel.trim())
        ? 'custom'
        : 'FEFSI Standard'

  const [archiveModalOpen, setArchiveModalOpen] = useState(false)
  const [confirmNameInput, setConfirmNameInput] = useState('')

  const resolvedProjectCode = inviteInfo?.projectCode || projectCode || 'Pending'
  const matchesProjectName =
    confirmNameInput.trim() === form.name.trim() && form.name.trim().length > 0

  return (
    <div className="relative grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      {/* Left: Open-Canvas Project Form */}
      <div className="relative min-w-0 space-y-5 lg:col-span-8 lg:pr-5">
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="section-title">Project Details</h2>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[color:var(--app-muted)]">
              {!canEditProject && <Lock className="h-3 w-3" aria-hidden="true" />}
              EP Access Only
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SettingsField label="Project Name" htmlFor="settings-project-name">
              <input
                id="settings-project-name"
                type="text"
                value={form.name}
                onChange={event => onFieldChange('name', event.target.value)}
                disabled={!canEditProject}
                placeholder="e.g., Monsoon Nights"
                className={SETTINGS_INPUT_CLASS}
              />
            </SettingsField>

            <SettingsField label="Location" htmlFor="settings-location">
              <input
                id="settings-location"
                type="text"
                value={form.location}
                onChange={event => onFieldChange('location', event.target.value)}
                disabled={!canEditProject}
                placeholder="e.g., Mumbai, Studio 4"
                className={SETTINGS_INPUT_CLASS}
              />
            </SettingsField>

            <SettingsField label="Start Date" htmlFor="settings-start-date">
              <input
                id="settings-start-date"
                type="date"
                value={form.startDate}
                onChange={event => onFieldChange('startDate', event.target.value)}
                disabled={!canEditProject}
                className={cn(
                  SETTINGS_INPUT_CLASS,
                  '[color-scheme:light] dark:[color-scheme:dark]',
                )}
              />
            </SettingsField>

            <SettingsField label="End Date" htmlFor="settings-end-date">
              <input
                id="settings-end-date"
                type="date"
                value={form.endDate}
                onChange={event => onFieldChange('endDate', event.target.value)}
                disabled={!canEditProject}
                className={cn(
                  SETTINGS_INPUT_CLASS,
                  '[color-scheme:light] dark:[color-scheme:dark]',
                )}
              />
            </SettingsField>

            <SettingsField label="OT Rules / FEFSI" htmlFor="settings-ot-rules">
              <AppSelect
                id="settings-ot-rules"
                value={otSelectValue}
                disabled={!canEditProject}
                ariaLabel="OT Rules / FEFSI"
                options={OT_RULE_PRESETS.map(p => ({ value: p.value, label: p.label }))}
                onChange={nextVal => {
                  if (nextVal === 'custom') {
                    setCustomOtSelected(true)
                    if (isPresetMatch) {
                      onFieldChange('otRulesLabel', '')
                    }
                  } else {
                    setCustomOtSelected(false)
                    onFieldChange('otRulesLabel', nextVal)
                  }
                }}
              />
            </SettingsField>

            <SettingsField label="Active Crew">
              <div className={SETTINGS_READONLY_CLASS} aria-readonly="true">
                <span className="inline-flex items-center gap-2 font-medium text-[color:var(--app-text)]">
                  <Users className="h-4 w-4 text-[color:var(--app-muted)]" aria-hidden="true" />
                  {crewLabel}
                </span>
                <span className="inline-flex items-center gap-1 rounded bg-[color:var(--app-surface-strong)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--app-muted)]">
                  <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                  Synced
                </span>
              </div>
            </SettingsField>

            {otSelectValue === 'custom' && (
              <div className="md:col-span-2">
                <SettingsField label="Custom OT / Call-Time Rule" htmlFor="settings-ot-custom">
                  <input
                    id="settings-ot-custom"
                    type="text"
                    value={form.otRulesLabel}
                    onChange={event => onFieldChange('otRulesLabel', event.target.value)}
                    disabled={!canEditProject}
                    placeholder="e.g., 1.5x after 12 hrs · Night shift double call after 11 PM"
                    className={SETTINGS_INPUT_CLASS}
                  />
                </SettingsField>
              </div>
            )}
          </div>
        </div>

        <TaperedDivider />

        {/* Approval Guardrails (EP / Owner) */}
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                Approval Guardrails
              </h3>
              <p className="mt-0.5 text-[13px] text-[color:var(--app-muted)]">
                Set HOD petty auto-approval limits and stalled request escalation SLAs.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <SettingsField label={`Auto-Approve Threshold (${currency})`} htmlFor="settings-auto-approve-threshold">
              <input
                id="settings-auto-approve-threshold"
                type="number"
                min={0}
                step="100"
                value={form.autoApproveThreshold}
                onChange={event => onFieldChange('autoApproveThreshold', event.target.value)}
                disabled={!canEditProject}
                placeholder="0 (disabled)"
                className={SETTINGS_INPUT_CLASS}
              />
              <p className="mt-1 text-[11.5px] text-[color:var(--app-muted)]">
                Expenses under this cap finalize cleanly upon HOD sign-off.
              </p>
            </SettingsField>

            <SettingsField label="HOD Escalation SLA (Hours)" htmlFor="settings-approval-sla-hours">
              <input
                id="settings-approval-sla-hours"
                type="number"
                min={1}
                max={720}
                step={1}
                value={form.approvalSlaHours}
                onChange={event => onFieldChange('approvalSlaHours', event.target.value)}
                disabled={!canEditProject}
                placeholder="12"
                className={SETTINGS_INPUT_CLASS}
              />
              <p className="mt-1 text-[11.5px] text-[color:var(--app-muted)]">
                Flags overdue HOD approvals and enables Line Producer escalation.
              </p>
            </SettingsField>
          </div>
        </div>

        <TaperedDivider />

        {/* Enabled Departments (Calm Tonal Pills) */}
        <div>
          <div className="mb-3">
            <h3 className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
              Enabled Departments
            </h3>
            <p className="mt-0.5 text-[13px] text-[color:var(--app-muted)]">
              Toggle active departments for this project.
            </p>
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Enabled Departments">
            {DEPARTMENTS.map(department => {
              const isSelected = form.enabledDepartments.includes(department.id)
              return (
                <button
                  key={department.id}
                  type="button"
                  role="switch"
                  aria-checked={isSelected}
                  disabled={!canEditProject}
                  onClick={() => onToggleDepartment(department.id)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--app-accent)]/40 disabled:cursor-not-allowed disabled:opacity-60',
                    isSelected
                      ? 'border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                      : 'border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] text-[color:var(--app-muted)] hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]',
                  )}
                >
                  {isSelected ? (
                    <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.25]" aria-hidden="true" />
                  ) : (
                    <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{department.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Owner-Only Danger Zone */}
        {isOwner && (
          <>
            <TaperedDivider />

            <div className="border-l-2 border-red-500/60 bg-[color:var(--app-surface-recessed)] px-4 py-3.5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-red-500">
                    Danger Zone · Owner Only
                  </p>
                  <p className="mt-0.5 text-[13px] text-[color:var(--app-text-secondary)]">
                    Download a full JSON backup or archive this project from active workspaces.
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onExportSnapshot}
                    className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-xs')}
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Export Project Snapshot (JSON)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmNameInput('')
                      setArchiveModalOpen(true)
                    }}
                    className="btn-danger h-8 px-3 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Archive Project</span>
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        <TaperedDivider
          orientation="vertical"
          className="pointer-events-none absolute bottom-0 right-0 top-0 hidden lg:block"
        />
      </div>

      {/* Right: Compact Project Identity & Health Rail */}
      <aside className="min-w-0 space-y-4 lg:sticky lg:top-24 lg:col-span-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
            Project Identity
          </p>
          <h3 className="mt-0.5 text-[15px] font-semibold text-[color:var(--app-text)]">
            Workspace Summary
          </h3>
        </div>

        <CopyableField
          label="Project Code"
          value={resolvedProjectCode}
          feedbackLabel="Project code"
          monospace
        />

        <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-border)] text-[13px]">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-[color:var(--app-muted)]">Current Phase</span>
            <span className="rounded-md border border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] px-2 py-0.5 text-[11.5px] font-medium text-[color:var(--app-accent-soft-text)]">
              {formatProjectPhase(projectPhase)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-[color:var(--app-muted)]">Active Departments</span>
            <span className="font-medium tabular-nums text-[color:var(--app-text)]">
              {form.enabledDepartments.length} / {DEPARTMENTS.length}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-[color:var(--app-muted)]">Currency</span>
            <span className="font-medium tabular-nums text-[color:var(--app-text)]">
              {currency}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-[color:var(--app-muted)]">Team Size</span>
            <span className="font-medium tabular-nums text-[color:var(--app-text)]">
              {crewLabel}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-[color:var(--app-muted)]">Schedule Window</span>
            <span className="truncate font-medium tabular-nums text-[color:var(--app-text-secondary)]">
              {form.startDate && form.endDate
                ? `${formatDate(form.startDate)} – ${formatDate(form.endDate)}`
                : 'Dates pending'}
            </span>
          </div>
          {ownerName ? (
            <div className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-[color:var(--app-muted)]">Project Owner</span>
              <span className="truncate font-medium text-[color:var(--app-text)]">
                {ownerName}
              </span>
            </div>
          ) : null}
        </div>
      </aside>

      {/* Strict 2-Step Typed Archive Confirmation Modal */}
      <AppModal
        open={archiveModalOpen}
        onClose={() => setArchiveModalOpen(false)}
        title="Archive Project"
        subtitle="This removes the project from active workspaces while preserving audit records."
        isSubmitting={isArchiving}
        footer={
          <>
            <button
              type="button"
              onClick={() => setArchiveModalOpen(false)}
              disabled={isArchiving}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!matchesProjectName || isArchiving}
              onClick={() => void onArchiveProject()}
              className="btn-danger"
            >
              {isArchiving ? 'Archiving...' : 'Confirm Archive'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="border-l-2 border-red-500/70 bg-red-500/[0.06] px-3.5 py-2.5 text-[12.5px] text-red-600 dark:text-red-300">
            Type <strong className="font-semibold">{form.name}</strong> below to confirm archiving this project.
          </div>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
              Confirm Project Name <span className="text-red-500">*</span>
            </span>
            <input
              type="text"
              value={confirmNameInput}
              onChange={e => setConfirmNameInput(e.target.value)}
              placeholder={form.name}
              className={SETTINGS_INPUT_CLASS}
            />
          </label>
        </div>
      </AppModal>
    </div>
  )
}
