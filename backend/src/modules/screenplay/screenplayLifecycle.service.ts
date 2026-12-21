import { randomUUID } from 'node:crypto'
import { adminClient } from '../../config/supabaseClient'
import { emitDepartmentEvent, emitProjectEvent } from '../../realtime/socket'
import { consumeCacheStringOnce, deleteCacheKey, getCacheJson, setCacheJson } from '../../services/cache.service'
import { env } from '../../utils/env'
import { createFieldCipher } from '../../utils/fieldEncryption'
import { moveStoredFile, removeFile, storeFile, storeFileAtPath } from '../../utils/fileStorage'
import { HttpError } from '../../utils/httpError'
import {
  nextUniqueSceneNumber,
  normalizeSceneNumberKey,
  parseSluglineFields,
  parseUploadedScriptFile,
  type ParsedSceneDraft,
  type ParsedScriptDocument,
} from './screenplay.parser'
import type { UploadCommitInput, UploadScriptInput } from './screenplay.schemas'
import {
  computeSceneLinkedCounts,
  emptyLinkedCounts,
  invalidateAllScreenplayAndAiCaches,
  invalidateProjectScenesCache,
  loadUserNames,
  limitLinkedCounts,
  logScriptAudit,
  mapScriptRow,
  normalizeSluglineKey,
} from './screenplay.service'
import { computeSceneContentHash, releaseOmittedScenes } from './screenplayAiBudget.service'
import type {
  RevisionColor,
  SceneIntExt,
  SceneLinkedCounts,
  SceneStatus,
  ScriptDeleteImpact,
  ScriptFileFormat,
  ScriptRevisionRecord,
  UploadPreviewConflictScene,
  UploadPreviewIncomingScene,
  UploadPreviewResponse,
} from './screenplay.types'

type DbRow = Record<string, unknown>

const PRIVATE_BUCKET = 'prodsync-private-files'
const STAGING_TTL_SECONDS = 15 * 60

/** script_scenes columns taken from a parsed scene. encrypted_body is ciphertext before it leaves this module. */
interface IncomingSceneRow {
  scene_number: string
  sort_order: number
  slugline: string
  int_ext: string
  location_name: string | null
  time_of_day: string | null
  act_label: string | null
  characters: string[]
  page_eighths: number
  synopsis: string | null
  encrypted_body: string
  content_hash: string
}

interface StagedUploadRecord {
  stagingId: string
  projectId: string
  userId: string
  storagePath: string
  fileSizeBytes: number
  title: string
  draftLabel: string
  revisionColor: RevisionColor
  fileFormat: ScriptFileFormat
  totalPages: number
  /** Keyed by tempKey. */
  scenes: Record<string, IncomingSceneRow>
  unchanged: Array<{ existingId: string; tempKey: string }>
  conflicts: Array<{ conflictKey: string; existingId: string | null; tempKey: string; suggestedNumber: string }>
  newTempKeys: string[]
  missingSceneIds: string[]
}

interface ScriptCommitPlan {
  replace?: boolean
  expectEmpty?: boolean
  unchanged?: Array<{ id: string; scene_number: string; sort_order: number }>
  /** Scenes that keep everything but their place in the running order. */
  reordered?: Array<{ id: string; sort_order: number }>
  merged?: Array<IncomingSceneRow & { id: string }>
  inserted?: Array<IncomingSceneRow & { revision_state: 'new' | 'unchanged' }>
  omitted?: string[]
  keepActive?: string[]
}

type ScriptFile = {
  buffer?: Buffer | Uint8Array
  originalname: string
  mimetype?: string
  size?: number
}

