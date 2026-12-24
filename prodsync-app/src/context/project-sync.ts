import type { QueryClient } from '@tanstack/react-query'
import type { ProjectPhase, ProjectRecord } from '@/types'

/** Shows a saved phase everywhere at once, without waiting for a refetch. */
export function setCachedProjectPhase(queryClient: QueryClient, projectId: string, projectPhase: ProjectPhase) {
  queryClient.setQueryData<ProjectRecord | null>(['project', projectId], project => project && { ...project, projectPhase })
  queryClient.setQueriesData<{ projects: ProjectRecord[] }>({ queryKey: ['accessible-projects'] }, current => current && {
    ...current,
    projects: current.projects.map(project => project.id === projectId ? { ...project, projectPhase } : project),
  })
}

export async function invalidateProjectData(
  queryClient: QueryClient,
  options?: {
    projectId?: string | null
    userId?: string | null
  },
) {
  const tasks: Array<Promise<unknown>> = []
  const { projectId, userId } = options ?? {}

  if (projectId) {
    const projectScopedKeys: Array<readonly unknown[]> = [
      ['project', projectId],
      ['project-progress', projectId],
      ['project-planning', projectId],
      ['project-phase-history', projectId],
      ['budget-allocations', projectId],
      ['budget-history', projectId],
      ['report-summary', projectId],
      ['reports-summary', projectId],
      ['reports-burn-chart', projectId],
      ['reports-departments', projectId],
      ['reports-alerts', projectId],
      ['alerts', projectId],
      ['activity', projectId],
      ['pending-approvals', projectId],
      ['approval-history', projectId],
      ['approvals-kpis', projectId],
      ['crew-dashboard', projectId],
      ['crew-attendance-history', projectId],
      ['crew-location', projectId],
      ['crew', projectId],
      ['ot-groups', projectId],
      ['trips', projectId],
      ['fuel-logs', projectId],
      ['vehicles', projectId],
      ['gps-logs', projectId],
      ['tracking-live', projectId],
      ['transport-alerts', projectId],
      ['transport-drivers', projectId],
      ['art-expenses', projectId],
      ['art-props', projectId],
      ['art-sets', projectId],
      ['art-budget', projectId],
      ['art-alerts', projectId],
      ['actors-juniors', projectId],
      ['actors-call-sheets', projectId],
      ['actors-payments', projectId],
      ['actors-looks', projectId],
      ['actors-alerts', projectId],
      ['post', projectId],
      ['screenplay-scenes', projectId],
      ['screenplay-scripts', projectId],
      ['screenplay-script-read', projectId],
      ['screenplay-scene-detail', projectId],
      ['screenplay-notes', projectId],
      ['screenplay-ai-budget', projectId],
      // Departments that show scene tags.
      ['locations', projectId],
      ['locations-dashboard', projectId],
      ['location-detail', projectId],
      ['transport-trips', projectId],
      ['wardrobe-continuity', projectId],
      ['wardrobe-inventory', projectId],
      ['camera-requests', projectId],
      ['camera-wishlist', projectId],
    ]

    for (const queryKey of projectScopedKeys) {
      tasks.push(queryClient.invalidateQueries({ queryKey }))
    }
  }

  if (userId) {
    tasks.push(queryClient.invalidateQueries({ queryKey: ['accessible-projects', userId] }))
  }

  tasks.push(
    queryClient.invalidateQueries({ queryKey: ['discoverable-projects'] }),
    queryClient.invalidateQueries({ queryKey: ['project-join-requests'] }),
  )

  await Promise.all(tasks)
}

