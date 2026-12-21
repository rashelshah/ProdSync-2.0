import { randomUUID } from 'node:crypto'
import { adminClient } from '../../config/supabaseClient'
import { emitDepartmentEvent, emitProjectEvent } from '../../realtime/socket'
import { deleteCacheKey, getCacheJson, setCacheJson } from '../../services/cache.service'
import { removeFile, storeFile } from '../../utils/fileStorage'
import { HttpError } from '../../utils/httpError'
import { parseSluglineFields, parseUploadedScriptFile, sanitizeScreenplayText } from './screenplay.parser'
import type {
  CreateDirectorNoteInput,
  CreateSceneInput,
  UpdateDirectorNoteInput,
  UpdateSceneInput,
  UpdateSceneStatusInput,
  UploadScriptInput,
} from './screenplay.schemas'
import type {
  DirectorNoteRecord,
  DirectorShotType,
  RevisionColor,
  SceneIntExt,
  SceneLinkedCounts,
  SceneLinkedItems,
  SceneRevisionState,
  SceneStatus,
  ScreenplayPermissions,
  ScreenplayScenesResponse,
  ScriptFileFormat,
  ScriptRevisionRecord,
  ScriptSceneDetailRecord,
  ScriptSceneRecord,
} from './screenplay.types'

type DbRow = Record<string, unknown>

const PRIVATE_BUCKET = 'prodsync-private-files'
const SCENES_CACHE_TTL_SECONDS = 300

export function projectScenesCacheKey(projectId: string) {
  return `project:${projectId}:scenes`
}

export async function invalidateProjectScenesCache(projectId: string | null | undefined) {
  if (!projectId) return
  await deleteCacheKey(projectScenesCacheKey(projectId)).catch(() => undefined)
}

export async function invalidateAllScreenplayAndAiCaches(projectId: string | null | undefined) {
  if (!projectId) return
  await Promise.all([
    deleteCacheKey(projectScenesCacheKey(projectId)).catch(() => undefined),
    deleteCacheKey(`ai:budget:lock:${projectId}`).catch(() => undefined),
    deleteCacheKey(`ai:budget:active-job:${projectId}`).catch(() => undefined),
  ])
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

function asObject(value: unknown): DbRow {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as DbRow) : {}
}

function isMissingSchemaError(error: unknown) {
  if (!error || typeof error !== 'object') return false
  const err = error as { code?: unknown; message?: unknown }
  const code = typeof err.code === 'string' ? err.code : ''
  const msg = typeof err.message === 'string' ? err.message.toLowerCase() : ''
  return (
    code === '42703' ||
    code === '42P01' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('column') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  )
}

export function normalizeSceneNumberKey(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase().replace(/^SC\s*/i, '')
}

export function normalizeSluglineKey(value: string | null | undefined): string {
  return (value ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()
}

export function emptyLinkedCounts(): SceneLinkedCounts {
  return {
    wardrobe: 0,
    locations: 0,
    transport: 0,
    budget: 0,
    actors: 0,
    art: 0,
    camera: 0,
    notes: 0,
  }
}

export async function loadUserNames(userIds: Array<string | null | undefined>) {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))]
  if (ids.length === 0) return new Map<string, string>()

  const { data, error } = await adminClient
    .from('users')
    .select('id, full_name, email')
    .in('id', ids)

  if (error) return new Map<string, string>()

  return new Map(
    ((data ?? []) as DbRow[]).map(row => [
      String(row.id),
      asString(row.full_name) ?? asString(row.email) ?? 'ProdSync User',
    ]),
  )
}

export function mapScriptRow(row: DbRow, userNames: Map<string, string>): ScriptRevisionRecord {
  const uploadedBy = String(row.uploaded_by ?? '')
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    uploadedBy,
    uploadedByName: userNames.get(uploadedBy) ?? null,
    title: asString(row.title) ?? 'Untitled Script',
    draftLabel: asString(row.draft_label) ?? 'Draft 1',
    revisionColor: (asString(row.revision_color) ?? 'white') as RevisionColor,
    fileFormat: (asString(row.file_format) ?? 'pdf') as ScriptFileFormat,
    fileSizeBytes: asNumber(row.file_size_bytes, 0),
    totalPages: row.total_pages != null ? asNumber(row.total_pages, 0) : null,
    totalScenes: asNumber(row.total_scenes, 0),
    isActive: Boolean(row.is_active),
    isLocked: Boolean(row.is_locked),
    createdAt: String(row.created_at),
  }
}

export function mapSceneRow(row: DbRow, counts?: SceneLinkedCounts): ScriptSceneRecord {
  const characters = Array.isArray(row.characters)
    ? row.characters.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : []

  const rawRevisionState = asString(row.revision_state)
  const revisionState: SceneRevisionState =
    rawRevisionState === 'new' ||
    rawRevisionState === 'revised' ||
    rawRevisionState === 'omitted'
      ? rawRevisionState
      : 'unchanged'

  return {
    id: String(row.id),
    projectId: String(row.project_id),
    scriptId: asString(row.script_id),
    sceneNumber: asString(row.scene_number) ?? '1',
    sortOrder: asNumber(row.sort_order, 0),
    slugline: asString(row.slugline) ?? 'UNKNOWN SCENE',
    intExt: (asString(row.int_ext) ?? 'UNKNOWN') as SceneIntExt,
    locationName: asString(row.location_name),
    timeOfDay: asString(row.time_of_day),
    actLabel: asString(row.act_label),
    shootDay: asString(row.shoot_day),
    characters,
    pageEighths: Math.max(1, asNumber(row.page_eighths, 1)),
    synopsis: asString(row.synopsis),
    status: (asString(row.status) ?? 'drafted') as SceneStatus,
    revisionState,
    lastRevisedDraft: asString(row.last_revised_draft),
    revisedAfterWrap: Boolean(row.revised_after_wrap),
    wrappedAt: asString(row.wrapped_at),
    updatedBy: asString(row.updated_by),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
    linkedCounts: counts ?? emptyLinkedCounts(),
  }
}

function mapDirectorNoteRow(row: DbRow, userNames: Map<string, string>): DirectorNoteRecord {
  const createdBy = asString(row.created_by)
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    sceneId: String(row.scene_id),
    shotNumber: asString(row.shot_number),
    shotType: (asString(row.shot_type) ?? null) as DirectorShotType | null,
    lensNotes: asString(row.lens_notes),
    note: String(row.encrypted_note ?? ''),
    isCompleted: Boolean(row.is_completed),
    createdBy,
    createdByName: createdBy ? userNames.get(createdBy) ?? 'ProdSync User' : null,
    createdAt: String(row.created_at),
  }
}

