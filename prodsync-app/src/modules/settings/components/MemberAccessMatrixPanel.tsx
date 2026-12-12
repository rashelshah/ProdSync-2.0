import { useCallback, useState } from 'react'
import { Check, Copy, Eye, Lock, RotateCcw, Trash2 } from 'lucide-react'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import {
  ACCESS_LEVEL_OPTIONS,
  clonePermissionProfile,
  getRolePresetPermissions,
  hasPermissionDiff,
  loadMemberPermissions,
  MODULE_ACCESS_CATALOG,
  type AccessLevel,
  type MemberPermissionProfile,
  type ModuleAccessKey,
} from '@/features/auth/permissionsAdapter'
import { usePreviewModeStore } from '@/features/auth/previewMode.store'
import { showSuccess } from '@/lib/toast'
import { cn } from '@/utils'
import type { ProjectRequestedRole, ProjectTeamMember } from '@/types'
import { BoundedScrollArea } from './SettingsControls'

interface MemberAccessMatrixPanelProps {
  projectId: string
  member: ProjectTeamMember
  roles: ProjectRequestedRole[]
  isSaving: boolean
  isRemoving: boolean
  errorMessage?: string | null
  onRetry?: () => void
  onSavePermissions: (payload: {
    userId: string
    role: ProjectRequestedRole
    profile: MemberPermissionProfile
  }) => void
  onRemoveMember: (userId: string) => void
  isReadOnlyPreview?: boolean
}

