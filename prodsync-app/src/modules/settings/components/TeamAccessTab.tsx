import { Lock } from 'lucide-react'
import { Surface } from '@/components/shared/Surface'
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
    <div className="space-y-6">
      <Surface variant="table" padding="lg">
        <div className="mb-5">
          <h2 className="section-title">Invite Crew</h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Share the code or link to add members directly.
          </p>
        </div>

        {isInviteLoading && (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Loading invite details...
          </p>
        )}

        {isInviteError && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
            <span>Could not load invite details.</span>
            <button
              type="button"
              onClick={onRetryInvite}
              className="rounded-md border border-red-300 px-3 py-1 text-xs font-semibold hover:bg-red-100 dark:border-red-500/30 dark:hover:bg-red-500/20"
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
      </Surface>

      {canManageTeam ? (
        <TeamMembers projectId={projectId} />
      ) : (
        <Surface variant="table" padding="lg">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
            <div>
              <h2 className="section-title">Team</h2>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                Team role management is limited to Executive Producers and Line Producers.
              </p>
            </div>
          </div>
        </Surface>
      )}
    </div>
  )
}

