import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Lock, PauseCircle, PlayCircle, RefreshCw } from 'lucide-react'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { projectsService, type ProjectInviteInfo } from '@/services/projects.service'
import { TeamMembers } from '../views/TeamMembers'
import { CopyableField, SETTINGS_INPUT_CLASS } from './SettingsControls'

interface TeamAccessTabProps {
  projectId: string
  inviteInfo?: ProjectInviteInfo
  isInviteLoading: boolean
  isInviteError: boolean
  onRetryInvite: () => void
  canManageTeam: boolean
  canManageInvites?: boolean
}

export function TeamAccessTab({
  projectId,
  inviteInfo,
  isInviteLoading,
  isInviteError,
  onRetryInvite,
  canManageTeam,
  canManageInvites = false,
}: TeamAccessTabProps) {
  const queryClient = useQueryClient()
  const [isUpdatingInvite, setIsUpdatingInvite] = useState(false)
  const [expiryDraft, setExpiryDraft] = useState<string | null>(null)

  const currentExpiryInput =
    expiryDraft ?? (inviteInfo?.inviteExpiresAt ? inviteInfo.inviteExpiresAt.slice(0, 10) : '')

  async function handleRegenerateInvite() {
    if (!canManageInvites || isUpdatingInvite) return
    setIsUpdatingInvite(true)
    try {
      await projectsService.regenerateInviteCode(projectId)
      await queryClient.invalidateQueries({ queryKey: ['project-invite-info', projectId] })
      showSuccess('Invite code and link regenerated. Previous codes are now invalid.')
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not regenerate invite code.'))
    } finally {
      setIsUpdatingInvite(false)
    }
  }

  async function handleToggleInviteEnabled(nextEnabled: boolean) {
    if (!canManageInvites || isUpdatingInvite) return
    setIsUpdatingInvite(true)
    try {
      await projectsService.updateInviteSettings(projectId, { inviteEnabled: nextEnabled })
      await queryClient.invalidateQueries({ queryKey: ['project-invite-info', projectId] })
      showSuccess(nextEnabled ? 'Project invites enabled.' : 'Project invites paused.')
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not update invite status.'))
    } finally {
      setIsUpdatingInvite(false)
    }
  }

  async function handleApplyExpiry(nextDate: string) {
    if (!canManageInvites || isUpdatingInvite) return
    setIsUpdatingInvite(true)
    try {
      await projectsService.updateInviteSettings(projectId, {
        expiresAt: nextDate ? new Date(`${nextDate}T23:59:59`).toISOString() : null,
      })
      setExpiryDraft(null)
      await queryClient.invalidateQueries({ queryKey: ['project-invite-info', projectId] })
      showSuccess(nextDate ? `Invite code expires on ${nextDate}.` : 'Invite code expiry cleared.')
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not update invite expiry date.'))
    } finally {
      setIsUpdatingInvite(false)
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="section-title">Invite Crew</h2>
            <p className="mt-0.5 text-[13px] text-[color:var(--app-muted)]">
              Share the code or link to add members directly.
            </p>
          </div>

          {canManageInvites && inviteInfo && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isUpdatingInvite}
                onClick={() => void handleToggleInviteEnabled(!inviteInfo.inviteEnabled)}
                className={FORM_BTN_SECONDARY}
              >
                {inviteInfo.inviteEnabled ? (
                  <>
                    <PauseCircle className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                    Pause Invites
                  </>
                ) : (
                  <>
                    <PlayCircle className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                    Resume Invites
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={isUpdatingInvite}
                onClick={() => void handleRegenerateInvite()}
                className={FORM_BTN_SECONDARY}
              >
                <RefreshCw className={isUpdatingInvite ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} aria-hidden="true" />
                Regenerate Code
              </button>
            </div>
          )}
        </div>

        {isInviteLoading && (
          <p className="text-[13px] text-[color:var(--app-muted)]">Loading invite details...</p>
        )}

        {isInviteError && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-red-500 bg-red-500/[0.08] px-3.5 py-2.5 text-[13px] text-red-600 dark:text-red-300">
            <span>Could not load invite details.</span>
            <button
              type="button"
              onClick={onRetryInvite}
              className="rounded-md border border-red-500/40 px-2.5 py-1 text-xs font-semibold hover:bg-red-500/15"
            >
              Retry
            </button>
          </div>
        )}

        {inviteInfo && (
          <div className="space-y-3">
            {!inviteInfo.inviteEnabled && (
              <div className="border-l-2 border-amber-500/70 bg-amber-500/[0.06] px-3.5 py-2 text-[12.5px] text-amber-700 dark:text-amber-300">
                Invites are currently paused. New crew cannot preview or join with this code until resumed.
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <CopyableField
                label="Project Code"
                value={inviteInfo.projectCode}
                feedbackLabel="Project code"
                monospace
              />
              <CopyableField
                label="Invite Link"
                value={inviteInfo.inviteLink}
                feedbackLabel="Invite link"
              />
            </div>

            {canManageInvites && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label
                  htmlFor="settings-invite-expiry"
                  className="text-[12px] font-medium text-[color:var(--app-muted)]"
                >
                  Optional Invite Expiry:
                </label>
                <input
                  id="settings-invite-expiry"
                  type="date"
                  value={currentExpiryInput}
                  disabled={isUpdatingInvite}
                  onChange={event => setExpiryDraft(event.target.value)}
                  className={`${SETTINGS_INPUT_CLASS} !h-8 !w-auto text-[12.5px]`}
                />
                <button
                  type="button"
                  disabled={isUpdatingInvite}
                  onClick={() => void handleApplyExpiry(currentExpiryInput)}
                  className={FORM_BTN_SECONDARY}
                >
                  Apply Expiry
                </button>
                {inviteInfo.inviteExpiresAt && (
                  <button
                    type="button"
                    disabled={isUpdatingInvite}
                    onClick={() => void handleApplyExpiry('')}
                    className="text-[12px] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <TaperedDivider />

      {canManageTeam ? (
        <TeamMembers projectId={projectId} />
      ) : (
        <div className="flex items-start gap-3 border-l-2 border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-recessed)] px-4 py-3.5">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--app-muted)]" aria-hidden="true" />
          <div>
            <h2 className="section-title">Team</h2>
            <p className="mt-0.5 text-[13px] text-[color:var(--app-muted)]">
              Team role management is limited to Executive Producers and Line Producers.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