function stagingCacheKey(stagingId: string) {
  return `screenplay:staging:${stagingId}`
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function linkedDepartmentTotal(counts: SceneLinkedCounts) {
  const { notes: _notes, ...departments } = counts
  return Object.values(departments).reduce((sum, count) => sum + count, 0)
}

/** Calls a function from migration 042. The Supabase client only encrypts table writes, so bodies are encrypted by the caller. */
async function runScriptTransaction(fn: 'delete_project_script' | 'commit_script_revision', args: DbRow) {
  const { data, error } = await adminClient.rpc(fn, args)
  if (!error) return data as DbRow
  switch (error.code) {
    case 'PGRST202':
      throw new HttpError(503, 'Script changes need database migration 042. Apply 042_atomic_script_lifecycle.sql and try again.')
    case 'P0002':
      throw new HttpError(404, 'Script revision not found.')
    case '55006':
      throw new HttpError(409, 'Locked script revisions cannot be deleted. Unlock the draft first.')
    case 'PT409':
      throw new HttpError(409, 'Scenes changed since this draft was reviewed. Please upload it again to review the latest scenes.')
    default:
      throw error
  }
}

function toIncomingSceneRow(scene: ParsedSceneDraft): IncomingSceneRow {
  return {
    scene_number: scene.sceneNumber,
    sort_order: scene.sortOrder,
    slugline: scene.slugline,
    int_ext: scene.intExt,
    location_name: scene.locationName,
    time_of_day: scene.timeOfDay,
    act_label: scene.actLabel,
    characters: scene.characters,
    page_eighths: scene.pageEighths,
    synopsis: scene.synopsis,
    encrypted_body: scene.body,
    content_hash: computeSceneContentHash(scene),
  }
}

function encryptSceneBodies<T extends IncomingSceneRow>(rows: T[]): T[] {
  return createFieldCipher(env.dataEncryptionKey).encryptRow('script_scenes', rows) as T[]
}

function scriptTitle(input: { title?: string }, originalName: string) {
  return (
    input.title?.trim() ||
    originalName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 120) ||
    'Untitled Script'
  )
}

export async function getScriptDeleteImpact(params: {
  projectId: string
  scriptId: string
  seesBudget: boolean
}): Promise<ScriptDeleteImpact> {
  const [scriptsRes, scenesRes, proposalsRes] = await Promise.all([
    adminClient.from('scripts').select('id, is_active').eq('project_id', params.projectId),
    adminClient.from('script_scenes').select('id, script_id, scene_number, status').eq('project_id', params.projectId),
    adminClient.from('ai_budget_proposals').select('id').eq('project_id', params.projectId).eq('status', 'pending_review'),
  ])

  if (scriptsRes.error) throw scriptsRes.error
  if (scenesRes.error) throw scenesRes.error
  if (proposalsRes.error) throw proposalsRes.error

  const scripts = (scriptsRes.data ?? []) as DbRow[]
  const script = scripts.find(row => String(row.id) === params.scriptId)
  if (!script) throw new HttpError(404, 'Script revision not found.')

  // Mirrors delete_project_script: a reset clears scenes extracted from any draft and keeps the ones added by hand.
  const allScenes = (scenesRes.data ?? []) as DbRow[]
  const extracted = allScenes.filter(row => asString(row.script_id))
  const countsMap = await computeSceneLinkedCounts(
    params.projectId,
    extracted.map(row => ({ id: String(row.id), sceneNumber: asString(row.scene_number) ?? '' })),
  )
  const counts = [...countsMap.values()].map(item => limitLinkedCounts(item, params.seesBudget))

  return {
    isActive: Boolean(script.is_active),
    remainingScriptsCount: scripts.length - 1,
    sceneCount: extracted.length,
    manualSceneCount: allScenes.length - extracted.length,
    wrappedCount: extracted.filter(row => row.status === 'wrapped').length,
    shotNotesCount: counts.reduce((sum, item) => sum + item.notes, 0),
    pendingProposalsCount: params.seesBudget ? (proposalsRes.data ?? []).length : null,
    linkedDepartmentItemsCount: counts.reduce((sum, item) => sum + linkedDepartmentTotal(item), 0),
  }
}

