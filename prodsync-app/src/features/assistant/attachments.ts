import { countLabel, normalizeSceneNumberKey, type RevisionColor, type UploadPreviewResponse } from '@/modules/screenplay/types'
import type { screenplayService } from '@/services/screenplay.service'
import type { wardrobeService } from '@/services/wardrobe.service'

// Files the user attaches in the assistant chat. They stay in the browser: the assistant sees a small copy of each
// photo and the name of a script, and the originals go through the same upload routes the app's own forms use.

export interface AttachedPhoto {
  file: File
  /** A small JPEG data URL for the assistant and the thumbnail, or null when this browser cannot open the format. */
  preview: string | null
}

export const MAX_PHOTOS = 5
const MB = 1024 * 1024
const PHOTO_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' }
const SCRIPT_TYPES = ['pdf', 'fdx', 'fountain', 'docx']
const SHEET_TYPES = ['xlsx', 'xls', 'csv']
const accept = (extensions: string[]) => extensions.map(extension => `.${extension}`).join(',')
export const SHEET_ACCEPT = accept(SHEET_TYPES)
export const PROJECT_ACCEPT = accept([...Object.keys(PHOTO_TYPES), ...SCRIPT_TYPES, ...SHEET_TYPES])

/** What a file is for, or why it cannot be attached. */
export function classifyFile(file: Pick<File, 'name' | 'size'>, hasProject: boolean): { kind: 'photo' | 'script' | 'sheet' } | { error: string } {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (SHEET_TYPES.includes(extension)) {
    return file.size > 25 * MB ? { error: 'That file is larger than 25 MB. Export just the budget tab as .csv and try again.' } : { kind: 'sheet' }
  }
  const kind = Object.keys(PHOTO_TYPES).includes(extension) ? 'photo' as const : SCRIPT_TYPES.includes(extension) ? 'script' as const : null
  if (extension === 'doc') return { error: 'Old .doc files cannot be read. Save the script as .docx or PDF and attach it again.' }
  if (!kind) return { error: `"${file.name}" cannot be attached. Use a photo (JPG, PNG, WebP, HEIC), a script (PDF, FDX, Fountain, DOCX) or a budget sheet (XLSX, CSV).` }
  if (!hasProject) return { error: 'Open a project first, then attach the photo or script.' }
  if (file.size === 0) return { error: `"${file.name}" is empty.` }
  if (kind === 'photo' && file.size > 10 * MB) return { error: `"${file.name}" is larger than 10 MB. Attach a smaller photo.` }
  if (kind === 'script' && file.size > 15 * MB) return { error: 'This script is larger than 15 MB. Export a compressed PDF or an .fdx file.' }
  return { kind }
}

/** Kept under the server's limit, so five photos fit in one message. */
const MAX_PREVIEW_CHARS = 160_000

