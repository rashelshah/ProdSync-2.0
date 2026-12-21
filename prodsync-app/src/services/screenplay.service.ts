import { apiFetch, readApiJson } from '@/lib/api'
import type {
  DirectorNoteRecord,
  DirectorShotType,
  ReadScriptResponse,
  RevisionColor,
  SceneIntExt,
  SceneStatus,
  ScreenplayPermissions,
  ScreenplayScenesResponse,
  ScriptRevisionRecord,
  ScriptSceneDetailRecord,
  ScriptSceneRecord,
  UploadScriptResponse,
} from '@/modules/screenplay/types'

export const screenplayService = {
  async listScripts(projectId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scripts`)
    return readApiJson<{ scripts: ScriptRevisionRecord[]; permissions: ScreenplayPermissions }>(res)
  },

  async uploadScript(
    projectId: string,
    payload: {
      file: File
      draftLabel: string
      revisionColor: RevisionColor
      title?: string
    },
  ) {
    const formData = new FormData()
    formData.append('projectId', projectId)
    formData.append('file', payload.file)
    formData.append('draftLabel', payload.draftLabel)
    formData.append('revisionColor', payload.revisionColor)
    if (payload.title?.trim()) {
      formData.append('title', payload.title.trim())
    }

    const res = await apiFetch(`/projects/${projectId}/screenplay/upload`, {
      method: 'POST',
      body: formData,
    })
    return readApiJson<UploadScriptResponse>(res)
  },

  async setScriptLock(projectId: string, scriptId: string, isLocked: boolean) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scripts/${scriptId}/lock`, {
      method: 'PATCH',
      body: JSON.stringify({ isLocked }),
    })
    return readApiJson<{ script: ScriptRevisionRecord }>(res)
  },

  async deleteScript(projectId: string, scriptId: string) {
    const res = await apiFetch(`/projects/${projectId}/screenplay/scripts/${scriptId}`, {
      method: 'DELETE',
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
}
