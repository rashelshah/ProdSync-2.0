import type { GoogleGenAI as GoogleGenAIClient } from '@google/genai' with { 'resolution-mode': 'import' }
import crypto, { randomUUID } from 'node:crypto'
import { adminClient } from '../../config/supabaseClient'
import { emitProjectEvent } from '../../realtime/socket'
import {
  acquireCacheLock,
  deleteCacheKey,
  getCacheJson,
  getCacheString,
  getCacheTtlSeconds,
  incrementCacheCounter,
  setCacheJson,
  setCacheString,
} from '../../services/cache.service'
import { env } from '../../utils/env'
import { HttpError } from '../../utils/httpError'
import { buildDefaultExpenseTemplatePayload, PLANNING_TEMPLATE_SEED_VERSION } from '../projects/expenseTemplate.registry'
import type {
  AiBudgetDepartment,
  AiBudgetJobProgress,
  AiBudgetProposalRecord,
  AiBudgetProposalSceneRef,
  AiBudgetQuotaStatus,
  AiBudgetSummaryResponse,
  BudgetRateCardItem,
} from './screenplay.types'
import { normalizeSceneNumberKey } from './screenplay.parser'
import { invalidateProjectScenesCache } from './screenplay.service'

const { ApiError, GoogleGenAI } = require('@google/genai') as typeof import('@google/genai', {
  with: { 'resolution-mode': 'import' },
})

type DbRow = Record<string, unknown>

const FULL_RUN_DAILY_LIMIT = 3
const FULL_RUN_COOLDOWN_SECONDS = 180
const SINGLE_RETRY_DAILY_LIMIT = 15
const JOB_TTL_SECONDS = 3600
const LOCK_TTL_SECONDS = 300
const BATCH_SIZE = 6

const AI_DEPARTMENTS: readonly AiBudgetDepartment[] = [
  'Locations',
  'Wardrobe',
  'Transport',
  'Cast & Extras',
  'Props & Art',
  'Equipment & Grip',
  'VFX & Stunts',
]

const AI_DEPT_TO_PLANNING_DEPT: Record<
  AiBudgetDepartment,
  { id: string; name: string; moduleKey: string }
> = {
  Locations: { id: 'locations', name: 'Locations', moduleKey: 'locations' },
  Wardrobe: { id: 'wardrobe-makeup', name: 'Wardrobe & Makeup', moduleKey: 'wardrobe' },
  Transport: { id: 'transport-logistics', name: 'Transport & Logistics', moduleKey: 'transport' },
  'Cast & Extras': { id: 'actor-juniors', name: 'Actor & Juniors', moduleKey: 'actors' },
  'Props & Art': { id: 'art-department', name: 'Art Department', moduleKey: 'art' },
  'Equipment & Grip': { id: 'camera-assets', name: 'Camera & Assets', moduleKey: 'camera' },
  'VFX & Stunts': { id: 'post-production', name: 'Post Production', moduleKey: 'post' },
}

const DEFAULT_RATE_CARD_TEMPLATES: Array<{
  department: AiBudgetDepartment
  itemKey: string
  label: string
  unitLabel: string
  inrPrice: number
  usdPrice: number
}> = [
  {
    department: 'Locations',
    itemKey: 'studio_floor_rental',
    label: 'Studio / Venue Location Rental',
    unitLabel: 'per day',
    inrPrice: 45_000,
    usdPrice: 1_200,
  },
  {
    department: 'Locations',
    itemKey: 'heritage_location_permit',
    label: 'Municipal / Police Exterior Shoot Permit',
    unitLabel: 'per day',
    inrPrice: 18_000,
    usdPrice: 450,
  },
  {
    department: 'Locations',
    itemKey: 'night_silent_generator',
    label: 'Silent Generator Van & Night Tower Lighting',
    unitLabel: 'per day',
    inrPrice: 16_500,
    usdPrice: 420,
  },
  {
    department: 'Cast & Extras',
    itemKey: 'junior_artist_day',
    label: 'Junior Artist / Background Extra',
    unitLabel: 'per day',
    inrPrice: 1_800,
    usdPrice: 160,
  },
  {
    department: 'Cast & Extras',
    itemKey: 'stunt_performer_day',
    label: 'Stunt Double / Action Artist',
    unitLabel: 'per day',
    inrPrice: 12_000,
    usdPrice: 650,
  },
  {
    department: 'Wardrobe',
    itemKey: 'period_costume_set',
    label: 'Specialty / Period Costume Set',
    unitLabel: 'per unit',
    inrPrice: 9_500,
    usdPrice: 280,
  },
  {
    department: 'Wardrobe',
    itemKey: 'wardrobe_continuity_multiples',
    label: 'Stunt / Wet-Down Costume Multiples',
    unitLabel: 'per unit',
    inrPrice: 4_500,
    usdPrice: 140,
  },
  {
    department: 'Props & Art',
    itemKey: 'hero_prop_build',
    label: 'Hero Prop / Custom Art Dressing',
    unitLabel: 'per unit',
    inrPrice: 14_000,
    usdPrice: 350,
  },
  {
    department: 'Props & Art',
    itemKey: 'practical_fx_rig',
    label: 'Practical SFX (Rain, Smoke, Pyro) Rig',
    unitLabel: 'per scene',
    inrPrice: 22_000,
    usdPrice: 600,
  },
  {
    department: 'Transport',
    itemKey: 'picture_vehicle_day',
    label: 'Picture Vehicle Rental & Handler',
    unitLabel: 'per day',
    inrPrice: 15_000,
    usdPrice: 450,
  },
  {
    department: 'Transport',
    itemKey: 'vanity_production_van',
    label: 'Vanity / Tech Support Van',
    unitLabel: 'per day',
    inrPrice: 9_000,
    usdPrice: 320,
  },
  {
    department: 'Equipment & Grip',
    itemKey: 'cinema_drone_package',
    label: 'Cinema Drone Unit & Pilot',
    unitLabel: 'per day',
    inrPrice: 32_000,
    usdPrice: 950,
  },
  {
    department: 'Equipment & Grip',
    itemKey: 'crane_jib_technocrane',
    label: 'Jimmy Jib / Technocrane & Grip Rig',
    unitLabel: 'per day',
    inrPrice: 28_000,
    usdPrice: 850,
  },
  {
    department: 'VFX & Stunts',
    itemKey: 'vfx_plate_cleanup',
    label: 'VFX Shot / Plate Cleanup & Compositing',
    unitLabel: 'per scene',
    inrPrice: 35_000,
    usdPrice: 900,
  },
  {
    department: 'VFX & Stunts',
    itemKey: 'wirework_stunt_rig',
    label: 'Stunt Wirework & Safety Harness Rig',
    unitLabel: 'per scene',
    inrPrice: 26_000,
    usdPrice: 750,
  },
]

