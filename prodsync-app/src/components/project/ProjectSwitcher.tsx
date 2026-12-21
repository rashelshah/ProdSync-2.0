import { useLocation, useNavigate } from 'react-router-dom'
import { ProjectPhaseControl } from '@/components/project/ProjectPhaseControl'
import { AppSelect } from '@/components/shared/AppSelect'
import { toProjectUser } from '@/features/auth/access-rules'
import { useAuthStore } from '@/features/auth/auth.store'
import { usePreviewModeStore } from '@/features/auth/previewMode.store'
import { useProjectsStore } from '@/features/projects/projects.store'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { formatProjectPhase, getPathAfterProjectSwitch } from '@/features/workflow/projectWorkflow'

export function ProjectSwitcher() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const user = useAuthStore(state => state.user)
  const setActiveProject = useProjectsStore(state => state.setActiveProject)
  const exitPreview = usePreviewModeStore(state => state.exitPreview)
  const { projects, projectMembers, activeProjectId, isLoadingProjectContext } = useResolvedProjectContext()
  const memberOf = (projectId: string) => projectMembers.find(member => member.projectId === projectId)

  // A planning or screenplay link can open a project other than the active one; show the project on screen.
  const planningId = pathname.match(/^\/projects\/([^/]+)\/(?:planning|screenplay)/)?.[1]
  const currentId = projects.some(project => project.id === planningId) ? planningId! : activeProjectId ?? ''

  const currentProject = projects.find(project => project.id === currentId)

  function switchProject(projectId: string) {
    const project = projects.find(item => item.id === projectId)
    if (!project || projectId === currentId) return
    const path = getPathAfterProjectSwitch(pathname, project, toProjectUser(user, memberOf(projectId)), project.ownerId === user?.id)
    // Preview belongs to a member of the old project; left on, it would keep blocking every change in the new one.
    exitPreview()
    setActiveProject(project.id, project.currency)
    if (path !== pathname) navigate(path)
  }

  return (
    <>
      <AppSelect
        className="pointer-events-auto w-full max-w-72"
        value={currentId}
        onChange={switchProject}
        disabled={projects.length === 0}
        placeholder={isLoadingProjectContext ? 'Loading projects...' : 'No projects yet'}
        searchPlaceholder="Find a project..."
        ariaLabel="Switch project"
        options={projects.map(project => ({
          value: project.id,
          label: project.name,
          description: [project.ownerId === user?.id ? 'Owner' : memberOf(project.id)?.role, formatProjectPhase(project.projectPhase)].filter(Boolean).join(' · '),
        }))}
      />
      {currentProject ? <ProjectPhaseControl key={currentProject.id} project={currentProject} bare /> : null}
    </>
  )
}