export function MemberAccessMatrixPanel({
  projectId,
  member,
  roles,
  isSaving,
  isRemoving,
  errorMessage,
  onRetry,
  onSavePermissions,
  onRemoveMember,
  isReadOnlyPreview = false,
}: MemberAccessMatrixPanelProps) {
  const startPreview = usePreviewModeStore(state => state.startPreview)
  const previewMember = usePreviewModeStore(state => state.previewMember)

  const savedProfile = loadMemberPermissions(projectId, member.userId, member.role)
  const [draftRole, setDraftRole] = useState<ProjectRequestedRole>(member.role)
  const [draftProfile, setDraftProfile] = useState<MemberPermissionProfile>(() => clonePermissionProfile(savedProfile))
  const [copiedEmail, setCopiedEmail] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const presetForDraftRole = getRolePresetPermissions(draftRole)
  const isRoleLocked = member.isOwner || !member.canManage || member.isYou || isReadOnlyPreview
  const isMatrixLocked = member.isOwner || !member.canManage || isReadOnlyPreview
  const isCustomOverride = hasPermissionDiff(draftProfile, presetForDraftRole)
  const isDirty = draftRole !== member.role || hasPermissionDiff(draftProfile, savedProfile)
  const firstName = member.name.trim().split(/\s+/)[0] || member.name
  const isCurrentlyPreviewed = previewMember?.projectId === projectId && previewMember?.userId === member.userId

  const handleCopyEmail = useCallback(async () => {
    if (!member.email) return
    try {
      await navigator.clipboard.writeText(member.email)
      setCopiedEmail(true)
      window.setTimeout(() => setCopiedEmail(false), 1800)
    } catch {
      // Fallback ignored if clipboard permission unavailable
    }
  }, [member.email])

  const handleRoleChange = (nextRole: ProjectRequestedRole) => {
    setDraftRole(nextRole)
    const nextPreset = clonePermissionProfile(getRolePresetPermissions(nextRole))
    if (member.isYou && nextPreset.modules.settings === 'none') {
      nextPreset.modules.settings = 'approve'
    }
    setDraftProfile(nextPreset)
  }

  const handleModuleAccessChange = (moduleId: ModuleAccessKey, level: AccessLevel) => {
    if (isMatrixLocked) return
    if (member.isYou && moduleId === 'settings' && (level === 'none' || level === 'view')) {
      return
    }
    setDraftProfile(prev => ({
      ...prev,
      modules: {
        ...prev.modules,
        [moduleId]: level,
      },
      isCustom: true,
    }))
  }

  const handleGuardrailToggle = (key: 'budgetTotals' | 'crewRates') => {
    if (isMatrixLocked) return
    setDraftProfile(prev => ({
      ...prev,
      guardrails: {
        ...prev.guardrails,
        [key]: !prev.guardrails[key],
      },
      isCustom: true,
    }))
  }

  const handleResetToRoleDefault = () => {
    if (isMatrixLocked) return
    setDraftProfile(clonePermissionProfile(presetForDraftRole))
  }

  const handleDiscard = () => {
    setDraftRole(member.role)
    setDraftProfile(clonePermissionProfile(loadMemberPermissions(projectId, member.userId, member.role)))
    setConfirmRemove(false)
  }

  const handlePreview = () => {
    startPreview({
      projectId,
      userId: member.userId,
      name: member.name,
      role: draftRole,
    })
    showSuccess(`Simulating read-only workspace as ${member.name}`, { id: 'preview-mode-start' })
  }

  const selectableRoles = roles.includes(draftRole) ? roles : [draftRole, ...roles]

  return (
    <div className="flex flex-col">
      {/* Member Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-semibold tracking-tight text-zinc-900 dark:text-white">
              {member.name}
            </h3>
            {member.isOwner && (
              <span className="inline-flex items-center gap-1 rounded-md border border-orange-500/30 bg-orange-500/12 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-orange-600 dark:text-orange-400">
                <Lock className="h-3 w-3" />
                Project Owner
              </span>
            )}
            {member.isYou && (
              <span className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">
                You
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <span>{member.email || 'No email on file'}</span>
            {member.email && (
              <button
                type="button"
                onClick={handleCopyEmail}
                aria-label="Copy email address"
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
              >
                {copiedEmail ? (
                  <>
                    <Check className="h-3 w-3 text-orange-500" />
                    <span className="text-orange-500">Copied</span>
                  </>
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePreview}
            disabled={isCurrentlyPreviewed}
            className="btn-soft h-8 px-2.5 text-xs"
            title={`Simulate read-only view as ${member.name}`}
          >
            <Eye className="h-3.5 w-3.5" />
            {isCurrentlyPreviewed ? 'Preview Active' : `Preview as ${firstName}`}
          </button>

          {member.canManage && !member.isOwner && !member.isYou && (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              disabled={isSaving || isRemoving || isReadOnlyPreview}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-600 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-500 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-red-500/30 dark:hover:bg-red-500/10 dark:hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove
            </button>
          )}
        </div>
      </div>

      {/* Role Selector & Lock Context */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <label className="block text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
            Assigned Project Role
          </label>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            {member.isOwner
              ? 'Owner permissions are permanent and cannot be modified.'
              : member.isYou
                ? 'Your own Producer role is protected against self-lockout.'
                : !member.canManage
                  ? 'Only the Project Owner can modify another Executive Producer.'
                  : 'Selecting a role applies recommended module permissions.'}
          </p>
        </div>

        <select
          value={draftRole}
          onChange={e => handleRoleChange(e.target.value as ProjectRequestedRole)}
          disabled={isRoleLocked || isSaving || isRemoving}
          aria-label="Assigned project role"
          className="h-9 min-w-[210px] rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-[13px] font-medium text-zinc-900 outline-none transition-colors focus:border-orange-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
        >
          {selectableRoles.map(role => (
            <option key={role} value={role}>
              {role}
            </option>
          ))}
        </select>
      </div>

      <TaperedDivider className="my-4" />

      {/* Financial Guardrails Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:divide-x sm:divide-zinc-200/70 sm:dark:divide-zinc-800">
        <div className="flex items-center justify-between gap-3 sm:pr-4">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-zinc-900 dark:text-white">Budget Totals</p>
            <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">View overall project budget & variance</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={draftProfile.guardrails.budgetTotals}
            disabled={isMatrixLocked || isSaving}
            onClick={() => handleGuardrailToggle('budgetTotals')}
            className={cn(
              'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:cursor-not-allowed disabled:opacity-50',
              draftProfile.guardrails.budgetTotals
                ? 'border-orange-500 bg-orange-500'
                : 'border-zinc-300 bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800',
            )}
          >
            <span
              className={cn(
                'inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform',
                draftProfile.guardrails.budgetTotals ? 'translate-x-4' : 'translate-x-0.5',
              )}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 sm:pl-4">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-zinc-900 dark:text-white">Crew Rates</p>
            <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">View individual crew wages & OT rates</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={draftProfile.guardrails.crewRates}
            disabled={isMatrixLocked || isSaving}
            onClick={() => handleGuardrailToggle('crewRates')}
            className={cn(
              'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:cursor-not-allowed disabled:opacity-50',
              draftProfile.guardrails.crewRates
                ? 'border-orange-500 bg-orange-500'
                : 'border-zinc-300 bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800',
            )}
          >
            <span
              className={cn(
                'inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform',
                draftProfile.guardrails.crewRates ? 'translate-x-4' : 'translate-x-0.5',
              )}
            />
          </button>
        </div>
      </div>

      <TaperedDivider className="my-4" />

      {/* Workspace / Module Access Matrix Header */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h4 className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
            Workspace & Module Access
          </h4>
          {isCustomOverride && (
            <span className="rounded-md border border-orange-500/30 bg-orange-500/12 px-1.5 py-0.5 text-[10.5px] font-medium text-orange-600 dark:text-orange-300">
              Custom Override
            </span>
          )}
        </div>

        {isCustomOverride && !isMatrixLocked && (
          <button
            type="button"
            onClick={handleResetToRoleDefault}
            className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 transition-colors hover:text-orange-500 dark:text-zinc-400 dark:hover:text-orange-400"
          >
            <RotateCcw className="h-3 w-3" />
            Reset to Role Default
          </button>
        )}
      </div>

      {/* Scrollable Module Access Table */}
      <BoundedScrollArea viewportClassName="max-h-[320px]">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 border-b border-zinc-200/80 bg-[color:var(--app-surface-strong)] text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            <tr>
              <th className="py-2 pr-3 font-medium">Workspace / Module</th>
              <th className="hidden py-2 px-3 font-medium sm:table-cell">Group</th>
              <th className="py-2 pl-3 text-right font-medium">Access Level</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200/60 dark:divide-zinc-800/70">
            {MODULE_ACCESS_CATALOG.map(mod => {
              const currentLevel = draftProfile.modules[mod.id]
              const isSelfSettingsLocked = member.isYou && mod.id === 'settings'

              return (
                <tr key={mod.id}>
                  <td className="py-2.5 pr-3">
                    <span className="text-[13px] font-medium text-zinc-900 dark:text-white">{mod.label}</span>
                  </td>
                  <td className="hidden py-2.5 px-3 sm:table-cell">
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">{mod.group}</span>
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <div
                      role="group"
                      aria-label={`${mod.label} access level`}
                      className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950"
                    >
                      {ACCESS_LEVEL_OPTIONS.map(option => {
                        const isSelected = currentLevel === option.value
                        const isOptionDisabled =
                          isMatrixLocked ||
                          isSaving ||
                          (isSelfSettingsLocked && (option.value === 'none' || option.value === 'view'))

                        let activeClasses = 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white border-transparent'
                        if (isSelected) {
                          if (option.value === 'none') {
                            activeClasses = 'bg-zinc-200/80 text-zinc-700 border-zinc-300/70 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                          } else if (option.value === 'view') {
                            activeClasses = 'bg-zinc-200 text-zinc-900 border-zinc-300 dark:bg-white/[0.09] dark:text-zinc-100 dark:border-white/15'
                          } else if (option.value === 'edit') {
                            activeClasses = 'bg-orange-500/15 text-orange-700 border-orange-500/30 dark:text-orange-300'
                          } else {
                            activeClasses = 'bg-orange-500 text-black font-semibold border-orange-500'
                          }
                        }

                        return (
                          <button
                            key={option.value}
                            type="button"
                            disabled={isOptionDisabled}
                            onClick={() => handleModuleAccessChange(mod.id, option.value)}
                            title={
                              isSelfSettingsLocked && (option.value === 'none' || option.value === 'view')
                                ? 'You cannot revoke your own Team & Access management'
                                : undefined
                            }
                            className={cn(
                              'h-6 rounded-md border px-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
                              activeClasses,
                            )}
                          >
                            {option.label}
                          </button>
                        )
                      })}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </BoundedScrollArea>

      {/* Inline API Error Banner */}
      {errorMessage && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-300">
          <span>{errorMessage}</span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded border border-red-300 px-2.5 py-1 text-[11px] font-semibold hover:bg-red-100 dark:border-red-500/30 dark:hover:bg-red-500/20"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* 2-Step Removal Confirmation Banner */}
      {confirmRemove && (
        <div className="mt-4 flex flex-col gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-relaxed text-red-600 dark:text-red-300">
            Remove <strong>{member.name}</strong> from this project? They will immediately lose access.
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmRemove(false)}
              disabled={isRemoving}
              className="btn-soft h-8 px-3 text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onRemoveMember(member.userId)}
              disabled={isRemoving}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-60"
            >
              {isRemoving ? <span className="ui-spinner" /> : null}
              {isRemoving ? 'Removing...' : 'Confirm Remove'}
            </button>
          </div>
        </div>
      )}

      {/* Dirty-State Save / Discard Footer */}
      {isDirty && !confirmRemove && !isMatrixLocked && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200/80 pt-3.5 dark:border-zinc-800">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            You have unsaved permission changes.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDiscard}
              disabled={isSaving}
              className="btn-ghost h-8 px-3 text-xs"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={() =>
                onSavePermissions({
                  userId: member.userId,
                  role: draftRole,
                  profile: draftProfile,
                })
              }
              disabled={isSaving}
              className="btn-primary h-8 px-3.5 text-xs"
            >
              {isSaving ? <span className="ui-spinner" /> : null}
              {isSaving ? 'Saving...' : 'Save Permissions'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
