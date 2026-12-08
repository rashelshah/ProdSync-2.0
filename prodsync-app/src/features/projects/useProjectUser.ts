import { useMemo } from 'react'
import { useProject } from '@/context/ProjectContext'
import { toProjectUser } from '@/features/auth/access-rules'
import { useAuthStore } from '@/features/auth/auth.store'

/** The signed-in user with their role on the active project; null when they are not a member of one. */
export function useProjectUser() {
  const user = useAuthStore(state => state.user)
  const { activeProjectId, projectMembers } = useProject()
  const member = projectMembers.find(item => item.projectId === activeProjectId)

  return useMemo(() => toProjectUser(user, member), [user, member])
}
