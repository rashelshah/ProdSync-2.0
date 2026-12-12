import { useMemo } from 'react'
import { useProject } from '@/context/ProjectContext'
import { toProjectUser } from '@/features/auth/access-rules'
import { useAuthStore } from '@/features/auth/auth.store'
import {
  getEffectiveAllowedModules,
  getRoleAccessRole,
  loadMemberPermissions,
} from '@/features/auth/permissionsAdapter'
import { usePreviewModeStore } from '@/features/auth/previewMode.store'
import type { ProjectDepartment } from '@/types'

/** The signed-in user with their role on the active project; or simulated user in Preview Mode. */
export function useProjectUser() {
  const user = useAuthStore(state => state.user)
  const { activeProjectId, projectMembers } = useProject()
  const previewMember = usePreviewModeStore(state => state.previewMember)
  const permissionsRevision = usePreviewModeStore(state => state.permissionsRevision)
  const member = projectMembers.find(item => item.projectId === activeProjectId)

  return useMemo(() => {
    void permissionsRevision
    if (previewMember && activeProjectId && previewMember.projectId === activeProjectId && user) {
      const profile = loadMemberPermissions(activeProjectId, previewMember.userId, previewMember.role)
      const effectiveModules = getEffectiveAllowedModules(profile)
      return {
        ...user,
        id: previewMember.userId,
        name: previewMember.name,
        role: getRoleAccessRole(previewMember.role),
        projectRoleTitle: previewMember.role,
        departmentId: (previewMember.department as ProjectDepartment | undefined) ?? 'production',
        modules: effectiveModules,
        budgetTotalsOverride: profile.guardrails.budgetTotals,
      }
    }

    return toProjectUser(user, member)
  }, [activeProjectId, member, permissionsRevision, previewMember, user])
}