export async function logScriptAudit(params: {
  projectId: string
  userId: string | null
  action: string
  metadata?: Record<string, unknown>
}) {
  const { error } = await adminClient.from('script_audit_logs').insert({
    project_id: params.projectId,
    user_id: params.userId,
    action: params.action,
    metadata: params.metadata ?? {},
  })

  if (error && !isMissingSchemaError(error)) {
    console.warn('[screenplay][audit] failed to record audit log', {
      projectId: params.projectId,
      action: params.action,
      error: error.message,
    })
  }
}

async function safeSelectSceneRows(
  table: string,
  columns: string,
  projectId: string,
  fallbackColumns?: string,
): Promise<DbRow[]> {
  try {
    const { data, error } = await adminClient.from(table).select(columns).eq('project_id', projectId)
    if (error) {
      if (fallbackColumns && isMissingSchemaError(error)) {
        const retry = await adminClient.from(table).select(fallbackColumns).eq('project_id', projectId)
        return (retry.data ?? []) as unknown as DbRow[]
      }
      return []
    }
    return (data ?? []) as unknown as DbRow[]
  } catch {
    return []
  }
}

function collectRowSceneIds(row: DbRow, fallbackSceneIdByNum?: string | null): string[] {
  const ids = new Set<string>()
  const single = asString(row.scene_id)
  if (single) ids.add(single)
  if (Array.isArray(row.scene_ids)) {
    for (const item of row.scene_ids) {
      const val = asString(item)
      if (val) ids.add(val)
    }
  }
  const meta = asObject(row.metadata)
  if (asString(meta.sceneId)) ids.add(asString(meta.sceneId)!)
  if (Array.isArray(meta.sceneIds)) {
    for (const item of meta.sceneIds) {
      const val = asString(item)
      if (val) ids.add(val)
    }
  }
  if (ids.size === 0 && fallbackSceneIdByNum) {
    ids.add(fallbackSceneIdByNum)
  }
  return Array.from(ids)
}

export async function computeSceneLinkedCounts(
  projectId: string,
  scenes: Array<{ id: string; sceneNumber: string }>,
): Promise<Map<string, SceneLinkedCounts>> {
  const countsMap = new Map<string, SceneLinkedCounts>()
  const sceneIdByNumber = new Map<string, string>()

  for (const scene of scenes) {
    countsMap.set(scene.id, emptyLinkedCounts())
    const key = normalizeSceneNumberKey(scene.sceneNumber)
    if (key && !sceneIdByNumber.has(key)) {
      sceneIdByNumber.set(key, scene.id)
    }
  }

  const increment = (sceneId: string | null, dept: keyof SceneLinkedCounts) => {
    if (!sceneId) return
    const entry = countsMap.get(sceneId)
    if (entry) entry[dept] += 1
  }

  const incrementMany = (sceneIds: string[], dept: keyof SceneLinkedCounts) => {
    for (const sid of sceneIds) increment(sid, dept)
  }

  const [
    continuityRows,
    costumeRows,
    locationRows,
    tripRows,
    callSheetRows,
    lookRows,
    expenseRows,
    setRows,
    approvalRows,
    snapshotRows,
    planningRows,
    noteRows,
  ] = await Promise.all([
    safeSelectSceneRows('continuity_logs', 'id, scene_id, scene_ids, scene_number', projectId, 'id, scene_id, scene_number'),
    safeSelectSceneRows('costumes', 'id, scene_id, scene_ids, last_used_scene', projectId, 'id, scene_id, last_used_scene'),
    safeSelectSceneRows('locations', 'id, scene_id, scene_ids, metadata', projectId, 'id, scene_id, metadata'),
    safeSelectSceneRows('trips', 'id, scene_id, scene_ids, metadata', projectId, 'id, scene_id, metadata'),
    safeSelectSceneRows('call_sheets', 'id, scene_id, scene_ids', projectId, 'id, scene_id'),
    safeSelectSceneRows('actor_looks', 'id, scene_id, scene_ids', projectId, 'id, scene_id'),
    safeSelectSceneRows('expenses', 'id, department, scene_id, scene_ids, status', projectId, 'id, department, scene_id, status'),
    safeSelectSceneRows('set_construction', 'id, scene_id, scene_ids', projectId, 'id, scene_id'),
    safeSelectSceneRows('approvals', 'id, department, metadata', projectId),
    safeSelectSceneRows('report_snapshots', 'id, snapshot', projectId),
    safeSelectSceneRows('project_planning_sections', 'section_type, payload', projectId),
    safeSelectSceneRows('scene_director_notes', 'id, scene_id', projectId),
  ])

  for (const row of continuityRows) {
    const fallback = sceneIdByNumber.get(normalizeSceneNumberKey(asString(row.scene_number))) ?? null
    incrementMany(collectRowSceneIds(row, fallback), 'wardrobe')
  }
  for (const row of costumeRows) {
    const fallback = sceneIdByNumber.get(normalizeSceneNumberKey(asString(row.last_used_scene))) ?? null
    incrementMany(collectRowSceneIds(row, fallback), 'wardrobe')
  }
  for (const row of locationRows) {
    incrementMany(collectRowSceneIds(row), 'locations')
  }
  for (const row of tripRows) {
    incrementMany(collectRowSceneIds(row), 'transport')
  }
  for (const row of callSheetRows) {
    incrementMany(collectRowSceneIds(row), 'actors')
  }
  for (const row of lookRows) {
    incrementMany(collectRowSceneIds(row), 'actors')
  }
  for (const row of expenseRows) {
    const sids = collectRowSceneIds(row)
    incrementMany(sids, 'budget')
    if (asString(row.department) === 'art') {
      incrementMany(sids, 'art')
    }
  }
  for (const row of setRows) {
    incrementMany(collectRowSceneIds(row), 'art')
  }
  for (const row of approvalRows) {
    const meta = asObject(row.metadata)
    if (asString(meta.cameraModuleType) === 'camera_request') {
      increment(asString(meta.sceneId), 'camera')
    }
  }
  for (const row of snapshotRows) {
    const snap = asObject(row.snapshot)
    if (asString(snap.cameraModuleType) === 'wishlist_item') {
      increment(asString(snap.sceneId), 'camera')
    }
    if (asString(snap.artModuleType) === 'art_set_construction') {
      increment(asString(snap.sceneId), 'art')
    }
  }
  for (const row of planningRows) {
    const payload = asObject(row.payload)
    const departments = Array.isArray(payload.departments) ? payload.departments : []
    for (const dept of departments) {
      const deptObj = asObject(dept)
      const items = Array.isArray(deptObj.items) ? deptObj.items : Array.isArray(deptObj.roles) ? deptObj.roles : []
      for (const item of items) {
        const obj = asObject(item)
        const sids = new Set<string>()
        if (asString(obj.sceneId)) sids.add(asString(obj.sceneId)!)
        if (Array.isArray(obj.sceneIds)) {
          for (const sid of obj.sceneIds) {
            if (asString(sid)) sids.add(asString(sid)!)
          }
        }
        incrementMany(Array.from(sids), 'budget')
      }
    }
    const castRows = Array.isArray(payload.rows) ? payload.rows : []
    for (const rowItem of castRows) {
      increment(asString(asObject(rowItem).sceneId), 'budget')
    }
  }
  for (const row of noteRows) {
    increment(asString(row.scene_id), 'notes')
  }

  return countsMap
}

