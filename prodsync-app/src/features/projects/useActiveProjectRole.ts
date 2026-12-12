import { useLocation } from 'react-router-dom'
import { useProject } from '@/context/ProjectContext'
import { usePreviewModeStore } from '@/features/auth/previewMode.store'

// Roles differ per project, so there is none to show on the Projects Hub or without a membership.
export function useActiveProjectRole() {
  const { pathname } = useLocation()
  const { activeProject, projectMembers } = useProject()
  const previewMember = usePreviewModeStore(state => state.previewMember)
  if (pathname === '/projects' || !activeProject) return null

  if (previewMember && previewMember.projectId === activeProject.id) {
    return { role: `${previewMember.role} (Preview)`, projectName: activeProject.name }
  }

  const role = projectMembers.find(member => member.projectId === activeProject.id)?.role
  return role ? { role, projectName: activeProject.name } : null
}
