import { apiFetch, readApiJson } from '@/lib/api'
import type {
  AiBudgetDepartment,
  AiBudgetJobProgress,
  AiBudgetProposalRecord,
  AiBudgetQuotaStatus,
  AiBudgetSummaryResponse,
  BudgetRateCardItem,
  DirectorNoteRecord,
  DirectorShotType,
  ReadScriptResponse,
  RevisionColor,
  SceneIntExt,
  SceneStatus,
  ScreenplayPermissions,
  ScreenplayScenesResponse,
  ScriptDeleteImpact,
  ScriptRevisionRecord,
  ScriptSceneDetailRecord,
  ScriptSceneRecord,
  UploadCommitPayload,
  UploadPreviewResponse,
  UploadScriptResponse,
} from '@/modules/screenplay/types'

interface UploadDraftPayload {
  file: File
  draftLabel: string
  revisionColor: RevisionColor
  title?: string
  importMode?: 'merge' | 'replace'
}

export const screenplayService = {
  async listScripts(projectId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scripts`)
    return readApiJson<{ scripts: ScriptRevisionRecord[]; permissions: ScreenplayPermissions }>(res)
  },

  async uploadScript(
    projectId: string,
    payload: UploadDraftPayload,
  ) {
    const formData = new FormData()
    formData.append('projectId', projectId)
    formData.append('file', payload.file)
    formData.append('draftLabel', payload.draftLabel)
    formData.append('revisionColor', payload.revisionColor)
    if (payload.importMode) {
      formData.append('importMode', payload.importMode)
    }
    if (payload.title?.trim()) {
      formData.append('title', payload.title.trim())
    }

    const res = await apiFetch(`/projects/${projectId}/screenplay/upload`, {
      method: 'POST',
      body: formData,
    })
    return readApiJson<UploadScriptResponse>(res)
  },

  async previewUpload(
    projectId: string,
    payload: UploadDraftPayload,
  ) {
    const formData = new FormData()
    formData.append('projectId', projectId)
    formData.append('file', payload.file)
    formData.append('draftLabel', payload.draftLabel)
    formData.append('revisionColor', payload.revisionColor)
    if (payload.importMode) {
      formData.append('importMode', payload.importMode)
    }
    if (payload.title?.trim()) {
      formData.append('title', payload.title.trim())
    }

    const res = await apiFetch(`/projects/${projectId}/screenplay/upload/preview`, {
      method: 'POST',
      body: formData,
    })
    return readApiJson<UploadPreviewResponse>(res)
  },

  async commitUpload(projectId: string, payload: UploadCommitPayload) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/upload/commit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return readApiJson<UploadScriptResponse>(res)
  },

  /**
   * Uploads a draft. When it changes scenes the project already has, nothing is saved and `review` holds what the
   * user must decide about in the review window.
   */
  async uploadDraft(
    projectId: string,
    payload: UploadDraftPayload,
    hasScenes: boolean,
  ): Promise<{ review: UploadPreviewResponse } | { uploaded: UploadScriptResponse; unchanged: boolean }> {
    if (hasScenes && payload.importMode !== 'replace') {
      const preview = await screenplayService.previewUpload(projectId, { ...payload, importMode: 'merge' })
      const { conflictsCount, newCount, missingCount } = preview.summary
      if (preview.stagingId) {
        if (!preview.directCommitRecommended && conflictsCount + newCount + missingCount > 0) return { review: preview }
        const uploaded = await screenplayService.commitUpload(projectId, {
          stagingId: preview.stagingId,
          importMode: 'merge',
          resolutions: { conflicts: [], newScenes: [], missingScenes: [] },
        })
        return { uploaded, unchanged: true }
      }
    }
    return { uploaded: await screenplayService.uploadScript(projectId, payload), unchanged: false }
  },

  async cancelStagingUpload(projectId: string, stagingId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/upload/staging/${stagingId}`, {
      method: 'DELETE',
    })
    return readApiJson<{ ok: boolean }>(res)
  },

  async setScriptLock(projectId: string, scriptId: string, isLocked: boolean) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scripts/${scriptId}/lock`, {
      method: 'PATCH',
      body: JSON.stringify({ isLocked }),
    })
    return readApiJson<{ script: ScriptRevisionRecord }>(res)
  },

  async getScriptDeleteImpact(projectId: string, scriptId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scripts/${scriptId}/delete-impact`)
    return readApiJson<{ impact: ScriptDeleteImpact }>(res)
  },

  async deleteScript(
    projectId: string,
    scriptId: string,
    mode: 'file_only' | 'reset_scenes' = 'file_only',
  ) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scripts/${scriptId}?mode=${mode}`, {
      method: 'DELETE',
    })
    return readApiJson<{
      ok: boolean
      mode: 'file_only' | 'reset_scenes'
      wasActive: boolean
      clearedScenesCount: number
      clearedProposalsCount: number
      promotedScriptId: string | null
    }>(res)
  },

  async dismissSceneRevision(projectId: string, sceneId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scenes/${sceneId}/revision`, {
      method: 'PATCH',
      body: JSON.stringify({ revisionState: 'unchanged', revisedAfterWrap: false }),
    })
    return readApiJson<{ ok: boolean }>(res)
  },

  async readScript(projectId: string, scriptId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scripts/${scriptId}/read`)
    return readApiJson<ReadScriptResponse>(res)
  },

  async getScriptDownloadUrl(projectId: string, scriptId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scripts/${scriptId}/download`)
    return readApiJson<{ signedUrl: string; expiresInSeconds: number; fileName: string }>(res)
  },

  async listScenes(projectId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scenes`)
    return readApiJson<ScreenplayScenesResponse>(res)
  },

  async readScene(projectId: string, sceneId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scenes/${sceneId}/read`)
    return readApiJson<{ scene: ScriptSceneDetailRecord }>(res)
  },

  async createScene(
    projectId: string,
    payload: {
      sceneNumber: string
      slugline: string
      intExt?: SceneIntExt
      locationName?: string | null
      timeOfDay?: string | null
      actLabel?: string | null
      shootDay?: string | null
      characters?: string[]
      pageEighths?: number
      synopsis?: string | null
      body?: string | null
      status?: SceneStatus
    },
  ) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scenes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return readApiJson<{ scene: ScriptSceneRecord }>(res)
  },

  async updateScene(
    projectId: string,
    sceneId: string,
    payload: {
      sceneNumber?: string
      sortOrder?: number
      slugline?: string
      intExt?: SceneIntExt
      locationName?: string | null
      timeOfDay?: string | null
      actLabel?: string | null
      shootDay?: string | null
      characters?: string[]
      pageEighths?: number
      synopsis?: string | null
      body?: string | null
    },
  ) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scenes/${sceneId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
    return readApiJson<{ scene: ScriptSceneRecord }>(res)
  },

  async updateSceneStatus(
    projectId: string,
    sceneId: string,
    payload: {
      status: SceneStatus
      demoteCurrentTo?: 'wrapped' | 'scheduled'
    },
  ) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scenes/${sceneId}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
    return readApiJson<{
      scene: ScriptSceneRecord
      demotedSceneId: string | null
      targetPreviousStatus: SceneStatus
    }>(res)
  },

  async advanceWorkingScene(projectId: string, nextSceneId?: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/timeline/advance`, {
      method: 'POST',
      body: JSON.stringify(nextSceneId ? { nextSceneId } : {}),
    })
    return readApiJson<{
      wrappedScene: ScriptSceneRecord | null
      nextScene: ScriptSceneRecord | null
    }>(res)
  },

  async listNotes(projectId: string, sceneId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scenes/${sceneId}/notes`)
    return readApiJson<{ notes: DirectorNoteRecord[]; permissions: ScreenplayPermissions }>(res)
  },

  async createNote(
    projectId: string,
    sceneId: string,
    payload: {
      shotNumber?: string | null
      shotType?: DirectorShotType | null
      lensNotes?: string | null
      note: string
      isCompleted?: boolean
    },
  ) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scenes/${sceneId}/notes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return readApiJson<{ note: DirectorNoteRecord }>(res)
  },

  async updateNote(
    projectId: string,
    sceneId: string,
    noteId: string,
    payload: {
      shotNumber?: string | null
      shotType?: DirectorShotType | null
      lensNotes?: string | null
      note?: string
      isCompleted?: boolean
    },
  ) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scenes/${sceneId}/notes/${noteId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
    return readApiJson<{ note: DirectorNoteRecord }>(res)
  },

  async deleteNote(projectId: string, sceneId: string, noteId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scenes/${sceneId}/notes/${noteId}`, {
      method: 'DELETE',
    })
    return readApiJson<{ ok: boolean }>(res)
  },

  async runAiBudget(projectId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/ai-budget/run`, {
      method: 'POST',
    })
    return readApiJson<{
      alreadyUpToDate: boolean
      alreadyRunning?: boolean
      job: AiBudgetJobProgress | null
      message: string
      quota: AiBudgetQuotaStatus
    }>(res)
  },

  async retrySceneAiBudget(projectId: string, sceneId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/ai-budget/scene/${sceneId}/retry`, {
      method: 'POST',
    })
    return readApiJson<{ job: AiBudgetJobProgress; quota: AiBudgetQuotaStatus }>(res)
  },

  async getAiBudgetJob(projectId: string, jobId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/ai-budget/jobs/${jobId}`)
    return readApiJson<{ job: AiBudgetJobProgress }>(res)
  },

  async listAiBudgetProposals(projectId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/ai-budget/proposals`)
    return readApiJson<AiBudgetSummaryResponse>(res)
  },

  async countPendingAiBudgetProposals(projectId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/ai-budget/pending-count`)
    return readApiJson<{ pendingCount: number; canReview: boolean }>(res)
  },

  async createManualProposal(
    projectId: string,
    payload: {
      department: AiBudgetDepartment
      itemName: string
      quantity: number
      unitLabel: string
      unitPrice: number
      sceneIds: string[]
      aiReasoning?: string | null
    },
  ) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/ai-budget/proposals`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return readApiJson<{ proposal: AiBudgetProposalRecord }>(res)
  },

  async updateProposal(
    projectId: string,
    proposalId: string,
    payload: {
      department?: AiBudgetDepartment
      itemName?: string
      quantity?: number
      unitLabel?: string
      unitPrice?: number
      sceneIds?: string[]
    },
  ) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/ai-budget/proposals/${proposalId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
    return readApiJson<{ proposal: AiBudgetProposalRecord }>(res)
  },

  async approveProposals(projectId: string, proposalIds: string[]) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/ai-budget/proposals/approve`, {
      method: 'POST',
      body: JSON.stringify({ proposalIds }),
    })
    return readApiJson<{ approvedCount: number; summary: AiBudgetSummaryResponse }>(res)
  },

  async rejectProposals(projectId: string, proposalIds: string[]) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/ai-budget/proposals/reject`, {
      method: 'POST',
      body: JSON.stringify({ proposalIds }),
    })
    return readApiJson<{ rejectedCount: number; summary: AiBudgetSummaryResponse }>(res)
  },

  async getRateCard(projectId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/rate-card`)
    return readApiJson<{ items: BudgetRateCardItem[]; permissions: ScreenplayPermissions }>(res)
  },

  async updateRateCard(
    projectId: string,
    items: Array<{
      department: AiBudgetDepartment
      itemKey: string
      label: string
      unitLabel: string
      currency: 'INR' | 'USD' | 'EUR'
      unitPrice: number
    }>,
  ) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/rate-card`, {
      method: 'PUT',
      body: JSON.stringify({ items }),
    })
    return readApiJson<{ items: BudgetRateCardItem[] }>(res)
  },
}