export async function getProjectScenes(
  projectId: string,
  permissions: ScreenplayPermissions,
): Promise<ScreenplayScenesResponse> {
  const cacheKey = projectScenesCacheKey(projectId)
  const cached = await getCacheJson<{ scenes: ScriptSceneRecord[]; activeScript: ScriptRevisionRecord | null }>(cacheKey)
  if (cached) {
    return {
      scenes: cached.scenes,
      activeScript: cached.activeScript,
      permissions,
    }
  }

  const scenesSelectWithRevision =
    'id, project_id, script_id, scene_number, sort_order, slugline, int_ext, location_name, time_of_day, act_label, shoot_day, characters, page_eighths, synopsis, status, revision_state, last_revised_draft, revised_after_wrap, wrapped_at, updated_by, updated_at'
  const scenesSelectFallback =
    'id, project_id, script_id, scene_number, sort_order, slugline, int_ext, location_name, time_of_day, act_label, shoot_day, characters, page_eighths, synopsis, status, wrapped_at, updated_by, updated_at'

  let scenesRes = await adminClient
    .from('script_scenes')
    .select(scenesSelectWithRevision)
    .eq('project_id', projectId)
    .order('sort_order', { ascending: true })

  if (scenesRes.error && isMissingSchemaError(scenesRes.error)) {
    scenesRes = await adminClient
      .from('script_scenes')
      .select(scenesSelectFallback)
      .eq('project_id', projectId)
      .order('sort_order', { ascending: true })
  }

  const activeScriptRes = await adminClient
    .from('scripts')
    .select(
      'id, project_id, uploaded_by, title, draft_label, revision_color, file_format, file_size_bytes, total_pages, total_scenes, is_active, is_locked, created_at',
    )
    .eq('project_id', projectId)
    .eq('is_active', true)
    .maybeSingle()

  if (scenesRes.error) throw scenesRes.error
  if (activeScriptRes.error && !isMissingSchemaError(activeScriptRes.error)) throw activeScriptRes.error

  const sceneRows = (scenesRes.data ?? []) as DbRow[]
  const countsMap = await computeSceneLinkedCounts(
    projectId,
    sceneRows.map(r => ({ id: String(r.id), sceneNumber: asString(r.scene_number) ?? '' })),
  )

  const scenes = sceneRows.map(row => mapSceneRow(row, countsMap.get(String(row.id))))

  let activeScript: ScriptRevisionRecord | null = null
  if (activeScriptRes.data) {
    const row = activeScriptRes.data as DbRow
    const userNames = await loadUserNames([asString(row.uploaded_by)])
    activeScript = mapScriptRow(row, userNames)
  }

  await setCacheJson(cacheKey, { scenes, activeScript }, SCENES_CACHE_TTL_SECONDS)

  return {
    scenes,
    activeScript,
    permissions,
  }
}

export async function listProjectScripts(projectId: string): Promise<ScriptRevisionRecord[]> {
  const { data, error } = await adminClient
    .from('scripts')
    .select(
      'id, project_id, uploaded_by, title, draft_label, revision_color, file_format, file_size_bytes, total_pages, total_scenes, is_active, is_locked, created_at',
    )
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })

  if (error) throw error

  const rows = (data ?? []) as DbRow[]
  const userNames = await loadUserNames(rows.map(r => asString(r.uploaded_by)))
  return rows.map(row => mapScriptRow(row, userNames))
}

