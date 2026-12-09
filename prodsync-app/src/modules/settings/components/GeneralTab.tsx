import { Check, Lock, Plus, Users } from 'lucide-react'
import { Surface } from '@/components/shared/Surface'
import { cn } from '@/utils'
import type { ProjectDepartment } from '@/types'
import { DEPARTMENTS, type ProjectSettingsFormFields } from '../types'
import {
  SETTINGS_INPUT_CLASS,
  SETTINGS_READONLY_CLASS,
  SettingsField,
} from './SettingsControls'

interface GeneralTabProps {
  form: ProjectSettingsFormFields
  activeCrewCount: number
  canEditProject: boolean
  onFieldChange: <K extends keyof ProjectSettingsFormFields>(
    field: K,
    value: ProjectSettingsFormFields[K],
  ) => void
  onToggleDepartment: (department: ProjectDepartment) => void
}

export function GeneralTab({
  form,
  activeCrewCount,
  canEditProject,
  onFieldChange,
  onToggleDepartment,
}: GeneralTabProps) {
  const crewLabel = `${activeCrewCount} ${activeCrewCount === 1 ? 'member' : 'members'}`

  return (
    <Surface variant="table" padding="lg" className="max-w-4xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="section-title">Project Details</h2>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-100 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
          {!canEditProject && <Lock className="h-3 w-3 text-zinc-400" aria-hidden="true" />}
          EP Access Only
        </span>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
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
            className={cn(SETTINGS_INPUT_CLASS, '[color-scheme:light] dark:[color-scheme:dark]')}
          />
        </SettingsField>

        <SettingsField label="End Date" htmlFor="settings-end-date">
          <input
            id="settings-end-date"
            type="date"
            value={form.endDate}
            onChange={event => onFieldChange('endDate', event.target.value)}
            disabled={!canEditProject}
            className={cn(SETTINGS_INPUT_CLASS, '[color-scheme:light] dark:[color-scheme:dark]')}
          />
        </SettingsField>

        <SettingsField label="OT Rules / FEFSI" htmlFor="settings-ot-rules">
          <input
            id="settings-ot-rules"
            type="text"
            value={form.otRulesLabel}
            onChange={event => onFieldChange('otRulesLabel', event.target.value)}
            disabled={!canEditProject}
            placeholder="e.g., Standard 1.5x after 12 hrs"
            className={SETTINGS_INPUT_CLASS}
          />
        </SettingsField>

        <SettingsField label="Active Crew">
          <div className={SETTINGS_READONLY_CLASS} aria-readonly="true">
            <span className="inline-flex items-center gap-2 font-medium text-zinc-700 dark:text-zinc-200">
              <Users className="h-4 w-4 text-zinc-400" aria-hidden="true" />
              {crewLabel}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-zinc-200/70 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              Synced
            </span>
          </div>
        </SettingsField>
      </div>

      <div className="my-6 h-px bg-zinc-200 dark:bg-zinc-800" />

      <div>
        <div className="mb-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500 dark:text-zinc-400">
            Enabled Departments
          </h3>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Toggle active departments for this project.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5" role="group" aria-label="Enabled Departments">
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
                  'inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:cursor-not-allowed disabled:opacity-60',
                  isSelected
                    ? 'border-orange-500 bg-orange-500 text-zinc-950 hover:bg-orange-400'
                    : 'border-zinc-200 bg-zinc-100 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200',
                )}
              >
                {isSelected ? (
                  <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.5]" aria-hidden="true" />
                ) : (
                  <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{department.label}</span>
              </button>
            )
          })}
        </div>
      </div>
    </Surface>
  )
}

