import { Lock } from 'lucide-react'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import type { ProjectInviteInfo } from '@/services/projects.service'
import { TeamMembers } from '../views/TeamMembers'
import { CopyableField } from './SettingsControls'

interface TeamAccessTabProps {
  projectId: string
  inviteInfo?: ProjectInviteInfo
  isInviteLoading: boolean
  isInviteError: boolean
  onRetryInvite: () => void
  canManageTeam: boolean
}

export function TeamAccessTab({
  projectId,
  inviteInfo,
  isInviteLoading,
  isInviteError,
  onRetryInvite,
  canManageTeam,
}: TeamAccessTabProps) {
  return (
    <div className="space-y-5">
      <div>
        <div className="mb-3">
          <h2 className="section-title">Invite Crew</h2>
          <p className="mt-0.5 text-[13px] text-[color:var(--app-muted)]">
            Share the code or link to add members directly.
          </p>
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