export async function uploadProjectScript(params: {
  projectId: string
  userId: string
  file: Express.Multer.File
  input: UploadScriptInput
}) {
  if (!params.file.buffer || params.file.buffer.length === 0) {
    throw new HttpError(400, 'Uploaded script file is empty.')
  }
  const fileBuffer = Buffer.isBuffer(params.file.buffer)
    ? params.file.buffer
    : Buffer.from(params.file.buffer)

  const parsed = await parseUploadedScriptFile(params.file)
  const stored = await storeFile(params.projectId, 'scripts', {
    buffer: fileBuffer,
    originalname: `script.${parsed.fileFormat}`,
    mimetype: params.file.mimetype,
  })

  const fallbackTitle = params.file.originalname
    ? params.file.originalname.replace(/\.[^/.]+$/, '').slice(0, 120)
    : 'Production Script'
  const title = params.input.title?.trim() || fallbackTitle || 'Production Script'

  let scriptId = ''
  try {
    const { data: insertedScript, error: insertError } = await adminClient
      .from('scripts')
      .insert({
        project_id: params.projectId,
        uploaded_by: params.userId,
        title,
        draft_label: params.input.draftLabel.trim(),
        revision_color: params.input.revisionColor,
        file_format: parsed.fileFormat,
        storage_path: stored.storagePath,
        file_size_bytes: params.file.size ?? fileBuffer.length,
        total_pages: parsed.totalPages,
        total_scenes: parsed.scenes.length,
        is_active: false,
        is_locked: false,
      })
      .select(
        'id, project_id, uploaded_by, title, draft_label, revision_color, file_format, file_size_bytes, total_pages, total_scenes, is_active, is_locked, created_at',
      )
      .single()

    if (insertError || !insertedScript) {
      throw insertError ?? new Error('Could not save script record.')
    }

    scriptId = String((insertedScript as DbRow).id)

    const { error: activateErr } = await adminClient.rpc('activate_project_script', {
      p_project_id: params.projectId,
      p_script_id: scriptId,
    })

    if (activateErr) {
      await adminClient
        .from('scripts')
        .update({ is_active: false })
        .eq('project_id', params.projectId)
        .eq('is_active', true)
      const { error: fallbackActErr } = await adminClient
        .from('scripts')
        .update({ is_active: true })
        .eq('id', scriptId)
        .eq('project_id', params.projectId)
      if (fallbackActErr) throw fallbackActErr
    }

    // Replace mode clears pending AI proposals and resets scenes cleanly before inserting the fresh draft
    if (params.input.importMode === 'replace') {
      await adminClient
        .from('ai_budget_proposals')
        .delete()
        .eq('project_id', params.projectId)
        .eq('status', 'pending_review')

      await adminClient
        .from('script_scenes')
        .delete()
        .eq('project_id', params.projectId)
    }

    // Revision-safe re-import: match existing scenes by scene_number or normalized slugline
    const existingRows =
      params.input.importMode === 'replace'
        ? []
        : (
            await adminClient
              .from('script_scenes')
              .select('id, scene_number, slugline, status, wrapped_at, shoot_day')
              .eq('project_id', params.projectId)
              .order('sort_order', { ascending: true })
          ).data ?? []

    const existingScenes = (existingRows ?? []) as Array<{
      id: string
      scene_number: string
      slugline: string
      status: SceneStatus
      wrapped_at: string | null
      shoot_day: string | null
    }>

    const matchedExistingIds = new Set<string>()
    const byNumber = new Map<string, typeof existingScenes[number]>()
    const bySlug = new Map<string, typeof existingScenes[number][]>()

    for (const row of existingScenes) {
      const numKey = normalizeSceneNumberKey(row.scene_number)
      if (numKey && !byNumber.has(numKey)) {
        byNumber.set(numKey, row)
      }
      const slugKey = normalizeSluglineKey(row.slugline)
      if (slugKey) {
        const list = bySlug.get(slugKey) ?? []
        list.push(row)
        bySlug.set(slugKey, list)
      }
    }

    const toUpdate: Array<{ existing: typeof existingScenes[number]; parsedScene: typeof parsed.scenes[number] }> = []
    const toInsert: Array<typeof parsed.scenes[number]> = []

    for (const scene of parsed.scenes) {
      const numKey = normalizeSceneNumberKey(scene.sceneNumber)
      const slugKey = normalizeSluglineKey(scene.slugline)
      let match = numKey ? byNumber.get(numKey) : undefined
      if (match && matchedExistingIds.has(match.id)) {
        match = undefined
      }
      if (!match && slugKey) {
        const candidates = bySlug.get(slugKey) ?? []
        match = candidates.find(candidate => !matchedExistingIds.has(candidate.id))
      }

      if (match) {
        matchedExistingIds.add(match.id)
        toUpdate.push({ existing: match, parsedScene: scene })
      } else {
        toInsert.push(scene)
      }
    }

    const nowIso = new Date().toISOString()

    // Update matched scenes (preserving status, wrapped_at, shoot_day, and scene UUID!)
    await Promise.all(
      toUpdate.map(({ existing, parsedScene }) => {
        const nextStatus: SceneStatus = existing.status === 'omitted' ? 'drafted' : existing.status
        return adminClient
          .from('script_scenes')
          .update({
            script_id: scriptId,
            scene_number: parsedScene.sceneNumber,
            sort_order: parsedScene.sortOrder,
            slugline: parsedScene.slugline,
            int_ext: parsedScene.intExt,
            location_name: parsedScene.locationName,
            time_of_day: parsedScene.timeOfDay,
            act_label: parsedScene.actLabel,
            characters: parsedScene.characters,
            page_eighths: parsedScene.pageEighths,
            synopsis: parsedScene.synopsis,
            encrypted_body: parsedScene.body,
            status: nextStatus,
            updated_by: params.userId,
            updated_at: nowIso,
          })
          .eq('id', existing.id)
          .eq('project_id', params.projectId)
      }),
    )

    // Insert new scenes
    if (toInsert.length > 0) {
      const insertPayloads = toInsert.map(scene => ({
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
        updated_by: params.userId,
        updated_at: nowIso,
      }))

      const { error: insertScenesErr } = await adminClient.from('script_scenes').insert(insertPayloads)
      if (insertScenesErr) throw insertScenesErr
    }

    // Mark unmatched existing scenes as omitted (never hard-delete so department links stay intact)
    const toOmit = existingScenes.filter(
      row => !matchedExistingIds.has(row.id) && row.status !== 'omitted',
    )
    if (toOmit.length > 0) {
      const { error: omitErr } = await adminClient
        .from('script_scenes')
        .update({
          status: 'omitted',
          updated_by: params.userId,
          updated_at: nowIso,
        })
        .eq('project_id', params.projectId)
        .in('id', toOmit.map(r => r.id))
      if (omitErr) throw omitErr
    }

    await Promise.all([
      invalidateProjectScenesCache(params.projectId),
      logScriptAudit({
        projectId: params.projectId,
        userId: params.userId,
        action: 'script_uploaded',
        metadata: {
          scriptId,
          title,
          draftLabel: params.input.draftLabel.trim(),
          revisionColor: params.input.revisionColor,
          fileFormat: parsed.fileFormat,
          updatedCount: toUpdate.length,
          addedCount: toInsert.length,
          omittedCount: toOmit.length,
          totalScenes: parsed.scenes.length,
        },
      }),
    ])

    emitDepartmentEvent(params.projectId, 'screenplay', 'script_uploaded', {
      scriptId,
      draftLabel: params.input.draftLabel.trim(),
      totalScenes: parsed.scenes.length,
    })

    const userNames = await loadUserNames([params.userId])
    const scriptRecord = mapScriptRow(
      { ...(insertedScript as DbRow), is_active: true },
      userNames,
    )

    return {
      script: scriptRecord,
      summary: {
        updatedCount: toUpdate.length,
        addedCount: toInsert.length,
        omittedCount: toOmit.length,
        totalScenes: parsed.scenes.length,
        isReimport: existingScenes.length > 0,
      },
    }
  } catch (err) {
    if (!scriptId) {
      await removeFile(stored.storagePath, PRIVATE_BUCKET)
    }
    throw err
  }
}

export async function setScriptLockState(params: {
  projectId: string
  scriptId: string
  isLocked: boolean
  userId: string
}): Promise<ScriptRevisionRecord> {
  const { data, error } = await adminClient
    .from('scripts')
    .update({ is_locked: params.isLocked })
    .eq('project_id', params.projectId)
    .eq('id', params.scriptId)
    .select(
      'id, project_id, uploaded_by, title, draft_label, revision_color, file_format, file_size_bytes, total_pages, total_scenes, is_active, is_locked, created_at',
    )
    .maybeSingle()

  if (error) throw error
  if (!data) throw new HttpError(404, 'Script revision not found.')

  await Promise.all([
    invalidateProjectScenesCache(params.projectId),
    logScriptAudit({
      projectId: params.projectId,
      userId: params.userId,
      action: params.isLocked ? 'script_locked' : 'script_unlocked',
      metadata: {
        scriptId: params.scriptId,
        draftLabel: (data as DbRow).draft_label,
      },
    }),
  ])

  const userNames = await loadUserNames([asString((data as DbRow).uploaded_by)])
  return mapScriptRow(data as DbRow, userNames)
}

