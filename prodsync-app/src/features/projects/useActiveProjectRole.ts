import { useLocation } from 'react-router-dom'
import { useProject } from '@/context/ProjectContext'

// Roles differ per project, so there is none to show on the Projects Hub or without a membership.
export function useActiveProjectRole() {
  const { pathname } = useLocation()
  const { activeProject, projectMembers } = useProject()
  if (pathname === '/projects' || !activeProject) return null

  const role = projectMembers.find(member => member.projectId === activeProject.id)?.role
  return role ? { role, projectName: activeProject.name } : null
}
