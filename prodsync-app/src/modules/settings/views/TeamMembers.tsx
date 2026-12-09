import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Surface } from '@/components/shared/Surface'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { projectsService } from '@/services/projects.service'
import { cn } from '@/utils'
import type { ProjectRequestedRole, ProjectTeamMember } from '@/types'

const ROLES: ProjectRequestedRole[] = [
  'Executive Producer', 'Line Producer', 'Production Manager', 'Production Coordinator', '1st AD', 'DOP', '1st AC',
  'Camera Operator', 'Data Wrangler', 'Art Director', 'Art Assistant', 'Transport Captain', 'Driver', 'Editor', 'Colorist',
  'Costume Supervisor', 'Wardrobe Stylist', 'Actor Coordinator', 'Junior Artist Coordinator', 'Crew Member',
]
const PRODUCER_ROLES: ProjectRequestedRole[] = ['Executive Producer', 'Line Producer']

/** Who is on the project, what they do, and the way to change or end it. Producers only. */
export function TeamMembers({ projectId, mobile = false }: { projectId: string; mobile?: boolean }) {
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<ProjectTeamMember | null>(null)
  const queryKey = ['project-members', projectId]
  const { data, isLoading, isError } = useQuery({ queryKey, queryFn: () => projectsService.getMembers(projectId) })

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey }),
    queryClient.invalidateQueries({ queryKey: ['projects'] }),
  ])

  const changeRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: ProjectRequestedRole }) => projectsService.changeMemberRole(projectId, userId, role),
    onSuccess: async (_result, { role }) => { setSelected(null); await refresh(); showSuccess(`Role changed to ${role}.`) },
    onError: error => showError(resolveErrorMessage(error, 'Could not change the role.')),
  })
  const remove = useMutation({
    mutationFn: (userId: string) => projectsService.removeMember(projectId, userId),
    onSuccess: async () => { setSelected(null); await refresh(); showSuccess('Removed from the project.') },
    onError: error => showError(resolveErrorMessage(error, 'Could not remove this person.')),
  })

  const members = data?.members ?? []
  const roles = data?.canAssignProducerRoles ? ROLES : ROLES.filter(role => !PRODUCER_ROLES.includes(role))

  const intro = 'Change what someone can open by changing their role, or remove them. Changes take effect immediately. Only the project owner can change or remove another producer.'
  const Shell = mobile ? MobileCard : DesktopCard

  return (
    <Shell>
      <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">{intro}</p>

      {isLoading && <p className="text-sm text-zinc-500">Loading the team...</p>}
      {isError && <p className="text-sm text-red-500">Could not load the team.</p>}

      <ul className="divide-y divide-zinc-200 dark:divide-white/10">
        {members.map(member => (
          <li key={member.userId}>
            <button
              type="button"
              disabled={!member.canManage}
              onClick={() => setSelected(member)}
              className="flex min-h-[56px] w-full items-center gap-3 py-3 text-left disabled:cursor-default"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                  {member.name}
                  {member.isYou && <span className="ml-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">You</span>}
                  {member.isOwner && <span className="ml-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-orange-500">Owner</span>}
                </p>
                <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{member.role}{member.email ? ` · ${member.email}` : ''}</p>
              </div>
              {member.canManage && (
                <span className="flex shrink-0 items-center gap-1 rounded-full border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 dark:border-white/10 dark:text-zinc-200">
                  Manage <span className="material-symbols-outlined text-[16px]">chevron_right</span>
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>

      {selected && (
        <MemberSheet
          key={selected.userId}
          member={selected}
          roles={roles}
          busy={changeRole.isPending || remove.isPending}
          onClose={() => setSelected(null)}
          onSave={role => changeRole.mutate({ userId: selected.userId, role })}
          onRemove={() => remove.mutate(selected.userId)}
        />
      )}
    </Shell>
  )
}

// The phone layout's own card, the same one the Project Invite block uses.
function MobileCard({ children }: { children: ReactNode }) {
  return (
    <section className="mt-6 space-y-3">
      <h2 className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-500 dark:text-zinc-300">TEAM</h2>
      <div className="rounded-[20px] border border-zinc-200 bg-zinc-50 p-4 shadow-sm dark:border-white/5 dark:bg-zinc-900">{children}</div>
    </section>
  )
}

function DesktopCard({ children }: { children: ReactNode }) {
  return (
    <Surface variant="table" padding="lg" className="mt-6">
      <p className="section-title mb-2">Team</p>
      {children}
    </Surface>
  )
}

/** Bottom sheet on phones, centred dialog on larger screens. */
function MemberSheet({ member, roles, busy, onClose, onSave, onRemove }: {
  member: ProjectTeamMember
  roles: ProjectRequestedRole[]
  busy: boolean
  onClose: () => void
  onSave: (role: ProjectRequestedRole) => void
  onRemove: () => void
}) {
  const [role, setRole] = useState<ProjectRequestedRole>(member.role)
  const [confirmRemove, setConfirmRemove] = useState(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  // Same look as the app's other mobile sheets (SectionSelectorSheet). In a portal so no parent's
  // transform or blur can trap the overlay inside the card.
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center px-3 py-4 sm:items-center sm:px-4" role="dialog" aria-modal="true" aria-label={`Manage ${member.name}`}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-zinc-950/70 backdrop-blur-md" onClick={() => !busy && onClose()} />
      <Surface variant="raised" padding="none" className="relative z-10 flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-[30px] border-zinc-200 dark:border-zinc-800">
        <div className="shrink-0 border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-zinc-500 dark:text-zinc-400">Team</p>
              <h2 className="mt-1 truncate text-lg font-semibold tracking-[-0.03em] text-zinc-900 dark:text-white">{member.name}</h2>
              <p className="mt-1 truncate text-sm leading-6 text-zinc-500 dark:text-zinc-400">{member.email ? `${member.email} · ` : ''}{member.role}</p>
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              disabled={busy}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-zinc-50 text-zinc-600 transition hover:border-orange-200 hover:bg-orange-50 hover:text-orange-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-orange-500/20 dark:hover:bg-orange-500/10 dark:hover:text-orange-300"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        </div>

        {confirmRemove ? (
          <div className="px-5 py-4">
            <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-300">
              Remove <strong className="text-zinc-900 dark:text-white">{member.name}</strong> from this project? They lose access straight away and must ask to join again. Their past records stay.
            </p>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
            <div role="radiogroup" aria-label="Role" className="space-y-2">
              {roles.map(option => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={role === option}
                  ref={element => { if (element && option === member.role && !element.dataset.seen) { element.dataset.seen = '1'; element.scrollIntoView({ block: 'center' }) } }}
                  onClick={() => setRole(option)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-3xl border px-4 py-4 text-left text-sm font-semibold transition',
                    role === option
                      ? 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/20 dark:bg-orange-500/10 dark:text-orange-300'
                      : 'border-zinc-200 bg-white text-zinc-900 hover:border-orange-200 hover:bg-orange-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-white dark:hover:border-orange-500/20 dark:hover:bg-orange-500/10',
                  )}
                >
                  {option}
                  {role === option && <span className="material-symbols-outlined text-[18px] text-orange-500">check</span>}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="shrink-0 space-y-2 border-t border-zinc-200 px-5 py-4 dark:border-zinc-800">
          {confirmRemove ? (
            <>
              <button type="button" disabled={busy} onClick={onRemove} className="w-full rounded-full bg-red-500 py-3.5 text-sm font-bold uppercase tracking-widest text-white disabled:opacity-50">
                {busy ? 'Removing...' : 'Yes, remove'}
              </button>
              <button type="button" disabled={busy} onClick={() => setConfirmRemove(false)} className="w-full rounded-full py-3 text-sm font-semibold text-zinc-600 dark:text-zinc-300">Cancel</button>
            </>
          ) : (
            <>
              <button type="button" disabled={busy || role === member.role} onClick={() => onSave(role)} className="w-full rounded-full bg-orange-500 py-3.5 text-sm font-bold uppercase tracking-widest text-white shadow-lg shadow-orange-500/20 disabled:opacity-40 disabled:shadow-none">
                {busy ? 'Saving...' : 'Save role'}
              </button>
              <button type="button" disabled={busy} onClick={() => setConfirmRemove(true)} className="w-full rounded-full py-3 text-sm font-semibold text-red-600 dark:text-red-400">Remove from project</button>
            </>
          )}
        </div>
      </Surface>
    </div>,
    document.body,
  )
}