export async function deleteScriptRevision(params: {
  projectId: string
  scriptId: string
  userId: string
}) {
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

  const { error: deleteErr } = await adminClient
    .from('scripts')
    .delete()
    .eq('project_id', params.projectId)
    .eq('id', params.scriptId)

  if (deleteErr) throw deleteErr

  await removeFile(asString(row.storage_path), PRIVATE_BUCKET)

  // If the active script was deleted, activate the most recent remaining revision if any
  if (row.is_active) {
    const { data: latest } = await adminClient
      .from('scripts')
      .select('id')
      .eq('project_id', params.projectId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (latest?.id) {
      await adminClient.rpc('activate_project_script', {
        p_project_id: params.projectId,
        p_script_id: String(latest.id),
      })
    }
  }

  await Promise.all([
    invalidateProjectScenesCache(params.projectId),
    logScriptAudit({
      projectId: params.projectId,
      userId: params.userId,
      action: 'script_deleted',
      metadata: {
        scriptId: params.scriptId,
        draftLabel: row.draft_label,
      },
    }),
  ])
}

export async function readScriptForViewer(params: {
  projectId: string
  scriptId: string
  userId: string
  fullName: string
  email: string | null
}) {
  const { data: scriptRow, error: scriptErr } = await adminClient
    .from('scripts')
    .select(
      'id, project_id, uploaded_by, title, draft_label, revision_color, file_format, file_size_bytes, total_pages, total_scenes, is_active, is_locked, created_at',
    )
    .eq('project_id', params.projectId)
    .eq('id', params.scriptId)
    .maybeSingle()

  if (scriptErr) throw scriptErr
  if (!scriptRow) throw new HttpError(404, 'Script revision not found.')

  const { data: sceneRows, error: scenesErr } = await adminClient
    .from('script_scenes')
    .select(
      'id, project_id, script_id, scene_number, sort_order, slugline, int_ext, location_name, time_of_day, act_label, shoot_day, characters, page_eighths, synopsis, encrypted_body, status, wrapped_at, updated_by, updated_at',
    )
    .eq('project_id', params.projectId)
    .neq('status', 'omitted')
    .order('sort_order', { ascending: true })

  if (scenesErr) throw scenesErr

  const userNames = await loadUserNames([asString((scriptRow as DbRow).uploaded_by)])
  const script = mapScriptRow(scriptRow as DbRow, userNames)

  const scenes = ((sceneRows ?? []) as DbRow[]).map(row => ({
    ...mapSceneRow(row),
    body: String(row.encrypted_body ?? ''),
  }))

  await logScriptAudit({
    projectId: params.projectId,
    userId: params.userId,
    action: 'script_viewed',
    metadata: {
      scriptId: params.scriptId,
      draftLabel: script.draftLabel,
    },
  })

  return {
    script,
    scenes,
    watermark: {
      fullName: params.fullName,
      email: params.email ?? '',
      viewedAt: new Date().toISOString(),
    },
  }
}

export async function getScriptDownloadUrl(params: {
  projectId: string
  scriptId: string
  userId: string
}) {
  const { data: scriptRow, error } = await adminClient
    .from('scripts')
    .select('id, title, draft_label, file_format, storage_path')
    .eq('project_id', params.projectId)
    .eq('id', params.scriptId)
    .maybeSingle()

  if (error) throw error
  if (!scriptRow) throw new HttpError(404, 'Script revision not found.')

  const row = scriptRow as DbRow
  const storagePath = asString(row.storage_path)
  if (!storagePath) {
    throw new HttpError(404, 'Script file path not found.')
  }

  const safeBase = `${asString(row.title) ?? 'script'}-${asString(row.draft_label) ?? 'draft'}`
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  const fileName = `${safeBase || 'script'}.${asString(row.file_format) ?? 'pdf'}`

  const { data: signed, error: signErr } = await adminClient.storage
    .from(PRIVATE_BUCKET)
    .createSignedUrl(storagePath, 300, { download: fileName })

  if (signErr || !signed?.signedUrl) {
    throw new HttpError(500, 'Could not generate script download link.')
  }

  await logScriptAudit({
    projectId: params.projectId,
    userId: params.userId,
    action: 'script_downloaded',
    metadata: {
      scriptId: params.scriptId,
      draftLabel: row.draft_label,
    },
  })

  return {
    signedUrl: signed.signedUrl,
    expiresInSeconds: 300,
    fileName,
  }
}

export async function getSceneDetail(
  projectId: string,
  sceneId: string,
): Promise<ScriptSceneDetailRecord> {
  const { data: row, error } = await adminClient
    .from('script_scenes')
    .select(
      'id, project_id, script_id, scene_number, sort_order, slugline, int_ext, location_name, time_of_day, act_label, shoot_day, characters, page_eighths, synopsis, encrypted_body, status, wrapped_at, updated_by, updated_at',
    )
    .eq('project_id', projectId)
    .eq('id', sceneId)
    .maybeSingle()

  if (error) throw error
  if (!row) throw new HttpError(404, 'Scene not found.')

  const sceneRow = row as DbRow
  const sceneNumKey = normalizeSceneNumberKey(asString(sceneRow.scene_number))

  const [
    continuityRows,
    costumeRows,
    locationRows,
    tripRows,
    callSheetRows,
    expenseRows,
    setRows,
    approvalRows,
    snapshotRows,
    planningRows,
    noteRows,
  ] = await Promise.all([
    safeSelectSceneRows('continuity_logs', 'id, scene_id, scene_ids, scene_number, character_name, actor_name', projectId, 'id, scene_id, scene_number, character_name, actor_name'),
    safeSelectSceneRows('costumes', 'id, scene_id, scene_ids, title, character_name, status, last_used_scene', projectId, 'id, scene_id, title, character_name, status, last_used_scene'),
    safeSelectSceneRows('locations', 'id, name, address, status, scene_id, scene_ids, metadata', projectId, 'id, name, address, status, scene_id, metadata'),
    safeSelectSceneRows('trips', 'id, origin, destination, purpose, status, scene_id, scene_ids, metadata', projectId, 'id, origin, destination, purpose, status, scene_id, metadata'),
    safeSelectSceneRows('call_sheets', 'id, shoot_date, location, time_in, scene_id, scene_ids', projectId, 'id, shoot_date, location, time_in, scene_id'),
    safeSelectSceneRows('expenses', 'id, department, title, category, amount, status, scene_id, scene_ids', projectId, 'id, department, title, category, amount, status, scene_id'),
    safeSelectSceneRows('set_construction', 'id, set_name, status, scene_id, scene_ids', projectId, 'id, set_name, status, scene_id'),
    safeSelectSceneRows('approvals', 'id, request_title, status, metadata', projectId),
    safeSelectSceneRows('report_snapshots', 'id, title, snapshot', projectId),
    safeSelectSceneRows('project_planning_sections', 'section_type, payload', projectId),
    safeSelectSceneRows('scene_director_notes', 'id, scene_id', projectId),
  ])

  const linkedItems: SceneLinkedItems = {
    wardrobe: [],
    locations: [],
    transport: [],
    budget: [],
    actors: [],
    art: [],
    camera: [],
  }

  for (const r of continuityRows) {
    const match =
      asString(r.scene_id) === sceneId ||
      (!asString(r.scene_id) && sceneNumKey && normalizeSceneNumberKey(asString(r.scene_number)) === sceneNumKey)
    if (match) {
      linkedItems.wardrobe.push({
        id: String(r.id),
        label: asString(r.character_name) ?? 'Continuity Log',
        subtitle: asString(r.actor_name) ? `Actor: ${r.actor_name}` : `SC ${r.scene_number}`,
        status: 'logged',
      })
    }
  }
  for (const r of costumeRows) {
    const match =
      asString(r.scene_id) === sceneId ||
      (!asString(r.scene_id) && sceneNumKey && normalizeSceneNumberKey(asString(r.last_used_scene)) === sceneNumKey)
    if (match) {
      linkedItems.wardrobe.push({
        id: String(r.id),
        label: asString(r.title) ?? 'Costume',
        subtitle: asString(r.character_name),
        status: asString(r.status),
      })
    }
  }
  for (const r of locationRows) {
    if (collectRowSceneIds(r).includes(sceneId)) {
      linkedItems.locations.push({
        id: String(r.id),
        label: asString(r.name) ?? 'Location',
        subtitle: asString(r.address),
        status: asString(r.status),
      })
    }
  }
  for (const r of tripRows) {
    if (collectRowSceneIds(r).includes(sceneId)) {
      linkedItems.transport.push({
        id: String(r.id),
        label: asString(r.purpose) ?? 'Unit Trip',
        subtitle: [asString(r.origin), asString(r.destination)].filter(Boolean).join(' -> ') || null,
        status: asString(r.status),
      })
    }
  }
  for (const r of callSheetRows) {
    if (collectRowSceneIds(r).includes(sceneId)) {
      linkedItems.actors.push({
        id: String(r.id),
        label: `Call Sheet · ${asString(r.shoot_date) ?? ''}`,
        subtitle: [asString(r.location), asString(r.time_in)].filter(Boolean).join(' · ') || null,
      })
    }
  }
  for (const r of expenseRows) {
    if (asString(r.scene_id) === sceneId) {
      const amount = asNumber(r.amount, 0)
      linkedItems.budget.push({
        id: String(r.id),
        label: asString(r.title) ?? 'Expense',
        subtitle: asString(r.department),
        amount,
      })
      if (asString(r.department) === 'art') {
        linkedItems.art.push({
          id: String(r.id),
          label: asString(r.title) ?? 'Art Expense',
          subtitle: asString(r.category),
          status: asString(r.status),
        })
      }
    }
  }
  for (const r of setRows) {
    if (asString(r.scene_id) === sceneId) {
      linkedItems.art.push({
        id: String(r.id),
        label: asString(r.set_name) ?? 'Set Build',
        subtitle: 'Set construction',
        status: asString(r.status),
      })
    }
  }
  for (const r of approvalRows) {
    const meta = asObject(r.metadata)
    if (asString(meta.cameraModuleType) === 'camera_request' && asString(meta.sceneId) === sceneId) {
      linkedItems.camera.push({
        id: String(r.id),
        label: asString(r.request_title) ?? 'Camera Request',
        subtitle: 'Gear request',
        status: asString(meta.workflowStatus) ?? asString(r.status),
      })
    }
  }
  for (const r of snapshotRows) {
    const snap = asObject(r.snapshot)
    if (asString(snap.cameraModuleType) === 'wishlist_item' && asString(snap.sceneId) === sceneId) {
      linkedItems.camera.push({
        id: String(r.id),
        label: asString(r.title) ?? asString(snap.itemName) ?? 'Wishlist Item',
        subtitle: asString(snap.category),
        status: 'wishlist',
      })
    }
  }
  for (const r of planningRows) {
    const payload = asObject(r.payload)
    const departments = Array.isArray(payload.departments) ? payload.departments : []
    for (const dept of departments) {
      const deptObj = asObject(dept)
      const deptName = asString(deptObj.name) ?? 'Budget'
      const items = Array.isArray(deptObj.items) ? deptObj.items : Array.isArray(deptObj.roles) ? deptObj.roles : []
      for (const item of items) {
        const obj = asObject(item)
        const matchesScene =
          asString(obj.sceneId) === sceneId
          || (Array.isArray(obj.sceneIds) && obj.sceneIds.some(sid => asString(sid) === sceneId))
        if (matchesScene) {
          const qty = asNumber(obj.qty ?? obj.estimatedCount, 0)
          const rate = asNumber(obj.rate ?? obj.dailyWage, 0)
          const days = asNumber(obj.numberOfDays ?? obj.shootDays, 1)
          const buf = asNumber(obj.bufferPercent, 0)
          const amount = qty * rate * days * (1 + buf / 100)
          linkedItems.budget.push({
            id: asString(obj.id) ?? randomUUID(),
            label: asString(obj.item ?? obj.role) ?? 'Planned Line Item',
            subtitle: deptName,
            amount: Number(amount.toFixed(2)),
          })
        }
      }
    }
  }

  const notesCount = noteRows.filter(r => asString(r.scene_id) === sceneId).length

  const base = mapSceneRow(sceneRow, {
    wardrobe: linkedItems.wardrobe.length,
    locations: linkedItems.locations.length,
    transport: linkedItems.transport.length,
    budget: linkedItems.budget.length,
    actors: linkedItems.actors.length,
    art: linkedItems.art.length,
    camera: linkedItems.camera.length,
    notes: notesCount,
  })

  return {
    ...base,
    body: String(sceneRow.encrypted_body ?? ''),
    linkedItems,
  }
}

export async function createManualScene(params: {
  projectId: string
  userId: string
  input: CreateSceneInput
}): Promise<ScriptSceneRecord> {
  const { data: maxRow } = await adminClient
    .from('script_scenes')
    .select('sort_order')
    .eq('project_id', params.projectId)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle()

  const nextSort = params.input.sortOrder ?? (asNumber((maxRow as DbRow | null)?.sort_order, 0) + 1)
  const parsedSlug = parseSluglineFields(params.input.slugline)
  const cleanBody = sanitizeScreenplayText(params.input.body || '')
  const cleanCharacters = Array.from(
    new Set(params.input.characters.map(c => c.trim().toUpperCase()).filter(Boolean)),
  )

  const { data, error } = await adminClient
    .from('script_scenes')
    .insert({
      project_id: params.projectId,
      scene_number: params.input.sceneNumber.trim(),
      sort_order: nextSort,
      slugline: parsedSlug.slugline,
      int_ext: params.input.intExt || parsedSlug.intExt,
      location_name: params.input.locationName ?? parsedSlug.locationName,
      time_of_day: params.input.timeOfDay ?? parsedSlug.timeOfDay,
      act_label: params.input.actLabel ?? null,
      shoot_day: params.input.shootDay ?? null,
      characters: cleanCharacters,
      page_eighths: params.input.pageEighths,
      synopsis: params.input.synopsis ?? null,
      encrypted_body: cleanBody,
      status: params.input.status === 'in_progress' ? 'scheduled' : params.input.status,
      updated_by: params.userId,
    })
    .select(
      'id, project_id, script_id, scene_number, sort_order, slugline, int_ext, location_name, time_of_day, act_label, shoot_day, characters, page_eighths, synopsis, status, wrapped_at, updated_by, updated_at',
    )
    .single()

  if (error || !data) throw error ?? new HttpError(500, 'Could not create scene.')

  let resultRow = data as DbRow
  if (params.input.status === 'in_progress') {
    await updateWorkingSceneStatus({
      projectId: params.projectId,
      sceneId: String(resultRow.id),
      userId: params.userId,
      input: { status: 'in_progress', demoteCurrentTo: 'scheduled' },
    })
    resultRow = { ...resultRow, status: 'in_progress' }
  }

  await invalidateProjectScenesCache(params.projectId)
  await logScriptAudit({
    projectId: params.projectId,
    userId: params.userId,
    action: 'scene_created',
    metadata: { sceneId: resultRow.id, sceneNumber: resultRow.scene_number },
  })

  emitDepartmentEvent(params.projectId, 'screenplay', 'scenes_updated', {
    sceneId: resultRow.id,
  })

  return mapSceneRow(resultRow)
}

export async function updateSceneMetadata(params: {
  projectId: string
  sceneId: string
  userId: string
  input: UpdateSceneInput
}): Promise<ScriptSceneRecord> {
  const updates: Record<string, unknown> = {
    updated_by: params.userId,
    updated_at: new Date().toISOString(),
  }

  if (params.input.sceneNumber !== undefined) updates.scene_number = params.input.sceneNumber.trim()
  if (params.input.sortOrder !== undefined) updates.sort_order = params.input.sortOrder
  if (params.input.slugline !== undefined) {
    const parsedSlug = parseSluglineFields(params.input.slugline)
    updates.slugline = parsedSlug.slugline
    if (params.input.intExt === undefined) updates.int_ext = parsedSlug.intExt
    if (params.input.locationName === undefined) updates.location_name = parsedSlug.locationName
    if (params.input.timeOfDay === undefined) updates.time_of_day = parsedSlug.timeOfDay
  }
  if (params.input.intExt !== undefined) updates.int_ext = params.input.intExt
  if (params.input.locationName !== undefined) updates.location_name = params.input.locationName
  if (params.input.timeOfDay !== undefined) updates.time_of_day = params.input.timeOfDay
  if (params.input.actLabel !== undefined) updates.act_label = params.input.actLabel
  if (params.input.shootDay !== undefined) updates.shoot_day = params.input.shootDay
  if (params.input.characters !== undefined) {
    updates.characters = Array.from(
      new Set(params.input.characters.map(c => c.trim().toUpperCase()).filter(Boolean)),
    )
  }
  if (params.input.pageEighths !== undefined) updates.page_eighths = params.input.pageEighths
  if (params.input.synopsis !== undefined) updates.synopsis = params.input.synopsis
  if (params.input.body !== undefined) updates.encrypted_body = sanitizeScreenplayText(params.input.body)

  const { data, error } = await adminClient
    .from('script_scenes')
    .update(updates)
    .eq('project_id', params.projectId)
    .eq('id', params.sceneId)
    .select(
      'id, project_id, script_id, scene_number, sort_order, slugline, int_ext, location_name, time_of_day, act_label, shoot_day, characters, page_eighths, synopsis, status, wrapped_at, updated_by, updated_at',
    )
    .maybeSingle()

  if (error) throw error
  if (!data) throw new HttpError(404, 'Scene not found.')

  await invalidateProjectScenesCache(params.projectId)
  emitDepartmentEvent(params.projectId, 'screenplay', 'scenes_updated', {
    sceneId: params.sceneId,
  })

  return mapSceneRow(data as DbRow)
}

export async function updateWorkingSceneStatus(params: {
  projectId: string
  sceneId: string
  userId: string
  input: UpdateSceneStatusInput
}) {
  const { data, error } = await adminClient.rpc('set_script_scene_status', {
    p_project_id: params.projectId,
    p_scene_id: params.sceneId,
    p_status: params.input.status,
    p_user_id: params.userId,
    p_demote_status: params.input.demoteCurrentTo,
  })

  if (error) {
    if ((error as { code?: string }).code === 'P0002') {
      throw new HttpError(404, 'Scene not found.')
    }
    throw error
  }

  const rpcRow = Array.isArray(data) ? (data[0] as DbRow | undefined) : (data as DbRow | null)

  const { data: updatedScene, error: fetchErr } = await adminClient
    .from('script_scenes')
    .select(
      'id, project_id, script_id, scene_number, sort_order, slugline, int_ext, location_name, time_of_day, act_label, shoot_day, characters, page_eighths, synopsis, status, wrapped_at, updated_by, updated_at',
    )
    .eq('project_id', params.projectId)
    .eq('id', params.sceneId)
    .single()

  if (fetchErr || !updatedScene) throw fetchErr ?? new HttpError(404, 'Scene not found.')

  await Promise.all([
    invalidateProjectScenesCache(params.projectId),
    logScriptAudit({
      projectId: params.projectId,
      userId: params.userId,
      action: 'scene_status_updated',
      metadata: {
        sceneId: params.sceneId,
        sceneNumber: (updatedScene as DbRow).scene_number,
        status: params.input.status,
        demotedSceneId: rpcRow?.demoted_scene_id ?? null,
      },
    }),
  ])

  emitDepartmentEvent(params.projectId, 'screenplay', 'working_scene_updated', {
    sceneId: params.sceneId,
    status: params.input.status,
  })

  return {
    scene: mapSceneRow(updatedScene as DbRow),
    demotedSceneId: asString(rpcRow?.demoted_scene_id),
    targetPreviousStatus: asString(rpcRow?.target_previous_status) as SceneStatus | null,
  }
}

export async function advanceWorkingScene(params: {
  projectId: string
  userId: string
  nextSceneId?: string | null
}) {
  const { data, error } = await adminClient.rpc('advance_working_scene', {
    p_project_id: params.projectId,
    p_user_id: params.userId,
    p_next_scene_id: params.nextSceneId ?? null,
  })

  if (error) throw error

  const rpcRow = Array.isArray(data) ? (data[0] as DbRow | undefined) : (data as DbRow | null)
  const wrappedSceneId = asString(rpcRow?.wrapped_scene_id)
  const nextSceneId = asString(rpcRow?.next_scene_id)

  const ids = [wrappedSceneId, nextSceneId].filter((id): id is string => Boolean(id))
  const { data: affectedRows } = ids.length > 0
    ? await adminClient
        .from('script_scenes')
        .select(
          'id, project_id, script_id, scene_number, sort_order, slugline, int_ext, location_name, time_of_day, act_label, shoot_day, characters, page_eighths, synopsis, status, wrapped_at, updated_by, updated_at',
        )
        .eq('project_id', params.projectId)
        .in('id', ids)
    : { data: [] }

  const byId = new Map(((affectedRows ?? []) as DbRow[]).map(r => [String(r.id), mapSceneRow(r)]))

  await Promise.all([
    invalidateProjectScenesCache(params.projectId),
    logScriptAudit({
      projectId: params.projectId,
      userId: params.userId,
      action: 'working_scene_advanced',
      metadata: {
        wrappedSceneId,
        nextSceneId,
      },
    }),
  ])

  emitDepartmentEvent(params.projectId, 'screenplay', 'working_scene_updated', {
    wrappedSceneId,
    nextSceneId,
  })

  return {
    wrappedScene: wrappedSceneId ? byId.get(wrappedSceneId) ?? null : null,
    nextScene: nextSceneId ? byId.get(nextSceneId) ?? null : null,
  }
}

export async function listSceneDirectorNotes(
  projectId: string,
  sceneId: string,
): Promise<DirectorNoteRecord[]> {
  const { data, error } = await adminClient
    .from('scene_director_notes')
    .select(
      'id, project_id, scene_id, shot_number, shot_type, lens_notes, encrypted_note, is_completed, created_by, created_at',
    )
    .eq('project_id', projectId)
    .eq('scene_id', sceneId)
    .order('created_at', { ascending: true })

  if (error) throw error

  const rows = (data ?? []) as DbRow[]
  const userNames = await loadUserNames(rows.map(r => asString(r.created_by)))
  return rows.map(row => mapDirectorNoteRow(row, userNames))
}

export async function createSceneDirectorNote(params: {
  projectId: string
  sceneId: string
  userId: string
  input: CreateDirectorNoteInput
}): Promise<DirectorNoteRecord> {
  const { data: sceneCheck, error: sceneErr } = await adminClient
    .from('script_scenes')
    .select('id')
    .eq('project_id', params.projectId)
    .eq('id', params.sceneId)
    .maybeSingle()

  if (sceneErr) throw sceneErr
  if (!sceneCheck) throw new HttpError(404, 'Scene not found.')

  const cleanNote = sanitizeScreenplayText(params.input.note)
  if (!cleanNote) {
    throw new HttpError(400, 'Note content cannot be empty.')
  }

  const { data, error } = await adminClient
    .from('scene_director_notes')
    .insert({
      project_id: params.projectId,
      scene_id: params.sceneId,
      shot_number: params.input.shotNumber ?? null,
      shot_type: params.input.shotType ?? 'Note',
      lens_notes: params.input.lensNotes ?? null,
      encrypted_note: cleanNote,
      is_completed: params.input.isCompleted,
      created_by: params.userId,
    })
    .select(
      'id, project_id, scene_id, shot_number, shot_type, lens_notes, encrypted_note, is_completed, created_by, created_at',
    )
    .single()

  if (error || !data) throw error ?? new HttpError(500, 'Could not save director note.')

  await invalidateProjectScenesCache(params.projectId)
  const userNames = await loadUserNames([params.userId])
  return mapDirectorNoteRow(data as DbRow, userNames)
}

export async function updateSceneDirectorNote(params: {
  projectId: string
  sceneId: string
  noteId: string
  input: UpdateDirectorNoteInput
}): Promise<DirectorNoteRecord> {
  const updates: Record<string, unknown> = {}
  if (params.input.shotNumber !== undefined) updates.shot_number = params.input.shotNumber
  if (params.input.shotType !== undefined) updates.shot_type = params.input.shotType
  if (params.input.lensNotes !== undefined) updates.lens_notes = params.input.lensNotes
  if (params.input.note !== undefined) {
    const cleanNote = sanitizeScreenplayText(params.input.note)
    if (!cleanNote) throw new HttpError(400, 'Note content cannot be empty.')
    updates.encrypted_note = cleanNote
  }
  if (params.input.isCompleted !== undefined) updates.is_completed = params.input.isCompleted

  const { data, error } = await adminClient
    .from('scene_director_notes')
    .update(updates)
    .eq('project_id', params.projectId)
    .eq('scene_id', params.sceneId)
    .eq('id', params.noteId)
    .select(
      'id, project_id, scene_id, shot_number, shot_type, lens_notes, encrypted_note, is_completed, created_by, created_at',
    )
    .maybeSingle()

  if (error) throw error
  if (!data) throw new HttpError(404, 'Director note not found.')

  const userNames = await loadUserNames([asString((data as DbRow).created_by)])
  return mapDirectorNoteRow(data as DbRow, userNames)
}

export async function deleteSceneDirectorNote(params: {
  projectId: string
  sceneId: string
  noteId: string
}) {
  const { data, error } = await adminClient
    .from('scene_director_notes')
    .delete()
    .eq('project_id', params.projectId)
    .eq('scene_id', params.sceneId)
    .eq('id', params.noteId)
    .select('id')
    .maybeSingle()

  if (error) throw error
  if (!data) throw new HttpError(404, 'Director note not found.')

  await invalidateProjectScenesCache(params.projectId)
}