export async function deleteScriptRevisionSmart(params: {
  projectId: string
  scriptId: string
  userId: string
  mode: 'file_only' | 'reset_scenes'
}) {
  const row = await runScriptTransaction('delete_project_script', {
    p_project_id: params.projectId,
    p_script_id: params.scriptId,
    p_mode: params.mode,
  })
  const result = {
    mode: row.mode as 'file_only' | 'reset_scenes',
    wasActive: Boolean(row.wasActive),
    clearedScenesCount: Number(row.clearedScenesCount ?? 0),
    clearedProposalsCount: Number(row.clearedProposalsCount ?? 0),
    promotedScriptId: asString(row.promotedScriptId),
  }

  // The file goes last: a failed transaction must not leave a script row without its document.
  await removeFile(asString(row.storagePath), PRIVATE_BUCKET)
  await Promise.all([
    // Dropping the AI lock also stops a running analysis, so only do that when its scenes are gone.
    result.mode === 'reset_scenes'
      ? invalidateAllScreenplayAndAiCaches(params.projectId)
      : invalidateProjectScenesCache(params.projectId),
    logScriptAudit({
      projectId: params.projectId,
      userId: params.userId,
      action: result.mode === 'reset_scenes' ? 'script_deleted_with_reset' : 'script_deleted',
      metadata: { scriptId: params.scriptId, draftLabel: row.draftLabel, ...result },
    }),
  ])

  emitDepartmentEvent(params.projectId, 'screenplay', 'script_deleted', {
    scriptId: params.scriptId,
    mode: result.mode,
  })
  emitProjectEvent('project_updated', {
    projectId: params.projectId,
    data: { type: result.mode === 'reset_scenes' ? 'screenplay_reset' : 'screenplay_script_deleted' },
  })

  return result
}

async function commitScript(params: {
  projectId: string
  userId: string
  file: {
    title: string
    draftLabel: string
    revisionColor: RevisionColor
    fileFormat: ScriptFileFormat
    storagePath: string
    fileSizeBytes: number
    totalPages: number
  }
  totalScenes: number
  plan: ScriptCommitPlan
}): Promise<{
  script: ScriptRevisionRecord
  summary: { updatedCount: number; addedCount: number; omittedCount: number; totalScenes: number; isReimport: boolean }
}> {
  const { projectId, userId, file, totalScenes, plan } = params
  const row = await runScriptTransaction('commit_script_revision', {
    p_project_id: projectId,
    p_user_id: userId,
    p_script: {
      title: file.title,
      draft_label: file.draftLabel,
      revision_color: file.revisionColor,
      file_format: file.fileFormat,
      storage_path: file.storagePath,
      file_size_bytes: file.fileSizeBytes,
      total_pages: file.totalPages,
      total_scenes: totalScenes,
    },
    p_plan: plan as unknown as DbRow,
  })
  const script = row.script as DbRow
  const summary = {
    updatedCount: Number(row.updatedCount ?? 0),
    addedCount: Number(row.addedCount ?? 0),
    omittedCount: Number(row.omittedCount ?? 0),
    totalScenes,
    isReimport: !plan.replace && !plan.expectEmpty,
  }

  await Promise.all([
    invalidateAllScreenplayAndAiCaches(projectId),
    logScriptAudit({
      projectId,
      userId,
      action: 'script_uploaded',
      metadata: {
        scriptId: script.id,
        title: file.title,
        draftLabel: file.draftLabel,
        fileFormat: file.fileFormat,
        importMode: plan.replace ? 'replace' : 'merge',
        ...summary,
      },
    }),
  ])

  emitDepartmentEvent(projectId, 'screenplay', 'script_uploaded', {
    scriptId: script.id,
    draftLabel: file.draftLabel,
    totalScenes,
  })
  emitProjectEvent('project_updated', { projectId, data: { type: 'screenplay_committed' } })

  if (summary.omittedCount > 0) await releaseOmittedScenes(projectId)

  return { script: mapScriptRow(script, await loadUserNames([userId])), summary }
}

