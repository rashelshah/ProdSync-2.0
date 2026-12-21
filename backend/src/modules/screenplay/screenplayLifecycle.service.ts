import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { adminClient } from '../../config/supabaseClient'
import { emitDepartmentEvent, emitProjectEvent } from '../../realtime/socket'
import { deleteCacheKey, getCacheJson, setCacheJson } from '../../services/cache.service'
import { moveStoredFile, removeFile, storeFileAtPath } from '../../utils/fileStorage'
import { HttpError } from '../../utils/httpError'
import { parseUploadedScriptFile, type ParsedScriptDocument } from './screenplay.parser'
import {
  computeSceneLinkedCounts,
  invalidateAllScreenplayAndAiCaches,
  loadUserNames,
  logScriptAudit,
  mapScriptRow,
  normalizeSceneNumberKey,
  normalizeSluglineKey,
} from './screenplay.service'
import { computeSceneContentHash } from './screenplayAiBudget.service'
import type {
  RevisionColor,
  SceneStatus,
  ScriptDeleteImpact,
  ScriptRevisionRecord,
  UploadPreviewConflictScene,
  UploadPreviewMissingScene,
  UploadPreviewNewScene,
  UploadPreviewResponse,
} from './screenplay.types'

type DbRow = Record<string, unknown>

const PRIVATE_BUCKET = 'prodsync-private-files'
const STAGING_TTL_SECONDS = 15 * 60

interface StagedUploadRecord {
  stagingId: string
  projectId: string
  userId: string
  storagePath: string
  originalName: string
  mimeType: string
  fileSizeBytes: number
  title: string
  draftLabel: string
  revisionColor: RevisionColor
  parsed: ParsedScriptDocument
  unchangedMatches: Array<{ existingId: string; sortOrder: number; contentHash: string }>
  conflicts: Array<{
    conflictKey: string
    existingId: string | null
    existingStatus: SceneStatus | null
    incomingTempKey: string
  }>
  newScenes: Array<{
    tempKey: string
  }>
  missingSceneIds: string[]
}

