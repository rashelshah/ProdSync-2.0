import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useAuthStore } from '@/features/auth/auth.store'
import { usePreviewModeStore } from '@/features/auth/previewMode.store'
import {
  canManageDirectorNotes,
  canManageScripts,
  canUpdateWorkingScene,
  canViewBudget,
} from '@/features/auth/role-capabilities'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import type {
  SceneStatus,
  ScreenplayPermissions,
  ScreenplayScenesResponse,
  ScriptSceneRecord,
} from '@/modules/screenplay/types'
import { formatSceneShortCode } from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'

export function useScreenplayData(explicitProjectId?: string | null) {
  const queryClient = useQueryClient()
  const authUser = useAuthStore(state => state.user)
  const previewMember = usePreviewModeStore(state => state.previewMember)
  const projectUser = useProjectUser()
  const { activeProject, activeProjectId } = useResolvedProjectContext()

  const projectId = explicitProjectId ?? activeProjectId ?? null
  const isOwner = Boolean(activeProject && authUser?.id && activeProject.ownerId === authUser.id && !previewMember)

  const scenesQuery = useQuery({
    queryKey: ['screenplay-scenes', projectId ?? 'none'],
    queryFn: () => screenplayService.listScenes(projectId!),
    enabled: Boolean(projectId),
    staleTime: 60_000,
  })

  const scriptsQuery = useQuery({
    queryKey: ['screenplay-scripts', projectId ?? 'none'],
    queryFn: () => screenplayService.listScripts(projectId!),
    enabled: Boolean(projectId),
    staleTime: 60_000,
  })

  const invalidateScreenplay = useCallback(async () => {
    if (!projectId) return
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['screenplay-scripts', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['screenplay-ai-budget', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['screenplay-notes', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['screenplay-scene-detail', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['locations', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['project-planning', projectId] }),
    ])
  }, [projectId, queryClient])

  const hasBudgetRole = isOwner || canViewBudget(projectUser)
  const fallbackPermissions: ScreenplayPermissions = {
    canManageScripts: isOwner || canManageScripts(projectUser),
    canUpdateWorkingScene: isOwner || canUpdateWorkingScene(projectUser),
    canManageDirectorNotes: isOwner || canManageDirectorNotes(projectUser),
    canTriggerAiBudget:
      isOwner || hasBudgetRole || projectUser?.projectRoleTitle === 'Director',
    canManageBudgetProposals: isOwner || hasBudgetRole,
  }

  const serverPermissions = scenesQuery.data?.permissions ?? scriptsQuery.data?.permissions
  const permissions: ScreenplayPermissions = previewMember
    ? fallbackPermissions
    : {
        canManageScripts: isOwner || Boolean(serverPermissions?.canManageScripts ?? fallbackPermissions.canManageScripts),
        canUpdateWorkingScene:
          isOwner || Boolean(serverPermissions?.canUpdateWorkingScene ?? fallbackPermissions.canUpdateWorkingScene),
        canManageDirectorNotes:
          isOwner || Boolean(serverPermissions?.canManageDirectorNotes ?? fallbackPermissions.canManageDirectorNotes),
        canTriggerAiBudget:
          isOwner || Boolean(serverPermissions?.canTriggerAiBudget ?? fallbackPermissions.canTriggerAiBudget),
        canManageBudgetProposals:
          isOwner || Boolean(serverPermissions?.canManageBudgetProposals ?? fallbackPermissions.canManageBudgetProposals),
      }

  const dismissSceneRevisionOptimistic = useCallback(
    async (sceneId: string) => {
      if (!projectId) return
      const cacheKey = ['screenplay-scenes', projectId] as const
      const previous = queryClient.getQueryData<ScreenplayScenesResponse>(cacheKey)
      if (previous) {
        queryClient.setQueryData<ScreenplayScenesResponse>(cacheKey, {
          ...previous,
          scenes: previous.scenes.map(item =>
            item.id === sceneId
              ? { ...item, revisionState: 'unchanged', revisedAfterWrap: false }
              : item,
          ),
        })
      }
      try {
        await screenplayService.dismissSceneRevision(projectId, sceneId)
        await queryClient.invalidateQueries({ queryKey: cacheKey })
      } catch (error) {
        if (previous) queryClient.setQueryData(cacheKey, previous)
        showError(resolveErrorMessage(error, 'Could not dismiss revision notice.'))
      }
    },
    [projectId, queryClient],
  )

  const updateSceneStatusOptimistic = useCallback(
    async (
      scene: ScriptSceneRecord,
      nextStatus: SceneStatus,
      options?: { silent?: boolean; demoteCurrentTo?: 'wrapped' | 'scheduled' },
    ) => {
      if (!projectId) return false
      const cacheKey = ['screenplay-scenes', projectId] as const
      const previousData = queryClient.getQueryData<ScreenplayScenesResponse>(cacheKey)

      if (previousData) {
        const nowIso = new Date().toISOString()
        const demoteTo = options?.demoteCurrentTo ?? 'wrapped'
        queryClient.setQueryData<ScreenplayScenesResponse>(cacheKey, {
          ...previousData,
          scenes: previousData.scenes.map(item => {
            if (item.id === scene.id) {
              return {
                ...item,
                status: nextStatus,
                wrappedAt: nextStatus === 'wrapped' ? nowIso : null,
                updatedAt: nowIso,
              }
            }
            if (nextStatus === 'in_progress' && item.status === 'in_progress') {
              return {
                ...item,
                status: demoteTo,
                wrappedAt: demoteTo === 'wrapped' ? nowIso : null,
                updatedAt: nowIso,
              }
            }
            return item
          }),
        })
      }

      try {
        await screenplayService.updateSceneStatus(projectId, scene.id, {
          status: nextStatus,
          demoteCurrentTo: options?.demoteCurrentTo,
        })
        await queryClient.invalidateQueries({ queryKey: cacheKey })
        if (!options?.silent) {
          const code = formatSceneShortCode(scene.sceneNumber)
          if (nextStatus === 'reshoot') {
            showSuccess(`${code} flagged for reshoot.`)
          } else if (nextStatus === 'in_progress') {
            showSuccess(`Now shooting ${code} (${scene.slugline}).`)
          } else if (nextStatus === 'wrapped') {
            showSuccess(`${code} marked wrapped.`)
          } else {
            showSuccess(`${code} status updated.`)
          }
        }
        return true
      } catch (error) {
        if (previousData) {
          queryClient.setQueryData(cacheKey, previousData)
        }
        showError(
          resolveErrorMessage(error, "Couldn't update scene status. Reverted to previous state.")
          || "Couldn't update scene status. Reverted to previous state.",
        )
        return false
      }
    },
    [projectId, queryClient],
  )

  return {
    projectId,
    activeProject,
    scenes: scenesQuery.data?.scenes ?? [],
    activeScript: scenesQuery.data?.activeScript ?? null,
    scripts: scriptsQuery.data?.scripts ?? [],
    permissions,
    isLoadingScenes: scenesQuery.isLoading,
    isLoadingScripts: scriptsQuery.isLoading,
    scenesError: scenesQuery.error,
    scriptsError: scriptsQuery.error,
    refetchScenes: scenesQuery.refetch,
    refetchScripts: scriptsQuery.refetch,
    invalidateScreenplay,
    updateSceneStatusOptimistic,
    dismissSceneRevisionOptimistic,
  }
}