/** First upload, or "Replace all scenes": nothing to review, so the draft is saved straight away. */
export async function uploadProjectScript(params: {
  projectId: string
  userId: string
  file: ScriptFile
  input: UploadScriptInput
}) {
  const parsed = await parseUploadedScriptFile(params.file)
  const replace = params.input.importMode === 'replace'

  if (!replace) {
    const { data, error } = await adminClient.from('script_scenes').select('id').eq('project_id', params.projectId).limit(1)
    if (error) throw error
    if ((data ?? []).length > 0) {
      throw new HttpError(409, 'This project already has scenes. Review the draft before merging it, or choose Replace all scenes.')
    }
  }

  const stored = await storeFile(params.projectId, 'scripts', {
    buffer: params.file.buffer,
    originalname: `script.${parsed.fileFormat}`,
    mimetype: params.file.mimetype,
  })

  try {
    return await commitScript({
      projectId: params.projectId,
      userId: params.userId,
      file: {
        title: scriptTitle(params.input, params.file.originalname),
        draftLabel: params.input.draftLabel,
        revisionColor: params.input.revisionColor,
        fileFormat: parsed.fileFormat,
        storagePath: stored.storagePath,
        fileSizeBytes: params.file.size ?? params.file.buffer?.length ?? 0,
        totalPages: parsed.totalPages,
      },
      totalScenes: parsed.scenes.length,
      plan: {
        replace,
        expectEmpty: !replace,
        inserted: encryptSceneBodies(parsed.scenes.map(toIncomingSceneRow)).map(row => ({ ...row, revision_state: 'unchanged' })),
      },
    })
  } catch (error) {
    await removeFile(stored.storagePath, PRIVATE_BUCKET)
    throw error
  }
}

interface MatchableScene {
  numberKey: string
  slugKey: string
  hash: string
}

/**
 * Pairs incoming scenes with existing ones, most certain rule first, so inserting one scene (which shifts every
 * number after it) does not make the rest of the script look changed. Returns incoming index -> existing index.
 */
export function matchScenes(incoming: MatchableScene[], existing: MatchableScene[]): Map<number, number> {
  const matches = new Map<number, number>()
  const taken = new Set<number>()
  const rules: Array<(a: MatchableScene, b: MatchableScene) => boolean> = [
    (a, b) => a.hash === b.hash && a.numberKey === b.numberKey,
    (a, b) => a.hash === b.hash,
    (a, b) => a.slugKey === b.slugKey && a.numberKey === b.numberKey,
    (a, b) => a.slugKey !== '' && a.slugKey === b.slugKey,
    (a, b) => a.numberKey !== '' && a.numberKey === b.numberKey,
  ]
  // ponytail: rules x incoming x existing scans, fine for a few hundred scenes per script.
  for (const rule of rules) {
    incoming.forEach((scene, index) => {
      if (matches.has(index)) return
      const found = existing.findIndex((candidate, at) => !taken.has(at) && rule(scene, candidate))
      if (found === -1) return
      matches.set(index, found)
      taken.add(found)
    })
  }
  return matches
}

/** Drafts whose review was abandoned: the Redis entry expires by itself, the file does not. */
async function sweepStaleStagedFiles(projectId: string) {
  try {
    const folder = `staging/${projectId}`
    const { data } = await adminClient.storage.from(PRIVATE_BUCKET).list(folder, { limit: 100 })
    const cutoff = Date.now() - STAGING_TTL_SECONDS * 1000
    const stale = (data ?? []).filter(file => file.created_at && Date.parse(file.created_at) < cutoff)
    await Promise.all(stale.map(file => removeFile(`${folder}/${file.name}`, PRIVATE_BUCKET)))
  } catch (error) {
    console.warn('[screenplay] stale staging cleanup failed', error instanceof Error ? error.message : error)
  }
}