let geminiClient: GoogleGenAIClient | null = null
function getGeminiClient() {
  if (!env.geminiApiKey) {
    throw new HttpError(503, 'Gemini AI script analysis is not configured on the server (missing GEMINI_API_KEY).')
  }
  geminiClient ??= new GoogleGenAI({ apiKey: env.geminiApiKey })
  return geminiClient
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

function normalizeDepartment(raw: unknown): AiBudgetDepartment {
  const value = String(raw ?? '').trim().toLowerCase()
  for (const dept of AI_DEPARTMENTS) {
    if (dept.toLowerCase() === value) return dept
  }
  if (value.includes('loc') || value.includes('permit')) return 'Locations'
  if (value.includes('wardrobe') || value.includes('costume')) return 'Wardrobe'
  if (value.includes('trans') || value.includes('vehic')) return 'Transport'
  if (value.includes('cast') || value.includes('extra') || value.includes('junior') || value.includes('actor')) return 'Cast & Extras'
  if (value.includes('prop') || value.includes('art') || value.includes('set')) return 'Props & Art'
  if (value.includes('vfx') || value.includes('stunt') || value.includes('cgi')) return 'VFX & Stunts'
  return 'Equipment & Grip'
}

export function computeSceneContentHash(scene: {
  slugline: string
  intExt: string
  locationName: string | null
  timeOfDay: string | null
  pageEighths: number
  characters: string[]
  body: string
}): string {
  const payload = [
    scene.slugline,
    scene.intExt,
    scene.locationName ?? '',
    scene.timeOfDay ?? '',
    String(scene.pageEighths),
    [...scene.characters].sort().join(','),
    scene.body,
  ].join('|')
  return crypto.createHash('sha256').update(payload).digest('hex')
}

/** Refreshes the Budget page strip and the AI Budget tab for everyone in the project. */
function emitBudgetProposalsChanged(projectId: string) {
  emitProjectEvent('project_updated', { projectId, data: { type: 'ai_budget_proposals_updated' } })
}

export async function countPendingBudgetProposals(projectId: string): Promise<number> {
  const { count, error } = await adminClient
    .from('ai_budget_proposals')
    .select('id', { count: 'exact', head: true })
    .eq('project_id', projectId)
    .eq('status', 'pending_review')
  if (error) throw error
  return count ?? 0
}

function lockKey(projectId: string) {
  return `ai:budget:lock:${projectId}`
}

function activeJobKey(projectId: string) {
  return `ai:budget:active-job:${projectId}`
}

function dailyRunKey(projectId: string) {
  return `ai:budget:daily:${projectId}`
}

function cooldownKey(projectId: string) {
  return `ai:budget:cooldown:${projectId}`
}

function singleRetryDailyKey(projectId: string) {
  return `ai:budget:scene-daily:${projectId}`
}

function jobKey(jobId: string) {
  return `ai:budget:job:${jobId}`
}

function formatRemainingDuration(seconds: number): string {
  if (seconds <= 60) return `${Math.max(1, seconds)}s`
  const mins = Math.ceil(seconds / 60)
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  const remMins = mins % 60
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`
}

async function getProjectFinanceMeta(projectId: string): Promise<{
  budgetCap: number
  currency: 'INR' | 'USD' | 'EUR'
}> {
  const { data, error } = await adminClient
    .from('projects')
    .select('id, budget, currency_code')
    .eq('id', projectId)
    .maybeSingle()

  if (error) throw error
  if (!data) throw new HttpError(404, 'Project not found.')

  const row = data as DbRow
  const rawCur = asString(row.currency_code)?.toUpperCase() ?? 'INR'
  const currency: 'INR' | 'USD' | 'EUR' =
    rawCur === 'USD' || rawCur === 'EUR' ? rawCur : 'INR'

  return {
    budgetCap: Math.max(0, asNumber(row.budget, 0)),
    currency,
  }
}

export async function ensureProjectRateCard(
  projectId: string,
  userId?: string | null,
): Promise<BudgetRateCardItem[]> {
  const { data: existingRows, error: fetchErr } = await adminClient
    .from('budget_rate_cards')
    .select('*')
    .eq('project_id', projectId)
    .order('department', { ascending: true })
    .order('label', { ascending: true })

  if (fetchErr) throw fetchErr

  let rows = (existingRows ?? []) as DbRow[]
  if (rows.length === 0) {
    const projectMeta = await getProjectFinanceMeta(projectId)
    const rateCurrency: 'INR' | 'USD' = projectMeta.currency === 'USD' ? 'USD' : 'INR'

    const seedRows = DEFAULT_RATE_CARD_TEMPLATES.map(tpl => ({
      project_id: projectId,
      department: tpl.department,
      item_key: tpl.itemKey,
      label: tpl.label,
      unit_label: tpl.unitLabel,
      currency: rateCurrency,
      unit_price: rateCurrency === 'USD' ? tpl.usdPrice : tpl.inrPrice,
      updated_by: userId ?? null,
    }))

    const { error: upsertErr } = await adminClient
      .from('budget_rate_cards')
      .upsert(seedRows, { onConflict: 'project_id,item_key', ignoreDuplicates: true })

    if (upsertErr) throw upsertErr

    const { data: reloaded, error: reloadErr } = await adminClient
      .from('budget_rate_cards')
      .select('*')
      .eq('project_id', projectId)
      .order('department', { ascending: true })
      .order('label', { ascending: true })

    if (reloadErr) throw reloadErr
    rows = (reloaded ?? []) as DbRow[]
  }

  return rows.map(mapRateCardRow)
}

function mapRateCardRow(row: DbRow): BudgetRateCardItem {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    department: normalizeDepartment(row.department),
    itemKey: String(row.item_key),
    label: String(row.label),
    unitLabel: String(row.unit_label),
    currency: asString(row.currency) === 'USD' ? 'USD' : 'INR',
    unitPrice: asNumber(row.unit_price, 0),
    updatedBy: asString(row.updated_by),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  }
}

export async function upsertProjectRateCard(params: {
  projectId: string
  userId: string
  items: Array<{
    department: AiBudgetDepartment
    itemKey: string
    label: string
    unitLabel: string
    currency: 'INR' | 'USD'
    unitPrice: number
  }>
}): Promise<BudgetRateCardItem[]> {
  const payload = params.items.map(item => ({
    project_id: params.projectId,
    department: item.department,
    item_key: item.itemKey,
    label: item.label,
    unit_label: item.unitLabel,
    currency: item.currency,
    unit_price: Number(item.unitPrice.toFixed(2)),
    updated_by: params.userId,
  }))

  const { error } = await adminClient
    .from('budget_rate_cards')
    .upsert(payload, { onConflict: 'project_id,item_key' })

  if (error) throw error

  await adminClient.from('script_audit_logs').insert({
    project_id: params.projectId,
    user_id: params.userId,
    action: 'rate_card_updated',
    metadata: { itemCount: payload.length },
  })

  return ensureProjectRateCard(params.projectId, params.userId)
}

export async function getAiBudgetQuota(projectId: string): Promise<AiBudgetQuotaStatus> {
  const [dailyRaw, cooldownTtl, retryRaw, activeJobId] = await Promise.all([
    getCacheString(dailyRunKey(projectId)),
    getCacheTtlSeconds(cooldownKey(projectId)),
    getCacheString(singleRetryDailyKey(projectId)),
    getCacheString(activeJobKey(projectId)),
  ])

  const fullRunsUsed = Math.max(0, Number(dailyRaw ?? 0) || 0)
  const singleRetriesUsed = Math.max(0, Number(retryRaw ?? 0) || 0)

  let verifiedActiveJobId: string | null = null
  if (activeJobId) {
    const job = await getCacheJson<AiBudgetJobProgress>(jobKey(activeJobId))
    if (job && job.status === 'running') {
      verifiedActiveJobId = activeJobId
    }
  }

  return {
    fullRunsUsed,
    fullRunsLimit: FULL_RUN_DAILY_LIMIT,
    fullRunsRemaining: Math.max(0, FULL_RUN_DAILY_LIMIT - fullRunsUsed),
    cooldownRemainingSeconds: Math.max(0, cooldownTtl),
    singleRetriesUsed,
    singleRetriesLimit: SINGLE_RETRY_DAILY_LIMIT,
    singleRetriesRemaining: Math.max(0, SINGLE_RETRY_DAILY_LIMIT - singleRetriesUsed),
    activeJobId: verifiedActiveJobId,
  }
}

export async function getAiBudgetJobStatus(
  projectId: string,
  jobId: string,
): Promise<AiBudgetJobProgress> {
  const job = await getCacheJson<AiBudgetJobProgress>(jobKey(jobId))
  if (!job || job.projectId !== projectId) {
    throw new HttpError(404, 'AI breakdown job not found or expired.')
  }
  return job
}

function computePlanningBudgetTotal(sections: DbRow[]): number {
  let total = 0
  for (const section of sections) {
    const sectionType = String(section.section_type ?? '')
    const payload = asObject(section.payload)

    if (sectionType === 'expense_planning') {
      const departments = Array.isArray(payload.departments) ? payload.departments : []
      for (const dept of departments) {
        const items = Array.isArray(asObject(dept).items) ? (asObject(dept).items as DbRow[]) : []
        for (const item of items) {
          const qty = asNumber(item.qty, 0)
          const rate = asNumber(item.rate, 0)
          const days = Math.max(1, asNumber(item.numberOfDays, 1))
          const buffer = asNumber(item.bufferPercent, 0)
          total += qty * rate * days * (1 + buffer / 100)
        }
      }
    } else if (sectionType === 'crew_planning') {
      const departments = Array.isArray(payload.departments) ? payload.departments : []
      for (const dept of departments) {
        const roles = Array.isArray(asObject(dept).roles) ? (asObject(dept).roles as DbRow[]) : []
        for (const role of roles) {
          const count = asNumber(role.estimatedCount, 0)
          const rate = asNumber(role.dailyRate, 0)
          const days = asNumber(role.estimatedDays, 0)
          total += count * rate * days
        }
      }
    } else if (sectionType === 'cast_planning') {
      const rows = Array.isArray(payload.rows) ? payload.rows : []
      for (const row of rows) {
        const count = asNumber(asObject(row).estimatedCount, 0)
        const rate = asNumber(asObject(row).estimatedRate, 0)
        const days = asNumber(asObject(row).estimatedDays, 0)
        total += count * rate * days
      }
    }
  }
  return Number(total.toFixed(2))
}

export async function listAiBudgetProposals(projectId: string): Promise<AiBudgetSummaryResponse> {
  const [projectMeta, proposalsRes, scenesRes, planningRes, quota] = await Promise.all([
    getProjectFinanceMeta(projectId),
    adminClient
      .from('ai_budget_proposals')
      .select('*')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false }),
    adminClient
      .from('script_scenes')
      .select(
        'id, scene_number, slugline, int_ext, location_name, time_of_day, characters, page_eighths, encrypted_body, content_hash, last_ai_analyzed_at, status',
      )
      .eq('project_id', projectId)
      .neq('status', 'omitted')
      .order('sort_order', { ascending: true }),
    adminClient
      .from('project_planning_sections')
      .select('section_type, payload')
      .eq('project_id', projectId)
      .in('section_type', ['expense_planning', 'crew_planning', 'cast_planning']),
    getAiBudgetQuota(projectId),
  ])

  if (proposalsRes.error) throw proposalsRes.error
  if (scenesRes.error) throw scenesRes.error

  const activeScenes = (scenesRes.data ?? []) as DbRow[]
  const sceneRefMap = new Map<string, AiBudgetProposalSceneRef>()
  let deltaScenesPendingCount = 0

  for (const row of activeScenes) {
    const id = String(row.id)
    sceneRefMap.set(id, {
      id,
      sceneNumber: asString(row.scene_number) ?? '1',
      slugline: asString(row.slugline) ?? 'UNKNOWN SCENE',
    })
    const hash = computeSceneContentHash({
      slugline: asString(row.slugline) ?? '',
      intExt: asString(row.int_ext) ?? 'UNKNOWN',
      locationName: asString(row.location_name),
      timeOfDay: asString(row.time_of_day),
      pageEighths: Math.max(1, asNumber(row.page_eighths, 1)),
      characters: Array.isArray(row.characters) ? row.characters.map(String) : [],
      body: String(row.encrypted_body ?? ''),
    })
    if (!row.last_ai_analyzed_at || asString(row.content_hash) !== hash) {
      deltaScenesPendingCount += 1
    }
  }

  const proposals: AiBudgetProposalRecord[] = ((proposalsRes.data ?? []) as DbRow[]).map(row => {
    const sceneIds = Array.isArray(row.scene_ids)
      ? row.scene_ids.map(String).filter(Boolean)
      : []
    const qty = asNumber(row.quantity, 1)
    const unitPrice = asNumber(row.unit_price, 0)
    return {
      id: String(row.id),
      projectId: String(row.project_id),
      scriptId: asString(row.script_id),
      sceneIds,
      scenes: sceneIds
        .map(sid => sceneRefMap.get(sid))
        .filter((item): item is AiBudgetProposalSceneRef => Boolean(item)),
      department: normalizeDepartment(row.department),
      itemName: String(row.item_name),
      quantity: qty,
      unitLabel: String(row.unit_label ?? 'per unit'),
      unitPrice,
      estimatedTotal: row.estimated_total != null ? asNumber(row.estimated_total, qty * unitPrice) : Number((qty * unitPrice).toFixed(2)),
      currency: (asString(row.currency) ?? projectMeta.currency) as 'INR' | 'USD' | 'EUR',
      aiReasoning: asString(row.ai_reasoning),
      sourceHash: asString(row.source_hash),
      status: (asString(row.status) ?? 'pending_review') as AiBudgetProposalRecord['status'],
      approvedBudgetItemId: asString(row.approved_budget_item_id),
      reviewedBy: asString(row.reviewed_by),
      reviewedAt: asString(row.reviewed_at),
      createdAt: String(row.created_at),
    }
  })

  const currentLiveBudget = computePlanningBudgetTotal((planningRes.data ?? []) as DbRow[])
  const pendingAdditionsTotal = Number(
    proposals
      .filter(p => p.status === 'pending_review')
      .reduce((sum, p) => sum + p.estimatedTotal, 0)
      .toFixed(2),
  )
  const projectedTotal = Number((currentLiveBudget + pendingAdditionsTotal).toFixed(2))
  const overBudgetBy =
    projectMeta.budgetCap > 0 && projectedTotal > projectMeta.budgetCap
      ? Number((projectedTotal - projectMeta.budgetCap).toFixed(2))
      : 0

  return {
    proposals,
    budgetSummary: {
      budgetCap: projectMeta.budgetCap,
      currency: projectMeta.currency,
      currentLiveBudget,
      pendingAdditionsTotal,
      projectedTotal,
      overBudgetBy,
      deltaScenesPendingCount,
      totalActiveScenesCount: activeScenes.length,
    },
    quota,
  }
}

interface GeminiExtractedResource {
  sceneId: string
  department: AiBudgetDepartment
  itemName: string
  quantity: number
  unitLabel: string
  rateCardItemKey?: string | null
  fallbackUnitPrice: number
  aiReasoning: string
}

async function callGeminiBatchExtraction(params: {
  currency: 'INR' | 'USD' | 'EUR'
  rateCard: BudgetRateCardItem[]
  scenes: Array<{
    id: string
    sceneNumber: string
    slugline: string
    intExt: string
    locationName: string | null
    timeOfDay: string | null
    pageEighths: number
    characters: string[]
    body: string
  }>
}): Promise<GeminiExtractedResource[]> {
  const client = getGeminiClient()

  const rateCardPrompt = params.rateCard
    .map(r => `- ${r.itemKey} | ${r.department} | ${r.label} | ${r.unitLabel} | ${r.currency} ${r.unitPrice}`)
    .join('\n')

  const scenesPrompt = params.scenes
    .map(scene => {
      const snippet = scene.body.slice(0, 3500).trim()
      return [
        `SCENE_ID: ${scene.id}`,
        `SCENE_NUMBER: ${scene.sceneNumber}`,
        `SLUGLINE: ${scene.slugline}`,
        `INT_EXT: ${scene.intExt} | TIME: ${scene.timeOfDay ?? 'UNSPECIFIED'} | PAGE_EIGHTHS: ${scene.pageEighths}`,
        `CAST: ${scene.characters.join(', ') || 'None specified'}`,
        `BODY:\n${snippet || '(No dialogue/action logged yet)'}`,
      ].join('\n')
    })
    .join('\n\n---\n\n')

  const systemInstruction = `You are a veteran Line Producer and UPM breaking down film screenplay scenes into realistic budget line items in ${params.currency}.
Extract only concrete, actionable production requirements explicitly triggered by the scene slugline or action lines:
- Locations: venue rental days based on page_eighths (8 eighths = 1 page; heavy scenes >= 12 eighths often need multiple days), municipal/police permits for public street EXT scenes, silent generator vans & tower lights for EXT NIGHT scenes.
- Cast & Extras: background crowd / junior artists counts mentioned in action lines, stunt performers.
- Wardrobe: period costumes, specialty outfits, stunt/wet-down multiples.
- Props & Art: hero props, practical SFX (rain, smoke, glass break, blood, fire).
- Transport: picture vehicles (vintage cars, police cruisers, bikes), chase/tech vehicles.
- Equipment & Grip: cranes, technocranes, drones, underwater housings when explicitly needed.
- VFX & Stunts: CGI/VFX cleanup shots, wirework rigs, explosion/wire stunts.

Use the project's Rate Card keys whenever an item matches one of these Rate Card keys:
${rateCardPrompt}

Keep each aiReasoning concise (one clear sentence citing why the scene requires it). Do NOT invent generic filler items.`

  let lastError: unknown = null
  for (const model of env.geminiModels) {
    try {
      const response = await client.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: scenesPrompt }] }],
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'object',
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    sceneId: { type: 'string' },
                    department: {
                      type: 'string',
                      enum: [...AI_DEPARTMENTS],
                    },
                    itemName: { type: 'string' },
                    quantity: { type: 'number' },
                    unitLabel: { type: 'string' },
                    rateCardItemKey: { type: 'string' },
                    fallbackUnitPrice: { type: 'number' },
                    aiReasoning: { type: 'string' },
                  },
                  required: [
                    'sceneId',
                    'department',
                    'itemName',
                    'quantity',
                    'unitLabel',
                    'fallbackUnitPrice',
                    'aiReasoning',
                  ],
                },
              },
            },
            required: ['items'],
          },
          httpOptions: { timeout: 35_000, retryOptions: { attempts: 1 } },
        },
      })

      const rawText = (response.text ?? '').trim()
      // An empty answer is a failure, not "nothing to budget": otherwise the scenes would count as analyzed.
      if (!rawText) throw new Error(`Empty response from ${model}.`)

      const parsed = JSON.parse(rawText) as { items?: unknown[] }
      const rawItems = Array.isArray(parsed?.items) ? parsed.items : []

      return rawItems
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map(item => ({
          sceneId: String(item.sceneId ?? '').trim(),
          department: normalizeDepartment(item.department),
          itemName: String(item.itemName ?? '').trim().slice(0, 180),
          quantity: Math.max(1, Number(item.quantity ?? 1) || 1),
          unitLabel: String(item.unitLabel ?? 'per unit').trim().slice(0, 40) || 'per unit',
          rateCardItemKey: item.rateCardItemKey ? String(item.rateCardItemKey).trim() : null,
          fallbackUnitPrice: Math.max(0, Number(item.fallbackUnitPrice ?? 0) || 0),
          aiReasoning: String(item.aiReasoning ?? '').trim().slice(0, 320),
        }))
        .filter(item => item.itemName.length > 0 && item.sceneId.length > 0)
    } catch (error) {
      lastError = error
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        throw new HttpError(503, 'Gemini API key was rejected on the server.')
      }
      // Continue trying fallback Gemini models
    }
  }

  if (lastError instanceof HttpError) throw lastError
  throw new HttpError(502, 'Gemini AI service is temporarily unavailable. Please try again shortly.')
}

async function processScenesAiBudgetJob(params: {
  jobId: string
  projectId: string
  scriptId: string | null
  userId: string
  mode: 'delta' | 'single_scene'
  scenesToAnalyze: Array<{
    id: string
    sceneNumber: string
    slugline: string
    intExt: string
    locationName: string | null
    timeOfDay: string | null
    pageEighths: number
    characters: string[]
    body: string
    contentHash: string
  }>
  skippedUnchangedCount: number
}) {
  const { jobId, projectId, scriptId, userId, mode, scenesToAnalyze, skippedUnchangedCount } = params

  const saveProgress = async (patch: Partial<AiBudgetJobProgress>) => {
    const current = await getCacheJson<AiBudgetJobProgress>(jobKey(jobId))
    if (!current) return
    await setCacheJson(jobKey(jobId), { ...current, ...patch }, JOB_TTL_SECONDS)
  }

  // Deleting or merging a script drops the lock. Stop then, so no proposals appear for scenes that are gone,
  // and renew it otherwise: a long script takes longer than one lock lifetime.
  const holdLock = async () => {
    if ((await getCacheString(lockKey(projectId))) !== jobId) {
      throw new HttpError(409, 'The script changed while the AI was reading it. Run the breakdown again to use the latest scenes.')
    }
    await Promise.all([
      setCacheString(lockKey(projectId), jobId, LOCK_TTL_SECONDS),
      setCacheString(activeJobKey(projectId), jobId, LOCK_TTL_SECONDS),
    ])
  }

  try {
    const [projectMeta, rateCard] = await Promise.all([
      getProjectFinanceMeta(projectId),
      ensureProjectRateCard(projectId, userId),
    ])

    const rateByKey = new Map(rateCard.map(item => [item.itemKey.toLowerCase(), item]))
    const aggregated = new Map<
      string,
      {
        department: AiBudgetDepartment
        itemName: string
        quantity: number
        unitLabel: string
        unitPrice: number
        sceneIds: Set<string>
        reasonings: string[]
        hashes: string[]
      }
    >()

    const validSceneIds = new Set(scenesToAnalyze.map(s => s.id))
    const hashBySceneId = new Map(scenesToAnalyze.map(s => [s.id, s.contentHash]))

    for (let offset = 0; offset < scenesToAnalyze.length; offset += BATCH_SIZE) {
      const batch = scenesToAnalyze.slice(offset, offset + BATCH_SIZE)
      await holdLock()
      const extracted = await callGeminiBatchExtraction({
        currency: projectMeta.currency,
        rateCard,
        scenes: batch,
      })

      for (const item of extracted) {
        // Models sometimes answer with the scene number instead of the id.
        const targetSceneId = validSceneIds.has(item.sceneId)
          ? item.sceneId
          : batch.find(s => normalizeSceneNumberKey(s.sceneNumber) === normalizeSceneNumberKey(item.sceneId))?.id
        if (!targetSceneId) continue

        const matchedRate = item.rateCardItemKey
          ? rateByKey.get(item.rateCardItemKey.toLowerCase())
          : rateCard.find(
              rc =>
                rc.department === item.department
                && rc.label.toLowerCase().includes(item.itemName.toLowerCase().slice(0, 14)),
            )

        const unitPrice = matchedRate ? matchedRate.unitPrice : item.fallbackUnitPrice
        const unitLabel = matchedRate ? matchedRate.unitLabel : item.unitLabel
        const dedupKey = `${item.department}::${item.itemName.toLowerCase()}`
        const existing = aggregated.get(dedupKey)
        const sceneHash = hashBySceneId.get(targetSceneId) ?? ''

        if (existing) {
          existing.quantity = Number((existing.quantity + item.quantity).toFixed(2))
          existing.sceneIds.add(targetSceneId)
          if (item.aiReasoning && existing.reasonings.length < 2) {
            existing.reasonings.push(item.aiReasoning)
          }
          if (sceneHash) existing.hashes.push(sceneHash)
        } else {
          aggregated.set(dedupKey, {
            department: item.department,
            itemName: item.itemName,
            quantity: Number(item.quantity.toFixed(2)),
            unitLabel,
            unitPrice: Number(unitPrice.toFixed(2)),
            sceneIds: new Set([targetSceneId]),
            reasonings: item.aiReasoning ? [item.aiReasoning] : [],
            hashes: sceneHash ? [sceneHash] : [],
          })
        }
      }

      await saveProgress({
        processedScenes: Math.min(scenesToAnalyze.length, offset + batch.length),
      })
    }

    await holdLock()

    // Load existing pending proposals to avoid creating duplicates across incremental delta runs
    const { data: existingPendingRows } = await adminClient
      .from('ai_budget_proposals')
      .select('id, department, item_name, scene_ids, quantity')
      .eq('project_id', projectId)
      .eq('status', 'pending_review')

    const existingPendingMap = new Map<string, DbRow>()
    for (const row of (existingPendingRows ?? []) as DbRow[]) {
      const k = `${String(row.department)}::${String(row.item_name ?? '').toLowerCase()}`
      existingPendingMap.set(k, row)
    }

    let createdOrUpdatedCount = 0
    const inserts: Array<Record<string, unknown>> = []

    for (const [dedupKey, agg] of aggregated.entries()) {
      const sceneIds = Array.from(agg.sceneIds)
      const sourceHash = crypto
        .createHash('sha256')
        .update([...agg.hashes].sort().join('|'))
        .digest('hex')
      const reasoning = agg.reasonings[0] ?? 'Identified in screenplay breakdown.'
      const existing = existingPendingMap.get(dedupKey)

      if (existing) {
        const mergedSceneIds = Array.from(
          new Set([
            ...(Array.isArray(existing.scene_ids) ? existing.scene_ids.map(String) : []),
            ...sceneIds,
          ]),
        )
        await adminClient
          .from('ai_budget_proposals')
          .update({
            scene_ids: mergedSceneIds,
            quantity: Math.max(asNumber(existing.quantity, 1), agg.quantity),
            unit_price: agg.unitPrice,
            ai_reasoning: reasoning,
            source_hash: sourceHash,
          })
          .eq('id', String(existing.id))
          .eq('project_id', projectId)
        createdOrUpdatedCount += 1
      } else {
        inserts.push({
          project_id: projectId,
          script_id: scriptId,
          scene_ids: sceneIds,
          department: agg.department,
          item_name: agg.itemName,
          quantity: agg.quantity,
          unit_label: agg.unitLabel,
          unit_price: agg.unitPrice,
          currency: projectMeta.currency,
          ai_reasoning: reasoning,
          source_hash: sourceHash,
          status: 'pending_review',
        })
      }
    }

    if (inserts.length > 0) {
      const { error: insertErr } = await adminClient
        .from('ai_budget_proposals')
        .insert(inserts)
      if (insertErr) throw insertErr
      createdOrUpdatedCount += inserts.length
    }

    const nowIso = new Date().toISOString()
    await Promise.all(
      scenesToAnalyze.map(scene =>
        adminClient
          .from('script_scenes')
          .update({
            content_hash: scene.contentHash,
            last_ai_analyzed_at: nowIso,
          })
          .eq('id', scene.id)
          .eq('project_id', projectId),
      ),
    )

    await Promise.all([
      invalidateProjectScenesCache(projectId),
      adminClient.from('script_audit_logs').insert({
        project_id: projectId,
        user_id: userId,
        action: mode === 'single_scene' ? 'ai_budget_scene_retried' : 'ai_budget_run_completed',
        metadata: {
          jobId,
          analyzedScenes: scenesToAnalyze.length,
          proposalsCount: createdOrUpdatedCount,
        },
      }),
    ])

    await saveProgress({
      status: 'completed',
      processedScenes: scenesToAnalyze.length,
      newProposalsCount: createdOrUpdatedCount,
      skippedUnchangedCount,
      finishedAt: nowIso,
    })
    emitBudgetProposalsChanged(projectId)
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'AI budget analysis could not be completed.'
    await saveProgress({
      status: 'failed',
      error: message,
      finishedAt: new Date().toISOString(),
    })
  } finally {
    // Only release our own lock: another run may have started after this one was stopped.
    if ((await getCacheString(lockKey(projectId))) === jobId) {
      await Promise.all([
        deleteCacheKey(lockKey(projectId)),
        deleteCacheKey(activeJobKey(projectId)),
      ])
    }
  }
}

export async function startAiBudgetRun(params: {
  projectId: string
  userId: string
}) {
  const { projectId, userId } = params

  // Fail fast before consuming quota if Gemini is unconfigured
  getGeminiClient()

  const existingActiveId = await getCacheString(activeJobKey(projectId))
  if (existingActiveId) {
    const existingJob = await getCacheJson<AiBudgetJobProgress>(jobKey(existingActiveId))
    if (existingJob && existingJob.status === 'running') {
      return {
        alreadyUpToDate: false,
        alreadyRunning: true,
        job: existingJob,
        message: 'An AI budget analysis is already running for this project.',
        quota: await getAiBudgetQuota(projectId),
      }
    }
  }

  const quota = await getAiBudgetQuota(projectId)
  if (quota.cooldownRemainingSeconds > 0) {
    throw new HttpError(
      429,
      `AI breakdown cooldown active. Please wait ${formatRemainingDuration(quota.cooldownRemainingSeconds)} before running another full scan.`,
    )
  }
  if (quota.fullRunsRemaining <= 0) {
    throw new HttpError(
      429,
      `Daily full-script AI limit reached (${quota.fullRunsLimit}/${quota.fullRunsLimit}). You can still edit items manually or run single-scene retries.`,
    )
  }

  const [scenesRes, activeScriptRes] = await Promise.all([
    adminClient
      .from('script_scenes')
      .select(
        'id, scene_number, slugline, int_ext, location_name, time_of_day, characters, page_eighths, encrypted_body, content_hash, last_ai_analyzed_at, status',
      )
      .eq('project_id', projectId)
      .neq('status', 'omitted')
      .order('sort_order', { ascending: true }),
    adminClient
      .from('scripts')
      .select('id')
      .eq('project_id', projectId)
      .eq('is_active', true)
      .maybeSingle(),
  ])

  if (scenesRes.error) throw scenesRes.error
  const allScenes = (scenesRes.data ?? []) as DbRow[]
  if (allScenes.length === 0) {
    throw new HttpError(400, 'Upload a screenplay or add at least one active scene before running AI budget analysis.')
  }

  const changedScenes: Array<{
    id: string
    sceneNumber: string
    slugline: string
    intExt: string
    locationName: string | null
    timeOfDay: string | null
    pageEighths: number
    characters: string[]
    body: string
    contentHash: string
  }> = []

  for (const row of allScenes) {
    const scenePayload = {
      id: String(row.id),
      sceneNumber: asString(row.scene_number) ?? '1',
      slugline: asString(row.slugline) ?? 'UNKNOWN SCENE',
      intExt: asString(row.int_ext) ?? 'UNKNOWN',
      locationName: asString(row.location_name),
      timeOfDay: asString(row.time_of_day),
      pageEighths: Math.max(1, asNumber(row.page_eighths, 1)),
      characters: Array.isArray(row.characters) ? row.characters.map(String) : [],
      body: String(row.encrypted_body ?? ''),
    }
    const contentHash = computeSceneContentHash(scenePayload)
    if (!row.last_ai_analyzed_at || asString(row.content_hash) !== contentHash) {
      changedScenes.push({ ...scenePayload, contentHash })
    }
  }

  if (changedScenes.length === 0) {
    return {
      alreadyUpToDate: true,
      alreadyRunning: false,
      job: null,
      message: 'All scenes are already up to date with the latest AI breakdown. You can edit any item inline or re-analyze a single scene if needed.',
      quota,
    }
  }

  const jobId = randomUUID()
  const acquired = await acquireCacheLock(lockKey(projectId), jobId, LOCK_TTL_SECONDS)
  if (!acquired) {
    const activeId = await getCacheString(activeJobKey(projectId))
    const activeJob = activeId ? await getCacheJson<AiBudgetJobProgress>(jobKey(activeId)) : null
    if (activeJob) {
      return {
        alreadyUpToDate: false,
        alreadyRunning: true,
        job: activeJob,
        message: 'An AI budget analysis is already running for this project.',
        quota,
      }
    }
    throw new HttpError(409, 'Another AI budget analysis is currently in progress. Please wait a moment.')
  }

  await Promise.all([
    incrementCacheCounter(dailyRunKey(projectId), 86_400),
    setCacheString(cooldownKey(projectId), jobId, FULL_RUN_COOLDOWN_SECONDS),
    setCacheString(activeJobKey(projectId), jobId, LOCK_TTL_SECONDS),
  ])

  const initialJob: AiBudgetJobProgress = {
    jobId,
    projectId,
    status: 'running',
    mode: 'delta',
    processedScenes: 0,
    totalScenes: changedScenes.length,
    newProposalsCount: 0,
    skippedUnchangedCount: allScenes.length - changedScenes.length,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  }
  await setCacheJson(jobKey(jobId), initialJob, JOB_TTL_SECONDS)

  void processScenesAiBudgetJob({
    jobId,
    projectId,
    scriptId: activeScriptRes.data?.id ? String(activeScriptRes.data.id) : null,
    userId,
    mode: 'delta',
    scenesToAnalyze: changedScenes,
    skippedUnchangedCount: allScenes.length - changedScenes.length,
  })

  return {
    alreadyUpToDate: false,
    alreadyRunning: false,
    job: initialJob,
    message: `Analyzing ${changedScenes.length} scene${changedScenes.length === 1 ? '' : 's'} with Gemini...`,
    quota: await getAiBudgetQuota(projectId),
  }
}

export async function retrySingleSceneAiBudget(params: {
  projectId: string
  sceneId: string
  userId: string
}) {
  const { projectId, sceneId, userId } = params
  getGeminiClient()

  const quota = await getAiBudgetQuota(projectId)
  if (quota.singleRetriesRemaining <= 0) {
    throw new HttpError(
      429,
      `Daily single-scene AI retry limit reached (${quota.singleRetriesLimit}/${quota.singleRetriesLimit}). You can still edit budget proposals manually.`,
    )
  }

  const [sceneRes, activeScriptRes] = await Promise.all([
    adminClient
      .from('script_scenes')
      .select(
        'id, scene_number, slugline, int_ext, location_name, time_of_day, characters, page_eighths, encrypted_body, status',
      )
      .eq('project_id', projectId)
      .eq('id', sceneId)
      .maybeSingle(),
    adminClient
      .from('scripts')
      .select('id')
      .eq('project_id', projectId)
      .eq('is_active', true)
      .maybeSingle(),
  ])

  if (sceneRes.error) throw sceneRes.error
  if (!sceneRes.data) throw new HttpError(404, 'Scene not found.')

  const row = sceneRes.data as DbRow
  const scenePayload = {
    id: String(row.id),
    sceneNumber: asString(row.scene_number) ?? '1',
    slugline: asString(row.slugline) ?? 'UNKNOWN SCENE',
    intExt: asString(row.int_ext) ?? 'UNKNOWN',
    locationName: asString(row.location_name),
    timeOfDay: asString(row.time_of_day),
    pageEighths: Math.max(1, asNumber(row.page_eighths, 1)),
    characters: Array.isArray(row.characters) ? row.characters.map(String) : [],
    body: String(row.encrypted_body ?? ''),
  }
  const contentHash = computeSceneContentHash(scenePayload)
  const jobId = randomUUID()

  const acquired = await acquireCacheLock(lockKey(projectId), jobId, LOCK_TTL_SECONDS)
  if (!acquired) {
    throw new HttpError(409, 'An AI breakdown job is currently running. Please wait until it completes.')
  }

  await Promise.all([
    incrementCacheCounter(singleRetryDailyKey(projectId), 86_400),
    setCacheString(activeJobKey(projectId), jobId, LOCK_TTL_SECONDS),
  ])

  const initialJob: AiBudgetJobProgress = {
    jobId,
    projectId,
    status: 'running',
    mode: 'single_scene',
    processedScenes: 0,
    totalScenes: 1,
    newProposalsCount: 0,
    skippedUnchangedCount: 0,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  }
  await setCacheJson(jobKey(jobId), initialJob, JOB_TTL_SECONDS)

  void processScenesAiBudgetJob({
    jobId,
    projectId,
    scriptId: activeScriptRes.data?.id ? String(activeScriptRes.data.id) : null,
    userId,
    mode: 'single_scene',
    scenesToAnalyze: [{ ...scenePayload, contentHash }],
    skippedUnchangedCount: 0,
  })

  return {
    job: initialJob,
    quota: await getAiBudgetQuota(projectId),
  }
}

export async function createManualBudgetProposal(params: {
  projectId: string
  userId: string
  input: {
    department: AiBudgetDepartment
    itemName: string
    quantity: number
    unitLabel: string
    unitPrice: number
    sceneIds: string[]
    aiReasoning?: string | null
  }
}) {
  const projectMeta = await getProjectFinanceMeta(params.projectId)
  const { data: inserted, error } = await adminClient
    .from('ai_budget_proposals')
    .insert({
      project_id: params.projectId,
      scene_ids: params.input.sceneIds,
      department: params.input.department,
      item_name: params.input.itemName,
      quantity: Number(params.input.quantity.toFixed(2)),
      unit_label: params.input.unitLabel,
      unit_price: Number(params.input.unitPrice.toFixed(2)),
      currency: projectMeta.currency,
      ai_reasoning: params.input.aiReasoning ?? 'Added manually during production breakdown review.',
      status: 'pending_review',
    })
    .select('id')
    .single()

  if (error) throw error
  emitBudgetProposalsChanged(params.projectId)

  const summary = await listAiBudgetProposals(params.projectId)
  return summary.proposals.find(p => p.id === String(inserted.id)) ?? summary.proposals[0]
}

export async function updateAiBudgetProposal(params: {
  projectId: string
  proposalId: string
  userId: string
  input: {
    department?: AiBudgetDepartment
    itemName?: string
    quantity?: number
    unitLabel?: string
    unitPrice?: number
    sceneIds?: string[]
  }
}) {
  const { data: existing, error: fetchErr } = await adminClient
    .from('ai_budget_proposals')
    .select('id, status')
    .eq('project_id', params.projectId)
    .eq('id', params.proposalId)
    .maybeSingle()

  if (fetchErr) throw fetchErr
  if (!existing) throw new HttpError(404, 'Budget proposal not found.')
  if (String(existing.status) === 'approved') {
    throw new HttpError(409, 'Approved items are already synced into the live budget.')
  }

  const updatePayload: Record<string, unknown> = {}
  if (params.input.department !== undefined) updatePayload.department = params.input.department
  if (params.input.itemName !== undefined) updatePayload.item_name = params.input.itemName
  if (params.input.quantity !== undefined) updatePayload.quantity = Number(params.input.quantity.toFixed(2))
  if (params.input.unitLabel !== undefined) updatePayload.unit_label = params.input.unitLabel
  if (params.input.unitPrice !== undefined) updatePayload.unit_price = Number(params.input.unitPrice.toFixed(2))
  if (params.input.sceneIds !== undefined) updatePayload.scene_ids = params.input.sceneIds

  if (Object.keys(updatePayload).length > 0) {
    const { error } = await adminClient
      .from('ai_budget_proposals')
      .update(updatePayload)
      .eq('project_id', params.projectId)
      .eq('id', params.proposalId)

    if (error) throw error
    emitBudgetProposalsChanged(params.projectId)
  }

  const summary = await listAiBudgetProposals(params.projectId)
  return summary.proposals.find(p => p.id === params.proposalId) ?? null
}

export async function approveBudgetProposals(params: {
  projectId: string
  userId: string
  proposalIds: string[]
}) {
  const { data: proposalRows, error: fetchErr } = await adminClient
    .from('ai_budget_proposals')
    .select('*')
    .eq('project_id', params.projectId)
    .in('id', params.proposalIds)
    .eq('status', 'pending_review')

  if (fetchErr) throw fetchErr
  const rows = (proposalRows ?? []) as DbRow[]
  if (rows.length === 0) {
    throw new HttpError(400, 'No pending proposals selected to approve.')
  }

  // Load scene display labels & current expense_planning section
  const allSceneIds = Array.from(
    new Set(rows.flatMap(r => (Array.isArray(r.scene_ids) ? r.scene_ids.map(String) : []))),
  )

  const [scenesRes, planningRes] = await Promise.all([
    allSceneIds.length > 0
      ? adminClient
          .from('script_scenes')
          .select('id, scene_number, slugline')
          .eq('project_id', params.projectId)
          .in('id', allSceneIds)
      : Promise.resolve({ data: [], error: null }),
    adminClient
      .from('project_planning_sections')
      .select('payload, is_completed, is_skipped')
      .eq('project_id', params.projectId)
      .eq('section_type', 'expense_planning')
      .maybeSingle(),
  ])

  const sceneLabelById = new Map<string, string>()
  for (const s of (scenesRes.data ?? []) as DbRow[]) {
    const num = asString(s.scene_number) ?? ''
    const code = /^\d/.test(num) ? `SC ${num.padStart(2, '0')}` : `SC ${num}`
    sceneLabelById.set(String(s.id), code)
  }

  const basePayload =
    planningRes.data?.payload && typeof planningRes.data.payload === 'object'
      ? (planningRes.data.payload as { templateSeedVersion?: number; departments?: Array<Record<string, unknown>> })
      : buildDefaultExpenseTemplatePayload()

  const departments: Array<Record<string, unknown>> = Array.isArray(basePayload.departments)
    ? [...basePayload.departments]
    : [...(buildDefaultExpenseTemplatePayload().departments as unknown as Array<Record<string, unknown>>)]

  const nowIso = new Date().toISOString()
  const approvalUpdates: Array<{ proposalId: string; budgetItemId: string }> = []

  for (const proposal of rows) {
    const aiDept = normalizeDepartment(proposal.department)
    const targetDeptMeta = AI_DEPT_TO_PLANNING_DEPT[aiDept]
    let targetDept = departments.find(d => String(d.id ?? '') === targetDeptMeta.id)

    if (!targetDept) {
      targetDept = {
        id: targetDeptMeta.id,
        name: targetDeptMeta.name,
        moduleKey: targetDeptMeta.moduleKey,
        isCustom: false,
        sortOrder: departments.length,
        items: [],
      }
      departments.push(targetDept)
    }

    const items = Array.isArray(targetDept.items)
      ? [...(targetDept.items as Array<Record<string, unknown>>)]
      : []

    const sceneIds = Array.isArray(proposal.scene_ids)
      ? proposal.scene_ids.map(String).filter(Boolean)
      : []
    const sceneLabels = sceneIds
      .map(id => sceneLabelById.get(id))
      .filter((lbl): lbl is string => Boolean(lbl))

    const budgetItemId = randomUUID()
    items.push({
      id: budgetItemId,
      item: String(proposal.item_name),
      qty: asNumber(proposal.quantity, 1),
      unit: String(proposal.unit_label ?? 'Nos'),
      rate: asNumber(proposal.unit_price, 0),
      numberOfDays: 1,
      bufferPercent: 0,
      sceneId: sceneIds[0] ?? null,
      sceneIds,
      sceneLabel: sceneLabels.join(', ') || null,
      notes: asString(proposal.ai_reasoning) ?? 'Approved from AI Script Breakdown',
      sortOrder: items.length,
      isPlanned: true,
    })

    targetDept.items = items
    approvalUpdates.push({ proposalId: String(proposal.id), budgetItemId })
  }

  const nextPayload = {
    templateSeedVersion:
      (basePayload as { templateSeedVersion?: number }).templateSeedVersion ??
      PLANNING_TEMPLATE_SEED_VERSION,
    departments,
  }

  const { error: planningSaveErr } = await adminClient
    .from('project_planning_sections')
    .upsert(
      {
        project_id: params.projectId,
        section_type: 'expense_planning',
        payload: nextPayload,
        is_completed: Boolean(planningRes.data?.is_completed),
        is_skipped: Boolean(planningRes.data?.is_skipped),
        updated_by: params.userId,
      },
      { onConflict: 'project_id,section_type' },
    )

  if (planningSaveErr) throw planningSaveErr

  await Promise.all(
    approvalUpdates.map(({ proposalId, budgetItemId }) =>
      adminClient
        .from('ai_budget_proposals')
        .update({
          status: 'approved',
          approved_budget_item_id: budgetItemId,
          reviewed_by: params.userId,
          reviewed_at: nowIso,
        })
        .eq('id', proposalId)
        .eq('project_id', params.projectId),
    ),
  )

  await Promise.all([
    invalidateProjectScenesCache(params.projectId),
    adminClient.from('script_audit_logs').insert({
      project_id: params.projectId,
      user_id: params.userId,
      action: 'ai_budget_proposals_approved',
      metadata: {
        count: approvalUpdates.length,
        proposalIds: approvalUpdates.map(u => u.proposalId),
      },
    }),
  ])

  emitProjectEvent('project_updated', {
    projectId: params.projectId,
    data: { type: 'project_planning_updated', source: 'ai_budget_approval' },
  })

  return {
    approvedCount: approvalUpdates.length,
    summary: await listAiBudgetProposals(params.projectId),
  }
}

export async function rejectBudgetProposals(params: {
  projectId: string
  userId: string
  proposalIds: string[]
}) {
  const nowIso = new Date().toISOString()
  const { data: updated, error } = await adminClient
    .from('ai_budget_proposals')
    .update({
      status: 'rejected',
      reviewed_by: params.userId,
      reviewed_at: nowIso,
    })
    .eq('project_id', params.projectId)
    .in('id', params.proposalIds)
    .eq('status', 'pending_review')
    .select('id')

  if (error) throw error

  await adminClient.from('script_audit_logs').insert({
    project_id: params.projectId,
    user_id: params.userId,
    action: 'ai_budget_proposals_rejected',
    metadata: { count: (updated ?? []).length, proposalIds: params.proposalIds },
  })
  emitBudgetProposalsChanged(params.projectId)

  return {
    rejectedCount: (updated ?? []).length,
    summary: await listAiBudgetProposals(params.projectId),
  }
}
