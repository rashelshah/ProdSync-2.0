import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { EmptyState, PageLoader } from '@/components/system/SystemStates'
import { invalidateProjectData } from '@/context/project-sync'
import { useAuthStore } from '@/features/auth/auth.store'
import { useProjectsStore } from '@/features/projects/projects.store'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { postService } from '@/services/post.service'
import { formatDate } from '@/utils'

export function PostInviteView() {
  const { token = '' } = useParams<{ token: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const userId = useAuthStore(state => state.user?.id)
  const setActiveProject = useProjectsStore(state => state.setActiveProject)

  const invite = useQuery({
    queryKey: ['post-invite', token],
    queryFn: () => postService.previewInvite(token),
    retry: false,
    // Joining uses the link up and reopens this page for a moment, so checking again would report it as expired.
    staleTime: Infinity,
  })
  const accept = useMutation({
    mutationFn: () => postService.acceptInvite(token),
    onSuccess: async ({ projectId }) => {
      // The project has to be in the list before it can be opened.
      await invalidateProjectData(queryClient, { userId })
      setActiveProject(projectId)
      showSuccess('You have joined Post Production.')
      navigate('/post', { replace: true })
    },
    onError: error => showError(resolveErrorMessage(error, 'Could not join.')),
  })

  if (invite.isLoading) return <PageLoader open message="Checking your invite..." />

  if (!invite.data) {
    return (
      <div className="page-shell">
        <EmptyState icon="link_off" title="Invite unavailable" description={resolveErrorMessage(invite.error, 'This invite could not be opened.')} />
      </div>
    )
  }

  const { projectName, title, vendorName, expiresAt } = invite.data
  return (
    <div className="page-shell flex min-h-[70vh] items-center justify-center">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="space-y-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">Post Production invite</p>
          <h1 className="text-2xl font-semibold tracking-tight text-[color:var(--app-text)]">{projectName}</h1>
          <p className="text-[14px] text-[color:var(--app-text-secondary)]">
            You are joining as <strong>{title}</strong>{vendorName ? <> for <strong>{vendorName}</strong></> : null}.
          </p>
        </div>
        <p className="text-[12.5px] text-[color:var(--app-muted)]">
          This link works once, until {formatDate(expiresAt)}. You will see only what your role needs on this project.
        </p>
        <div className="flex justify-center gap-2.5">
          <button type="button" className={FORM_BTN_SECONDARY} disabled={accept.isPending} onClick={() => navigate('/projects')}>Not now</button>
          <button type="button" className={FORM_BTN_PRIMARY} disabled={accept.isPending} onClick={() => accept.mutate()}>
            {accept.isPending ? 'Joining...' : 'Join project'}
          </button>
        </div>
      </div>
    </div>
  )
}