export async function previewProjectScriptUpload(params: {
  projectId: string
  userId: string
  seesBudget: boolean
  file: ScriptFile
  input: UploadScriptInput
}): Promise<UploadPreviewResponse> {
  const { projectId, userId, file, input } = params
  const parsed: ParsedScriptDocument = await parseUploadedScriptFile(file)
  const title = scriptTitle(input, file.originalname)

  const { data: existingRows, error: existingErr } = await adminClient
    .from('script_scenes')
    .select(
      'id, scene_number, sort_order, slugline, int_ext, location_name, time_of_day, characters, page_eighths, synopsis, encrypted_body, status, wrapped_at',
    )
    .eq('project_id', projectId)
    .order('sort_order', { ascending: true })

  if (existingErr) throw existingErr

  const response: UploadPreviewResponse = {
    directCommitRecommended: true,
    stagingId: null,
    fileMeta: {
      title,
      draftLabel: input.draftLabel,
      revisionColor: input.revisionColor,
      fileFormat: parsed.fileFormat,
      totalPages: parsed.totalPages,
      totalScenes: parsed.scenes.length,
    },
    summary: { unchangedCount: 0, conflictsCount: 0, newCount: parsed.scenes.length, missingCount: 0 },
    unchangedMatches: [],
    conflicts: [],
    newScenes: [],
    missingScenes: [],
  }

  const rows = (existingRows ?? []) as DbRow[]
  if (rows.length === 0 || input.importMode === 'replace') {
    response.summary.missingCount = rows.length
    return response
  }

  const existing = rows.map(row => {
    const scene = {
      id: String(row.id),
      sceneNumber: asString(row.scene_number) ?? '1',
      slugline: asString(row.slugline) ?? 'UNKNOWN SCENE',
      intExt: (asString(row.int_ext) ?? 'UNKNOWN') as SceneIntExt,
      locationName: asString(row.location_name),
      timeOfDay: asString(row.time_of_day),
      characters: Array.isArray(row.characters) ? row.characters.map(String) : [],
      pageEighths: Math.max(1, Number(row.page_eighths) || 1),
      synopsis: asString(row.synopsis),
      status: (asString(row.status) ?? 'drafted') as SceneStatus,
      isWrapped: row.status === 'wrapped' || (row.status === 'omitted' && Boolean(row.wrapped_at)),
    }
    return {
      scene,
      numberKey: normalizeSceneNumberKey(scene.sceneNumber),
      slugKey: normalizeSluglineKey(scene.slugline),
      // From the live text, not the stored content_hash: that one marks what the AI last analyzed.
      hash: computeSceneContentHash({ ...scene, body: String(row.encrypted_body ?? '') }),
    }
  })
  const sceneRows = parsed.scenes.map(toIncomingSceneRow)
  const incoming = parsed.scenes.map((scene, index) => ({
    scene,
    tempKey: `in-${index + 1}`,
    numberKey: normalizeSceneNumberKey(scene.sceneNumber),
    slugKey: normalizeSluglineKey(scene.slugline),
    hash: sceneRows[index].content_hash,
  }))

  const matches = matchScenes(incoming, existing)
  const matchedExisting = new Set(matches.values())
  const countsMap = await computeSceneLinkedCounts(
    projectId,
    existing.map(item => ({ id: item.scene.id, sceneNumber: item.scene.sceneNumber })),
  )
  const links = (sceneId: string) => {
    const linkedCounts = limitLinkedCounts(countsMap.get(sceneId) ?? emptyLinkedCounts(), params.seesBudget)
    return { shotCount: linkedCounts.notes, linkedDeptCount: linkedDepartmentTotal(linkedCounts), linkedCounts }
  }
  // The suffix the parser gave an unmatched repeat is only a placeholder, so it stays available as a suggestion.
  const usedNumbers = new Set(
    [...existing, ...incoming.filter((item, index) => matches.has(index) || !item.scene.duplicateOfNumber)].map(item => item.numberKey),
  )
  const suggestNumber = (base: string) => {
    const suggested = nextUniqueSceneNumber(base, usedNumbers)
    usedNumbers.add(normalizeSceneNumberKey(suggested))
    return suggested
  }

  const staged: StagedUploadRecord = {
    stagingId: randomUUID(),
    projectId,
    userId,
    storagePath: '',
    fileSizeBytes: file.size ?? file.buffer?.length ?? 0,
    title,
    draftLabel: input.draftLabel,
    revisionColor: input.revisionColor,
    fileFormat: parsed.fileFormat,
    totalPages: parsed.totalPages,
    // Encrypted here, so the script text is never readable in Redis either.
    scenes: Object.fromEntries(encryptSceneBodies(sceneRows).map((row, index) => [incoming[index].tempKey, row])),
    unchanged: [],
    conflicts: [],
    newTempKeys: [],
    missingSceneIds: [],
  }
  staged.storagePath = `staging/${projectId}/${staged.stagingId}`

  incoming.forEach((item, index) => {
    const { scene, tempKey } = item
    const at = matches.get(index)
    const match = at === undefined ? null : existing[at]

    if (match && match.hash === item.hash) {
      staged.unchanged.push({ existingId: match.scene.id, tempKey })
      response.unchangedMatches.push({
        existingId: match.scene.id,
        sceneNumber: scene.sceneNumber,
        previousSceneNumber: match.scene.sceneNumber,
        slugline: scene.slugline,
        status: match.scene.status,
      })
      return
    }

    const { body: _body, duplicateOfNumber, ...fields } = scene
    const incomingScene: UploadPreviewIncomingScene = { ...fields, tempKey }

    if (!match && !duplicateOfNumber) {
      staged.newTempKeys.push(tempKey)
      response.newScenes.push(incomingScene)
      return
    }

    const diffHighlights: string[] = []
    if (duplicateOfNumber) diffHighlights.push(`Scene number ${duplicateOfNumber} appears more than once in this draft`)
    if (match) {
      const before = match.scene
      if (match.numberKey !== item.numberKey) diffHighlights.push(`Scene number: ${before.sceneNumber} to ${scene.sceneNumber}`)
      if (match.slugKey !== item.slugKey) diffHighlights.push('Slugline changed')
      if ([...before.characters].sort().join() !== [...scene.characters].sort().join()) diffHighlights.push('Cast changed')
      if (before.pageEighths !== scene.pageEighths) diffHighlights.push(`Length: ${before.pageEighths}/8 to ${scene.pageEighths}/8 pages`)
      if (diffHighlights.length === 0) diffHighlights.push('Action or dialogue changed')
    }

    const conflict: UploadPreviewConflictScene = {
      conflictKey: match ? `conflict-${match.scene.id}` : `duplicate-${tempKey}`,
      reason: match ? 'modified' : 'duplicate_in_upload',
      existing: match ? { ...match.scene, ...links(match.scene.id) } : null,
      incoming: { ...incomingScene, sceneNumber: match ? scene.sceneNumber : (duplicateOfNumber ?? scene.sceneNumber), diffHighlights },
      suggestedRenameNumber: suggestNumber(scene.sceneNumber),
    }
    response.conflicts.push(conflict)
    staged.conflicts.push({
      conflictKey: conflict.conflictKey,
      existingId: match?.scene.id ?? null,
      tempKey,
      suggestedNumber: conflict.suggestedRenameNumber,
    })
  })

  response.missingScenes = existing
    .filter((item, index) => !matchedExisting.has(index) && item.scene.status !== 'omitted')
    .map(({ scene }) => ({
      id: scene.id,
      sceneNumber: scene.sceneNumber,
      slugline: scene.slugline,
      status: scene.status,
      ...links(scene.id),
    }))
  staged.missingSceneIds = response.missingScenes.map(scene => scene.id)

  await storeFileAtPath(staged.storagePath, file)
  await setCacheJson(stagingCacheKey(staged.stagingId), staged, STAGING_TTL_SECONDS)
  void sweepStaleStagedFiles(projectId)

  return {
    ...response,
    directCommitRecommended: false,
    stagingId: staged.stagingId,
    summary: {
      unchangedCount: response.unchangedMatches.length,
      conflictsCount: response.conflicts.length,
      newCount: response.newScenes.length,
      missingCount: response.missingScenes.length,
    },
  }
}