function stagingCacheKey(stagingId: string) {
  return `screenplay:staging:${stagingId}`
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

function nextUniqueSceneNumber(baseNumber: string, usedKeys: Set<string>): string {
  const cleaned = baseNumber.trim().replace(/^SC\s*/i, '') || '1'
  const match = cleaned.match(/^(\d+)([A-Za-z]*)$/)
  const rootNum = match ? match[1] : cleaned
  const suffixes = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

  for (const suffix of suffixes) {
    const candidate = `${rootNum}${suffix}`
    if (!usedKeys.has(normalizeSceneNumberKey(candidate))) {
      return candidate
    }
  }
  let counter = 2
  while (usedKeys.has(normalizeSceneNumberKey(`${cleaned}_${counter}`))) {
    counter += 1
  }
  return `${cleaned}_${counter}`
}

export async function getScriptDeleteImpact(params: {
  projectId: string
  scriptId: string
}): Promise<ScriptDeleteImpact> {
  const { data: scriptRow, error: scriptErr } = await adminClient
    .from('scripts')
    .select('id, is_active')
    .eq('project_id', params.projectId)
    .eq('id', params.scriptId)
    .maybeSingle()

  if (scriptErr) throw scriptErr
  if (!scriptRow) throw new HttpError(404, 'Script revision not found.')

  const isActive = Boolean((scriptRow as DbRow).is_active)

  const [scriptsRes, scenesRes, proposalsRes] = await Promise.all([
    adminClient
      .from('scripts')
      .select('id')
      .eq('project_id', params.projectId)
      .neq('id', params.scriptId),
    adminClient
      .from('script_scenes')
      .select('id, script_id, scene_number, status')
      .eq('project_id', params.projectId),
    adminClient
      .from('ai_budget_proposals')
      .select('id')
      .eq('project_id', params.projectId)
      .eq('status', 'pending_review'),
  ])

  if (scriptsRes.error) throw scriptsRes.error
  if (scenesRes.error) throw scenesRes.error

  const allScenes = (scenesRes.data ?? []) as DbRow[]
  const affectedScenes = isActive
    ? allScenes.filter(s => asString(s.script_id) === params.scriptId || asString(s.script_id) === null)
    : allScenes.filter(s => asString(s.script_id) === params.scriptId)

  const countsMap =
    affectedScenes.length > 0
      ? await computeSceneLinkedCounts(
          params.projectId,
          affectedScenes.map(s => ({ id: String(s.id), sceneNumber: asString(s.scene_number) ?? '' })),
        )
      : new Map()

  let wrappedCount = 0
  let shotNotesCount = 0
  let linkedDepartmentItemsCount = 0

  for (const scene of affectedScenes) {
    if (asString(scene.status) === 'wrapped') wrappedCount += 1
    const c = countsMap.get(String(scene.id))
    if (c) {
      shotNotesCount += c.notes
      linkedDepartmentItemsCount +=
        c.wardrobe + c.locations + c.transport + c.budget + c.actors + c.art + c.camera
    }
  }

  return {
    isActive,
    remainingScriptsCount: (scriptsRes.data ?? []).length,
    sceneCount: affectedScenes.length,
    wrappedCount,
    shotNotesCount,
    pendingProposalsCount: (proposalsRes.data ?? []).length,
    linkedDepartmentItemsCount,
  }
}

export async function deleteScriptRevisionSmart(params: {
  projectId: string
  scriptId: string
  userId: string
  mode: 'file_only' | 'reset_scenes'
}): Promise<{
  mode: 'file_only' | 'reset_scenes'
  wasActive: boolean
  clearedScenesCount: number
  clearedProposalsCount: number
  promotedScriptId: string | null
}> {
  const { data: existing, error: fetchErr } = await adminClient
    .from('scripts')
    .select('id, draft_label, storage_path, is_locked, is_active')
    .eq('project_id', params.projectId)
    .eq('id', params.scriptId)
    .maybeSingle()

  if (fetchErr) throw fetchErr
  if (!existing) throw new HttpError(404, 'Script revision not found.')

  const row = existing as DbRow
  if (row.is_locked) {
    throw new HttpError(409, 'Locked script revisions cannot be deleted. Unlock the draft first.')
  }

  const wasActive = Boolean(row.is_active)
  const effectiveMode: 'file_only' | 'reset_scenes' = wasActive ? params.mode : 'file_only'

  let clearedScenesCount = 0
  let clearedProposalsCount = 0

  // 1. Delete script file & record
  const { error: deleteErr } = await adminClient
    .from('scripts')
    .delete()
    .eq('project_id', params.projectId)
    .eq('id', params.scriptId)

  if (deleteErr) throw deleteErr
  await removeFile(asString(row.storage_path), PRIVATE_BUCKET)

  // 2. Clean up or unlink scenes based on deletion mode
  if (wasActive && effectiveMode === 'reset_scenes') {
    const { data: deletedProposals } = await adminClient
      .from('ai_budget_proposals')
      .delete()
      .eq('project_id', params.projectId)
      .eq('status', 'pending_review')
      .select('id')

    clearedProposalsCount = (deletedProposals ?? []).length

    // Delete script scenes linked to this script (plus orphan draft scenes created while active).
    // Cascades scene_director_notes and sets scene_id = NULL on linked department rows via ON DELETE SET NULL.
    const { data: deletedScenes, error: delScenesErr } = await adminClient
      .from('script_scenes')
      .delete()
      .eq('project_id', params.projectId)
      .or(`script_id.eq.${params.scriptId},script_id.is.null`)
      .select('id')

    if (delScenesErr) throw delScenesErr
    clearedScenesCount = (deletedScenes ?? []).length
  } else if (wasActive && effectiveMode === 'file_only') {
    await adminClient
      .from('script_scenes')
      .update({ script_id: null })
      .eq('project_id', params.projectId)
      .eq('script_id', params.scriptId)
  }

  // 3. Promote latest remaining script if deleting active script
  let promotedScriptId: string | null = null
  if (wasActive) {
    const { data: latest } = await adminClient
      .from('scripts')
      .select('id')
      .eq('project_id', params.projectId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (latest?.id) {
      promotedScriptId = String(latest.id)
      await adminClient.rpc('activate_project_script', {
        p_project_id: params.projectId,
        p_script_id: promotedScriptId,
      })
    }
  }

  // 4. Invalidate all Redis caches & audit
  await Promise.all([
    invalidateAllScreenplayAndAiCaches(params.projectId),
    logScriptAudit({
      projectId: params.projectId,
      userId: params.userId,
      action: effectiveMode === 'reset_scenes' ? 'script_deleted_with_reset' : 'script_deleted',
      metadata: {
        scriptId: params.scriptId,
        draftLabel: row.draft_label,
        wasActive,
        mode: effectiveMode,
        clearedScenesCount,
        clearedProposalsCount,
        promotedScriptId,
      },
    }),
  ])

  emitDepartmentEvent(params.projectId, 'screenplay', 'script_deleted', {
    scriptId: params.scriptId,
    mode: effectiveMode,
  })
  if (effectiveMode === 'reset_scenes') {
    emitProjectEvent('project_updated', {
      projectId: params.projectId,
      data: { type: 'screenplay_reset' },
    })
  }

  return {
    mode: effectiveMode,
    wasActive,
    clearedScenesCount,
    clearedProposalsCount,
    promotedScriptId,
  }
}

export async function previewProjectScriptUpload(params: {
  projectId: string
  userId: string
  file: {
    buffer?: Buffer | Uint8Array
    originalname: string
    mimetype?: string
    size?: number
  }
  input: {
    title?: string
    draftLabel: string
    revisionColor: RevisionColor
    importMode: 'merge' | 'replace'
  }
}): Promise<UploadPreviewResponse> {
  const parsed = await parseUploadedScriptFile({
    originalname: params.file.originalname,
    buffer: params.file.buffer
      ? Buffer.isBuffer(params.file.buffer)
        ? params.file.buffer
        : Buffer.from(params.file.buffer)
      : undefined,
  })
  const title =
    params.input.title?.trim() ||
    params.file.originalname.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() ||
    'Untitled Script'

  const { data: existingRows, error: existingErr } = await adminClient
    .from('script_scenes')
    .select(
      'id, scene_number, sort_order, slugline, int_ext, location_name, time_of_day, characters, page_eighths, synopsis, encrypted_body, content_hash, status',
    )
    .eq('project_id', params.projectId)
    .order('sort_order', { ascending: true })

  if (existingErr) throw existingErr
  const existingScenes = (existingRows ?? []) as DbRow[]

  if (existingScenes.length === 0 || params.input.importMode === 'replace') {
    return {
      directCommitRecommended: true,
      stagingId: null,
      fileMeta: {
        title,
        draftLabel: params.input.draftLabel.trim(),
        revisionColor: params.input.revisionColor,
        fileFormat: parsed.fileFormat,
        totalPages: parsed.totalPages,
        totalScenes: parsed.scenes.length,
      },
      summary: {
        unchangedCount: 0,
        conflictsCount: 0,
        newCount: parsed.scenes.length,
        missingCount: params.input.importMode === 'replace' ? existingScenes.length : 0,
      },
      unchangedMatches: [],
      conflicts: [],
      newScenes: [],
      missingScenes: [],
    }
  }

  // Stage file privately for interactive merge preview
  const stagingId = randomUUID()
  const ext = path.extname(params.file.originalname ?? '').toLowerCase() || `.${parsed.fileFormat}`
  const stagingPath = `staging/${params.projectId}/${stagingId}${ext}`
  await storeFileAtPath(stagingPath, params.file)

  const countsMap = await computeSceneLinkedCounts(
    params.projectId,
    existingScenes.map(r => ({ id: String(r.id), sceneNumber: asString(r.scene_number) ?? '' })),
  )

  const usedNumberKeys = new Set<string>()
  const byNumber = new Map<string, DbRow>()
  const bySlug = new Map<string, DbRow[]>()

  for (const row of existingScenes) {
    const numKey = normalizeSceneNumberKey(asString(row.scene_number))
    if (numKey) {
      usedNumberKeys.add(numKey)
      if (!byNumber.has(numKey)) byNumber.set(numKey, row)
    }
    const slugKey = normalizeSluglineKey(asString(row.slugline))
    if (slugKey) {
      const list = bySlug.get(slugKey) ?? []
      list.push(row)
      bySlug.set(slugKey, list)
    }
  }

  // Track duplicate scene numbers inside the incoming file itself
  const incomingNumberSeen = new Set<string>()
  for (const sc of parsed.scenes) {
    const numKey = normalizeSceneNumberKey(sc.sceneNumber)
    if (numKey) usedNumberKeys.add(numKey)
  }

  const matchedExistingIds = new Set<string>()
  const unchangedMatches: UploadPreviewResponse['unchangedMatches'] = []
  const stagedUnchanged: StagedUploadRecord['unchangedMatches'] = []
  const conflicts: UploadPreviewConflictScene[] = []
  const stagedConflicts: StagedUploadRecord['conflicts'] = []
  const newScenes: UploadPreviewNewScene[] = []
  const stagedNew: StagedUploadRecord['newScenes'] = []

  for (let idx = 0; idx < parsed.scenes.length; idx += 1) {
    const scene = parsed.scenes[idx]
    const tempKey = `in-${idx + 1}`
    const incomingHash = computeSceneContentHash({
      slugline: scene.slugline,
      intExt: scene.intExt,
      locationName: scene.locationName,
      timeOfDay: scene.timeOfDay,
      pageEighths: scene.pageEighths,
      characters: scene.characters,
      body: scene.body,
    })

    const numKey = normalizeSceneNumberKey(scene.sceneNumber)
    const slugKey = normalizeSluglineKey(scene.slugline)
    const isDuplicateInUpload = Boolean(numKey && incomingNumberSeen.has(numKey))
    if (numKey) incomingNumberSeen.add(numKey)

    let match: DbRow | undefined
    if (!isDuplicateInUpload) {
      if (numKey) match = byNumber.get(numKey)
      if (match && matchedExistingIds.has(String(match.id))) match = undefined
      if (!match && slugKey) {
        const candidates = bySlug.get(slugKey) ?? []
        match = candidates.find(c => !matchedExistingIds.has(String(c.id)))
      }
    }

    if (!match && !isDuplicateInUpload) {
      newScenes.push({
        tempKey,
        sceneNumber: scene.sceneNumber,
        sortOrder: scene.sortOrder,
        slugline: scene.slugline,
        intExt: scene.intExt,
        locationName: scene.locationName,
        timeOfDay: scene.timeOfDay,
        actLabel: scene.actLabel,
        characters: scene.characters,
        pageEighths: scene.pageEighths,
        synopsis: scene.synopsis,
        contentHash: incomingHash,
      })
      stagedNew.push({ tempKey })
      continue
    }

    if (match) {
      const existingId = String(match.id)
      matchedExistingIds.add(existingId)
      const existingChars = Array.isArray(match.characters) ? match.characters.map(String) : []
      const existingEighths = Math.max(1, asNumber(match.page_eighths, 1))
      const existingHash =
        asString(match.content_hash) ??
        computeSceneContentHash({
          slugline: asString(match.slugline) ?? '',
          intExt: asString(match.int_ext) ?? 'UNKNOWN',
          locationName: asString(match.location_name),
          timeOfDay: asString(match.time_of_day),
          pageEighths: existingEighths,
          characters: existingChars,
          body: String(match.encrypted_body ?? ''),
        })

      if (existingHash === incomingHash) {
        unchangedMatches.push({
          existingId,
          sceneNumber: asString(match.scene_number) ?? scene.sceneNumber,
          slugline: asString(match.slugline) ?? scene.slugline,
        })
        stagedUnchanged.push({ existingId, sortOrder: scene.sortOrder, contentHash: incomingHash })
        continue
      }

      const diffHighlights: string[] = []
      if (normalizeSluglineKey(asString(match.slugline)) !== slugKey) {
        diffHighlights.push('Slugline updated')
      }
      if ([...existingChars].sort().join(',') !== [...scene.characters].sort().join(',')) {
        diffHighlights.push('Cast list changed')
      }
      if (existingEighths !== scene.pageEighths) {
        diffHighlights.push(`Length: ${existingEighths}/8 -> ${scene.pageEighths}/8 pgs`)
      }
      if (diffHighlights.length === 0) {
        diffHighlights.push('Action or dialogue text revised')
      }

      const suggested = nextUniqueSceneNumber(scene.sceneNumber, usedNumberKeys)
      usedNumberKeys.add(normalizeSceneNumberKey(suggested))
      const counts = countsMap.get(existingId)
      const linkedDeptCount = counts
        ? counts.wardrobe + counts.locations + counts.transport + counts.budget + counts.actors + counts.art + counts.camera
        : 0
      const conflictKey = `conflict-${existingId}-${tempKey}`
      const existingStatus = (asString(match.status) ?? 'drafted') as SceneStatus

      conflicts.push({
        conflictKey,
        reason: 'modified',
        existing: {
          id: existingId,
          sceneNumber: asString(match.scene_number) ?? scene.sceneNumber,
          slugline: asString(match.slugline) ?? '',
          intExt: (asString(match.int_ext) ?? 'UNKNOWN') as UploadPreviewConflictScene['incoming']['intExt'],
          locationName: asString(match.location_name),
          timeOfDay: asString(match.time_of_day),
          characters: existingChars,
          pageEighths: existingEighths,
          synopsis: asString(match.synopsis),
          status: existingStatus,
          isWrapped: existingStatus === 'wrapped',
          shotCount: counts?.notes ?? 0,
          linkedDeptCount,
        },
        incoming: {
          tempKey,
          sceneNumber: scene.sceneNumber,
          sortOrder: scene.sortOrder,
          slugline: scene.slugline,
          intExt: scene.intExt,
          locationName: scene.locationName,
          timeOfDay: scene.timeOfDay,
          actLabel: scene.actLabel,
          characters: scene.characters,
          pageEighths: scene.pageEighths,
          synopsis: scene.synopsis,
          contentHash: incomingHash,
          diffHighlights,
        },
        suggestedRenameNumber: suggested,
      })
      stagedConflicts.push({
        conflictKey,
        existingId,
        existingStatus,
        incomingTempKey: tempKey,
      })
      continue
    }

    // Duplicate scene number within the same uploaded file
    const suggested = nextUniqueSceneNumber(scene.sceneNumber, usedNumberKeys)
    usedNumberKeys.add(normalizeSceneNumberKey(suggested))
    const conflictKey = `dup-${tempKey}`
    conflicts.push({
      conflictKey,
      reason: 'duplicate_in_upload',
      existing: null,
      incoming: {
        tempKey,
        sceneNumber: scene.sceneNumber,
        sortOrder: scene.sortOrder,
        slugline: scene.slugline,
        intExt: scene.intExt,
        locationName: scene.locationName,
        timeOfDay: scene.timeOfDay,
        actLabel: scene.actLabel,
        characters: scene.characters,
        pageEighths: scene.pageEighths,
        synopsis: scene.synopsis,
        contentHash: incomingHash,
        diffHighlights: [`Duplicate scene number ${scene.sceneNumber} inside uploaded draft`],
      },
      suggestedRenameNumber: suggested,
    })
    stagedConflicts.push({
      conflictKey,
      existingId: null,
      existingStatus: null,
      incomingTempKey: tempKey,
    })
  }

  const missingScenes: UploadPreviewMissingScene[] = existingScenes
    .filter(row => !matchedExistingIds.has(String(row.id)) && asString(row.status) !== 'omitted')
    .map(row => {
      const counts = countsMap.get(String(row.id))
      return {
        id: String(row.id),
        sceneNumber: asString(row.scene_number) ?? '1',
        slugline: asString(row.slugline) ?? 'UNKNOWN SCENE',
        status: (asString(row.status) ?? 'drafted') as SceneStatus,
        shotCount: counts?.notes ?? 0,
        linkedDeptCount: counts
          ? counts.wardrobe + counts.locations + counts.transport + counts.budget + counts.actors + counts.art + counts.camera
          : 0,
      }
    })

  const stagedRecord: StagedUploadRecord = {
    stagingId,
    projectId: params.projectId,
    userId: params.userId,
    storagePath: stagingPath,
    originalName: params.file.originalname,
    mimeType: params.file.mimetype || 'application/octet-stream',
    fileSizeBytes: params.file.size ?? params.file.buffer?.length ?? 0,
    title,
    draftLabel: params.input.draftLabel.trim(),
    revisionColor: params.input.revisionColor,
    parsed,
    unchangedMatches: stagedUnchanged,
    conflicts: stagedConflicts,
    newScenes: stagedNew,
    missingSceneIds: missingScenes.map(m => m.id),
  }

  await setCacheJson(stagingCacheKey(stagingId), stagedRecord, STAGING_TTL_SECONDS)

  return {
    directCommitRecommended: false,
    stagingId,
    fileMeta: {
      title,
      draftLabel: stagedRecord.draftLabel,
      revisionColor: stagedRecord.revisionColor,
      fileFormat: parsed.fileFormat,
      totalPages: parsed.totalPages,
      totalScenes: parsed.scenes.length,
    },
    summary: {
      unchangedCount: unchangedMatches.length,
      conflictsCount: conflicts.length,
      newCount: newScenes.length,
      missingCount: missingScenes.length,
    },
    unchangedMatches,
    conflicts,
    newScenes,
    missingScenes,
  }
}

export async function commitStagedScriptUpload(params: {
  projectId: string
  userId: string
  stagingId: string
  importMode: 'merge' | 'replace'
  resolutions: {
    conflicts: Array<{
      conflictKey: string
      action: 'merge' | 'add_separate' | 'discard_incoming'
      editedSceneNumber?: string
      editedSlugline?: string
      editedLocationName?: string | null
      editedTimeOfDay?: string | null
    }>
    newScenes: Array<{
      tempKey: string
      action: 'add' | 'skip'
      editedSceneNumber?: string
      editedSlugline?: string
    }>
    missingScenes: Array<{
      sceneId: string
      action: 'mark_omitted' | 'keep_active'
    }>
  }
}): Promise<{
  script: ScriptRevisionRecord
  summary: {
    updatedCount: number
    addedCount: number
    omittedCount: number
    totalScenes: number
    isReimport: boolean
  }
}> {
  const staged = await getCacheJson<StagedUploadRecord>(stagingCacheKey(params.stagingId))
  if (!staged || staged.projectId !== params.projectId || staged.userId !== params.userId) {
    throw new HttpError(404, 'Staged upload session expired or not found. Please upload the draft again.')
  }

  const ext = path.extname(staged.originalName) || `.${staged.parsed.fileFormat}`
  const permanentPath = `${params.projectId}/scripts/${randomUUID()}${ext}`
  await moveStoredFile(staged.storagePath, permanentPath)

  const { data: insertedScript, error: scriptErr } = await adminClient
    .from('scripts')
    .insert({
      project_id: params.projectId,
      uploaded_by: params.userId,
      title: staged.title,
      draft_label: staged.draftLabel,
      revision_color: staged.revisionColor,
      file_format: staged.parsed.fileFormat,
      file_size_bytes: staged.fileSizeBytes,
      total_pages: staged.parsed.totalPages,
      total_scenes: staged.parsed.scenes.length,
      is_active: false,
      is_locked: false,
      storage_path: permanentPath,
    })
    .select('*')
    .single()

  if (scriptErr) {
    await removeFile(permanentPath, PRIVATE_BUCKET)
    throw scriptErr
  }

  const scriptId = String((insertedScript as DbRow).id)
  const { error: actErr } = await adminClient.rpc('activate_project_script', {
    p_project_id: params.projectId,
    p_script_id: scriptId,
  })
  if (actErr) {
    await adminClient
      .from('scripts')
      .update({ is_active: false })
      .eq('project_id', params.projectId)
      .eq('is_active', true)
    await adminClient
      .from('scripts')
      .update({ is_active: true })
      .eq('id', scriptId)
      .eq('project_id', params.projectId)
  }

  const nowIso = new Date().toISOString()
  const parsedByTempKey = new Map(
    staged.parsed.scenes.map((sc, idx) => [`in-${idx + 1}`, sc]),
  )

  let updatedCount = 0
  let addedCount = 0
  let omittedCount = 0

  if (params.importMode === 'replace') {
    await adminClient
      .from('ai_budget_proposals')
      .delete()
      .eq('project_id', params.projectId)
      .eq('status', 'pending_review')
    await adminClient.from('script_scenes').delete().eq('project_id', params.projectId)

    const insertAll = staged.parsed.scenes.map(scene => ({
      id: randomUUID(),
      project_id: params.projectId,
      script_id: scriptId,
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
      status: 'drafted',
      revision_state: 'new',
      last_revised_draft: staged.draftLabel,
      revised_after_wrap: false,
      updated_by: params.userId,
      updated_at: nowIso,
    }))
    if (insertAll.length > 0) {
      const { error } = await adminClient.from('script_scenes').insert(insertAll)
      if (error) throw error
    }
    addedCount = insertAll.length
  } else {
    // 1. Unchanged matches: keep existing status & progress cleanly
    await Promise.all(
      staged.unchangedMatches.map(match =>
        adminClient
          .from('script_scenes')
          .update({
            script_id: scriptId,
            sort_order: match.sortOrder,
            content_hash: match.contentHash,
            revision_state: 'unchanged',
            updated_at: nowIso,
          })
          .eq('id', match.existingId)
          .eq('project_id', params.projectId),
      ),
    )

    // 2. Conflicts: merge / add_separate / discard_incoming
    const conflictDecisionMap = new Map(
      params.resolutions.conflicts.map(c => [c.conflictKey, c]),
    )
    const inserts: Array<Record<string, unknown>> = []

    for (const conflict of staged.conflicts) {
      const decision = conflictDecisionMap.get(conflict.conflictKey)
      const action = decision?.action ?? (conflict.existingId ? 'merge' : 'add_separate')
      const incoming = parsedByTempKey.get(conflict.incomingTempKey)
      if (!incoming || action === 'discard_incoming') continue

      if (action === 'merge' && conflict.existingId) {
        const nextStatus: SceneStatus =
          conflict.existingStatus === 'omitted' ? 'drafted' : (conflict.existingStatus ?? 'drafted')
        const revisedAfterWrap = conflict.existingStatus === 'wrapped'
        const incomingHash = computeSceneContentHash({
          slugline: incoming.slugline,
          intExt: incoming.intExt,
          locationName: incoming.locationName,
          timeOfDay: incoming.timeOfDay,
          pageEighths: incoming.pageEighths,
          characters: incoming.characters,
          body: incoming.body,
        })

        const { error: updErr } = await adminClient
          .from('script_scenes')
          .update({
            script_id: scriptId,
            scene_number: incoming.sceneNumber,
            sort_order: incoming.sortOrder,
            slugline: incoming.slugline,
            int_ext: incoming.intExt,
            location_name: incoming.locationName,
            time_of_day: incoming.timeOfDay,
            act_label: incoming.actLabel,
            characters: incoming.characters,
            page_eighths: incoming.pageEighths,
            synopsis: incoming.synopsis,
            encrypted_body: incoming.body,
            content_hash: incomingHash,
            status: nextStatus,
            revision_state: 'revised',
            last_revised_draft: staged.draftLabel,
            revised_after_wrap: revisedAfterWrap,
            updated_by: params.userId,
            updated_at: nowIso,
          })
          .eq('id', conflict.existingId)
          .eq('project_id', params.projectId)

        if (updErr) throw updErr
        updatedCount += 1
      } else if (action === 'add_separate') {
        inserts.push({
          id: randomUUID(),
          project_id: params.projectId,
          script_id: scriptId,
          scene_number: decision?.editedSceneNumber?.trim() || `${incoming.sceneNumber}B`,
          sort_order: incoming.sortOrder,
          slugline: decision?.editedSlugline?.trim() || incoming.slugline,
          int_ext: incoming.intExt,
          location_name:
            decision?.editedLocationName !== undefined
              ? decision.editedLocationName
              : incoming.locationName,
          time_of_day:
            decision?.editedTimeOfDay !== undefined
              ? decision.editedTimeOfDay
              : incoming.timeOfDay,
          act_label: incoming.actLabel,
          characters: incoming.characters,
          page_eighths: incoming.pageEighths,
          synopsis: incoming.synopsis,
          encrypted_body: incoming.body,
          status: 'drafted',
          revision_state: 'new',
          last_revised_draft: staged.draftLabel,
          revised_after_wrap: false,
          updated_by: params.userId,
          updated_at: nowIso,
        })
      }
    }

    // 3. New scenes: add or skip
    const newDecisionMap = new Map(params.resolutions.newScenes.map(n => [n.tempKey, n]))
    for (const newItem of staged.newScenes) {
      const decision = newDecisionMap.get(newItem.tempKey)
      if (decision?.action === 'skip') continue
      const incoming = parsedByTempKey.get(newItem.tempKey)
      if (!incoming) continue

      inserts.push({
        id: randomUUID(),
        project_id: params.projectId,
        script_id: scriptId,
        scene_number: decision?.editedSceneNumber?.trim() || incoming.sceneNumber,
        sort_order: incoming.sortOrder,
        slugline: decision?.editedSlugline?.trim() || incoming.slugline,
        int_ext: incoming.intExt,
        location_name: incoming.locationName,
        time_of_day: incoming.timeOfDay,
        act_label: incoming.actLabel,
        characters: incoming.characters,
        page_eighths: incoming.pageEighths,
        synopsis: incoming.synopsis,
        encrypted_body: incoming.body,
        status: 'drafted',
        revision_state: 'new',
        last_revised_draft: staged.draftLabel,
        revised_after_wrap: false,
        updated_by: params.userId,
        updated_at: nowIso,
      })
    }

    if (inserts.length > 0) {
      const { error: insErr } = await adminClient.from('script_scenes').insert(inserts)
      if (insErr) throw insErr
      addedCount = inserts.length
    }

    // 4. Missing scenes: mark_omitted (default) or keep_active
    const missingDecisionMap = new Map(
      params.resolutions.missingScenes.map(m => [m.sceneId, m.action]),
    )
    const toOmitIds = staged.missingSceneIds.filter(
      id => (missingDecisionMap.get(id) ?? 'mark_omitted') === 'mark_omitted',
    )
    const toKeepActiveIds = staged.missingSceneIds.filter(
      id => missingDecisionMap.get(id) === 'keep_active',
    )

    if (toOmitIds.length > 0) {
      await adminClient
        .from('script_scenes')
        .update({
          status: 'omitted',
          revision_state: 'omitted',
          last_revised_draft: staged.draftLabel,
          updated_by: params.userId,
          updated_at: nowIso,
        })
        .eq('project_id', params.projectId)
        .in('id', toOmitIds)
      omittedCount = toOmitIds.length

      // Clean up pending_review AI proposals tied exclusively to omitted scenes
      const omitSet = new Set(toOmitIds)
      const { data: pendingProposals } = await adminClient
        .from('ai_budget_proposals')
        .select('id, scene_ids')
        .eq('project_id', params.projectId)
        .eq('status', 'pending_review')

      const exclusiveOmitProposalIds = ((pendingProposals ?? []) as DbRow[])
        .filter(p => {
          const sids = Array.isArray(p.scene_ids) ? p.scene_ids.map(String).filter(Boolean) : []
          return sids.length > 0 && sids.every(sid => omitSet.has(sid))
        })
        .map(p => String(p.id))

      if (exclusiveOmitProposalIds.length > 0) {
        await adminClient
          .from('ai_budget_proposals')
          .delete()
          .eq('project_id', params.projectId)
          .in('id', exclusiveOmitProposalIds)
      }
    }

    if (toKeepActiveIds.length > 0) {
      await adminClient
        .from('script_scenes')
        .update({
          script_id: null,
          updated_by: params.userId,
          updated_at: nowIso,
        })
        .eq('project_id', params.projectId)
        .in('id', toKeepActiveIds)
    }
  }

  await deleteCacheKey(stagingCacheKey(params.stagingId))
  await Promise.all([
    invalidateAllScreenplayAndAiCaches(params.projectId),
    logScriptAudit({
      projectId: params.projectId,
      userId: params.userId,
      action: 'script_uploaded',
      metadata: {
        scriptId,
        draftLabel: staged.draftLabel,
        importMode: params.importMode,
        updatedCount,
        addedCount,
        omittedCount,
        totalScenes: staged.parsed.scenes.length,
      },
    }),
  ])

  emitDepartmentEvent(params.projectId, 'screenplay', 'script_uploaded', {
    scriptId,
    draftLabel: staged.draftLabel,
    totalScenes: staged.parsed.scenes.length,
  })
  emitProjectEvent('project_updated', {
    projectId: params.projectId,
    data: { type: 'screenplay_committed' },
  })

  const userNames = await loadUserNames([params.userId])
  return {
    script: mapScriptRow({ ...(insertedScript as DbRow), is_active: true }, userNames),
    summary: {
      updatedCount,
      addedCount,
      omittedCount,
      totalScenes: staged.parsed.scenes.length,
      isReimport: params.importMode !== 'replace',
    },
  }
}

export async function cancelStagedScriptUpload(params: {
  projectId: string
  userId: string
  stagingId: string
}) {
  const staged = await getCacheJson<StagedUploadRecord>(stagingCacheKey(params.stagingId))
  if (staged && staged.projectId === params.projectId && staged.userId === params.userId) {
    await removeFile(staged.storagePath, PRIVATE_BUCKET)
  }
  await deleteCacheKey(stagingCacheKey(params.stagingId))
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

  await invalidateAllScreenplayAndAiCaches(params.projectId)
  return { ok: true }
}