export async function readPhoto(file: File): Promise<AttachedPhoto> {
  // Some browsers do not know HEIC and leave the type empty, which the upload route would refuse.
  const type = PHOTO_TYPES[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? file.type
  const original = file.type ? file : new File([file], file.name, { type })
  try {
    const image = await createImageBitmap(file)
    try {
      for (const side of [1024, 768, 512, 320]) {
        const scale = Math.min(1, side / Math.max(image.width, image.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        const context = canvas.getContext('2d')
        if (!context) break
        // JPEG has no transparency: without this, a cut-out costume would sit on black.
        context.fillStyle = '#fff'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        const preview = canvas.toDataURL('image/jpeg', 0.75)
        if (preview.length <= MAX_PREVIEW_CHARS) return { file: original, preview }
      }
    } finally {
      image.close()
    }
  } catch {
    // Not readable here. It can still be saved.
  }
  return { file: original, preview: null }
}

/** Tells the assistant what was attached, and which tool uses it. */
export function describeFiles(photos: AttachedPhoto[], script: File | null) {
  const lines: string[] = []
  if (photos.length > 0) {
    lines.push(`[The user attached ${countLabel(photos.length, 'photo', 'photos')}. Nothing is saved until save_wardrobe_photos is called.]`)
    photos.forEach((photo, index) => lines.push(`Photo ${index + 1}: ${photo.file.name.slice(0, 80)}${photo.preview ? '' : ' (this browser cannot show you this format, but it can be saved)'}`))
  }
  if (script) lines.push(`[The user attached a script file: ${script.name.slice(0, 120)}, ${Math.max(1, Math.round(script.size / 1024))} KB. Nothing is uploaded until upload_script is called.]`)
  return lines.join('\n')
}

export interface WardrobePhotosInput { photos?: number[]; scene_number?: string; character_name?: string; actor_name?: string; notes?: string }

/** Saves photos as a wardrobe continuity log, the wardrobe record that holds photos. Throws a message for the assistant. */
export async function saveWardrobePhotos(
  input: WardrobePhotosInput,
  photos: AttachedPhoto[],
  projectId: string,
  services: Pick<typeof screenplayService, 'listScenes'> & Pick<typeof wardrobeService, 'createContinuity'>,
) {
  if (photos.length === 0) throw new Error('No photo is attached. Ask the user to attach it with the paperclip button.')
  const numbers = input.photos?.length ? [...new Set(input.photos.map(Number))] : photos.map((_, index) => index + 1)
  const chosen = numbers.map(number => photos[number - 1])
  if (chosen.some(photo => !photo)) throw new Error(`Only photos 1 to ${photos.length} are attached.`)
  const sceneNumber = String(input.scene_number ?? '').trim()
  const characterName = String(input.character_name ?? '').trim()
  if (!sceneNumber || !characterName) throw new Error('A scene number and a character name are required. Ask the user for what is missing.')

  const { scenes } = await services.listScenes(projectId)
  const scene = scenes.find(item => normalizeSceneNumberKey(item.sceneNumber) === normalizeSceneNumberKey(sceneNumber))
  if (scenes.length > 0 && !scene) {
    throw new Error(`Scene ${sceneNumber} is not in the script. Ask the user which scene it is. Scenes: ${scenes.slice(0, 80).map(item => item.sceneNumber).join(', ')}.`)
  }
  await services.createContinuity({
    projectId,
    sceneNumber: scene?.sceneNumber ?? sceneNumber,
    sceneId: scene?.id ?? null,
    characterName,
    actorName: input.actor_name?.trim() || undefined,
    notes: input.notes?.trim().slice(0, 2000) || undefined,
    images: chosen.map(photo => photo.file),
  })
  return `Saved ${countLabel(chosen.length, 'photo', 'photos')} in Wardrobe, Continuity: scene ${scene?.sceneNumber ?? sceneNumber}, ${characterName}.`
}

export interface ScriptInput { draft_label?: string; title?: string; revision_color?: RevisionColor; mode?: 'merge' | 'replace'; run_ai_budget?: boolean }

/**
 * Uploads the attached script. `review` shows the user what changed and answers whether they applied it.
 * `confirmReplace` asks the user before scenes are cleared: the assistant's word that they agreed is not enough.
 */
export async function uploadAttachedScript(
  input: ScriptInput,
  script: File | null,
  projectId: string,
  service: Pick<typeof screenplayService, 'listScripts' | 'listScenes' | 'uploadDraft' | 'runAiBudget'>,
  review: (preview: UploadPreviewResponse) => Promise<boolean>,
  confirmReplace: (sceneCount: number) => boolean,
): Promise<{ applied: boolean; message: string }> {
  if (!script) throw new Error('No script is attached. Ask the user to attach a PDF, FDX, Fountain or DOCX file with the paperclip button.')
  const [{ scripts }, { scenes }] = await Promise.all([service.listScripts(projectId), service.listScenes(projectId)])
  const replace = input.mode === 'replace' && scenes.length > 0
  if (replace && !confirmReplace(scenes.length)) {
    return { applied: false, message: 'The app asked the user to confirm clearing the scenes and they said no, so nothing was uploaded and all scenes were kept. Do not ask them to confirm again.' }
  }
  const draftLabel = input.draft_label?.trim().slice(0, 80) || `Draft ${scripts.length + 1}`
  const outcome = await service.uploadDraft(projectId, {
    file: script,
    draftLabel,
    revisionColor: input.revision_color ?? 'white',
    title: input.title?.trim().slice(0, 160) || undefined,
    importMode: replace ? 'replace' : 'merge',
  }, scenes.length > 0)

  // Started here rather than left to the assistant, so "upload this and run it" is one dependable step.
  const run = async () => {
    if (!input.run_ai_budget) return ''
    try {
      const { message } = await service.runAiBudget(projectId)
      return ` AI budget: ${message} It works in the background and the items appear in the AI Budget Proposals tab for review.`
    } catch (error) {
      return ` The AI budget did not start: ${error instanceof Error ? error.message : 'unknown error'}`
    }
  }

  if ('review' in outcome) {
    const { conflictsCount, newCount, missingCount, unchangedCount } = outcome.review.summary
    const found = `${conflictsCount} changed, ${newCount} new, ${missingCount} missing and ${unchangedCount} unchanged scenes`
    return await review(outcome.review)
      ? { applied: true, message: `The user reviewed ${found} and applied ${draftLabel}. It is now the active script.${await run()}` }
      : { applied: false, message: `The review showed ${found}. The user cancelled it, so nothing was uploaded.` }
  }
  return { applied: true, message: `Uploaded ${draftLabel}: ${countLabel(outcome.uploaded.summary.totalScenes, 'scene', 'scenes')}${outcome.unchanged ? ', none of them changed' : replace ? ', replacing the earlier scenes' : ''}. It is now the active script.${await run()}` }
}