async function readOwnStaging(params: { projectId: string; userId: string; stagingId: string }) {
  const staged = await getCacheJson<StagedUploadRecord>(stagingCacheKey(params.stagingId))
  return staged && staged.projectId === params.projectId && staged.userId === params.userId ? staged : null
}

/** Turns the reviewed decisions into database changes. Anything the user did not decide gets the documented default. */
export function buildMergePlan(
  staged: StagedUploadRecord,
  resolutions: UploadCommitInput['resolutions'],
  /** Every scene of the project, in running order. */
  currentScenes: Array<{ id: string; sceneNumber: string; status: string }>,
): ScriptCommitPlan {
  const plan: Required<Omit<ScriptCommitPlan, 'replace' | 'expectEmpty'>> = {
    unchanged: [],
    reordered: [],
    merged: [],
    inserted: [],
    omitted: [],
    keepActive: [],
  }
  const conflictDecisions = new Map<string, UploadCommitInput['resolutions']['conflicts'][number]>(resolutions.conflicts.map(item => [item.conflictKey, item]))
  const newDecisions = new Map<string, UploadCommitInput['resolutions']['newScenes'][number]>(resolutions.newScenes.map(item => [item.tempKey, item]))
  const missingDecisions = new Map(resolutions.missingScenes.map(item => [item.sceneId, item.action]))
  // Scenes that take a number from the draft or leave the active script; every other scene keeps its current number.
  const renumberedOrGone = new Set<string>()
  // One slot per draft scene, plus the slot each existing scene ended up in: together they give the final order.
  const slots = new Map<number, Array<{ sort_order: number }>>()
  const slotOf = new Map<string, Array<{ sort_order: number }>>()
  const place = <Row extends { sort_order: number }>(tempKey: string, row: Row, existingId?: string): Row => {
    const position = staged.scenes[tempKey].sort_order
    const slot = slots.get(position) ?? []
    slot.push(row)
    slots.set(position, slot)
    if (existingId) slotOf.set(existingId, slot)
    return row
  }
  const reorder = (id: string) => {
    const row = { id, sort_order: 0 }
    plan.reordered.push(row)
    return row
  }

  const insert = (
    tempKey: string,
    fallbackNumber: string,
    edits?: { editedSceneNumber?: string; editedSlugline?: string; editedLocationName?: string | null; editedTimeOfDay?: string | null },
  ) => {
    const row = { ...staged.scenes[tempKey] }
    if (edits?.editedSlugline && edits.editedSlugline !== row.slugline) {
      const slug = parseSluglineFields(edits.editedSlugline)
      Object.assign(row, {
        slugline: slug.slugline,
        int_ext: slug.intExt,
        location_name: slug.locationName,
        time_of_day: slug.timeOfDay,
      })
    }
    if (edits?.editedLocationName !== undefined) row.location_name = edits.editedLocationName
    if (edits?.editedTimeOfDay !== undefined) row.time_of_day = edits.editedTimeOfDay
    row.scene_number = (edits?.editedSceneNumber ?? fallbackNumber).trim().replace(/^(?:SCENE|SC)[\s.#-]+/i, '')
    plan.inserted.push(place(tempKey, { ...row, revision_state: 'new' }))
  }

  for (const { existingId, tempKey } of staged.unchanged) {
    const row = staged.scenes[tempKey]
    plan.unchanged.push(place(tempKey, { id: existingId, scene_number: row.scene_number, sort_order: row.sort_order }, existingId))
    renumberedOrGone.add(existingId)
  }

  for (const conflict of staged.conflicts) {
    const decision = conflictDecisions.get(conflict.conflictKey)
    const action = decision?.action ?? (conflict.existingId ? 'merge' : 'add_separate')
    if (action === 'merge') {
      if (!conflict.existingId) {
        throw new HttpError(400, 'A repeated scene number has no older scene to merge with. Add it separately or skip it.')
      }
      plan.merged.push(place(conflict.tempKey, { id: conflict.existingId, ...staged.scenes[conflict.tempKey] }, conflict.existingId))
      renumberedOrGone.add(conflict.existingId)
      continue
    }
    if (conflict.existingId) place(conflict.tempKey, reorder(conflict.existingId), conflict.existingId)
    if (action === 'add_separate') insert(conflict.tempKey, conflict.suggestedNumber, decision)
  }

  for (const tempKey of staged.newTempKeys) {
    const decision = newDecisions.get(tempKey)
    if (decision?.action !== 'skip') insert(tempKey, staged.scenes[tempKey].scene_number, decision)
  }

  for (const sceneId of staged.missingSceneIds) {
    if (missingDecisions.get(sceneId) === 'keep_active') {
      plan.keepActive.push(sceneId)
    } else {
      plan.omitted.push(sceneId)
      renumberedOrGone.add(sceneId)
    }
  }

  // A scene the user adds must not reuse a number that is still active once everything is applied.
  const usedNumbers = new Set(
    [
      ...currentScenes.filter(scene => scene.status !== 'omitted' && !renumberedOrGone.has(scene.id)).map(scene => scene.sceneNumber),
      ...plan.unchanged.map(scene => scene.scene_number),
      ...plan.merged.map(scene => scene.scene_number),
    ].map(normalizeSceneNumberKey),
  )
  for (const scene of plan.inserted) {
    const key = normalizeSceneNumberKey(scene.scene_number)
    if (!key || usedNumbers.has(key)) {
      throw new HttpError(400, `Scene number ${scene.scene_number} is already in use. Choose a different number for the added scene.`)
    }
    usedNumbers.add(key)
  }

  // Scenes the draft does not have stay behind the scene they followed; those at the very end stay at the end.
  const lastInDraft = currentScenes.reduce((last, scene, index) => (slotOf.has(scene.id) ? index : last), -1)
  const before: Array<{ sort_order: number }> = []
  const after: Array<{ sort_order: number }> = []
  let previous = before
  currentScenes.forEach((scene, index) => {
    const slot = slotOf.get(scene.id)
    if (slot) previous = slot
    else (index > lastInDraft ? after : previous).push(reorder(scene.id))
  })
  const inDraftOrder = [...slots.entries()].sort(([a], [b]) => a - b).flatMap(([, slot]) => slot)
  ;[...before, ...inDraftOrder, ...after].forEach((row, index) => {
    row.sort_order = index + 1
  })

  return plan
}

export async function commitStagedScriptUpload(params: {
  projectId: string
  userId: string
} & UploadCommitInput) {
  const expired = () => new HttpError(404, 'This review session has expired. Please upload the draft again.')
  const staged = await readOwnStaging(params)
  if (!staged) throw expired()

  let plan: ScriptCommitPlan
  if (params.importMode === 'replace') {
    plan = { replace: true, inserted: Object.values(staged.scenes).map(row => ({ ...row, revision_state: 'unchanged' })) }
  } else {
    const { data, error } = await adminClient
      .from('script_scenes')
      .select('id, scene_number, status')
      .eq('project_id', params.projectId)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true })
    if (error) throw error
    plan = buildMergePlan(
      staged,
      params.resolutions,
      ((data ?? []) as DbRow[]).map(row => ({
        id: String(row.id),
        sceneNumber: asString(row.scene_number) ?? '',
        status: String(row.status),
      })),
    )
  }

  // Reading and deleting the key in one step means a double click cannot apply the same draft twice.
  const cacheKey = stagingCacheKey(params.stagingId)
  if (!(await consumeCacheStringOnce(cacheKey))) throw expired()

  const permanentPath = `${params.projectId}/scripts/${randomUUID()}.${staged.fileFormat}`
  let moved = false
  try {
    await moveStoredFile(staged.storagePath, permanentPath)
    moved = true
    return await commitScript({
      projectId: params.projectId,
      userId: params.userId,
      file: { ...staged, storagePath: permanentPath },
      totalScenes: Object.keys(staged.scenes).length,
      plan,
    })
  } catch (error) {
    // Nothing was saved, so put the review session back for another try.
    if (moved) await moveStoredFile(permanentPath, staged.storagePath).catch(() => undefined)
    await setCacheJson(cacheKey, staged, STAGING_TTL_SECONDS).catch(() => undefined)
    throw error
  }
}

export async function cancelStagedScriptUpload(params: {
  projectId: string
  userId: string
  stagingId: string
}) {
  const staged = await readOwnStaging(params)
  if (!staged) return
  await Promise.all([
    removeFile(staged.storagePath, PRIVATE_BUCKET),
    deleteCacheKey(stagingCacheKey(params.stagingId)),
  ])
}

export async function dismissSceneRevisionFlags(params: {
  projectId: string
  sceneId: string
  userId: string
}) {
  const { data, error } = await adminClient
    .from('script_scenes')
    .update({
      revision_state: 'unchanged',
      revised_after_wrap: false,
      updated_by: params.userId,
    })
    .eq('project_id', params.projectId)
    .eq('id', params.sceneId)
    .select('id')
    .maybeSingle()

  if (error) throw error
  if (!data) throw new HttpError(404, 'Scene not found.')

  await invalidateProjectScenesCache(params.projectId)
  return { ok: true }
}
