import type { AppRouteId } from './access-rules'
import type { ProjectRequestedRole } from '@/types'

export type AccessLevel = 'none' | 'view' | 'edit' | 'approve'

export type ModuleAccessKey = Exclude<AppRouteId, 'projects' | 'budget' | 'post' | `post-${string}`>

export type ModuleGroup = 'Core' | 'Operations' | 'Production' | 'Finance'

export interface ModuleAccessItem {
  id: ModuleAccessKey
  label: string
  group: ModuleGroup
}

export interface FinancialGuardrails {
  budgetTotals: boolean
  crewRates: boolean
}

export interface MemberPermissionProfile {
  modules: Record<ModuleAccessKey, AccessLevel>
  guardrails: FinancialGuardrails
  isCustom?: boolean
}

export const MODULE_ACCESS_CATALOG: readonly ModuleAccessItem[] = [
  { id: 'dashboard', label: 'Dashboard Overview', group: 'Core' },
  { id: 'approvals', label: 'Approvals Queue', group: 'Core' },
  { id: 'settings', label: 'Project Settings & Access', group: 'Core' },
  { id: 'screenplay', label: 'Direction & Screenplay', group: 'Production' },
  { id: 'locations', label: 'Locations & Permits', group: 'Operations' },
  { id: 'transport', label: 'Transport & Logistics', group: 'Operations' },
  { id: 'accommodation', label: 'Accommodation & Travel', group: 'Operations' },
  { id: 'food-beverages', label: 'Food & Beverages', group: 'Operations' },
  { id: 'crew', label: 'Crew & Wages', group: 'Production' },
  { id: 'actors', label: 'Actor & Juniors', group: 'Production' },
  { id: 'wardrobe', label: 'Wardrobe & Makeup', group: 'Production' },
  { id: 'camera', label: 'Camera & Assets', group: 'Production' },
  { id: 'expenses', label: 'Art Department', group: 'Production' },
  { id: 'reports', label: 'Financial Reports', group: 'Finance' },
] as const

export const ACCESS_LEVEL_OPTIONS: readonly { value: AccessLevel; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'view', label: 'View' },
  { value: 'edit', label: 'Edit' },
  { value: 'approve', label: 'Approve' },
]

const STORAGE_PREFIX = 'prodsync.permissions.v1'

function createEmptyModuleMap(): Record<ModuleAccessKey, AccessLevel> {
  return {
    dashboard: 'none',
    approvals: 'none',
    settings: 'none',
    screenplay: 'none',
    locations: 'none',
    transport: 'none',
    accommodation: 'none',
    'food-beverages': 'none',
    crew: 'none',
    actors: 'none',
    wardrobe: 'none',
    camera: 'none',
    expenses: 'none',
    reports: 'none',
  }
}

function buildModuleMap(overrides: Partial<Record<ModuleAccessKey, AccessLevel>>): Record<ModuleAccessKey, AccessLevel> {
  return {
    ...createEmptyModuleMap(),
    ...overrides,
  }
}

const ALL_APPROVE = buildModuleMap({
  dashboard: 'approve',
  approvals: 'approve',
  settings: 'approve',
  screenplay: 'approve',
  locations: 'approve',
  transport: 'approve',
  accommodation: 'approve',
  'food-beverages': 'approve',
  crew: 'approve',
  actors: 'approve',
  wardrobe: 'approve',
  camera: 'approve',
  expenses: 'approve',
  reports: 'approve',
})

const DEPARTMENT_LEAD_MODULES: ModuleAccessKey[] = [
  'screenplay',
  'transport',
  'camera',
  'crew',
  'expenses',
  'actors',
  'wardrobe',
  'accommodation',
  'food-beverages',
  'locations',
]

export function getRolePresetPermissions(role: ProjectRequestedRole): MemberPermissionProfile {
  switch (role) {
    case 'Executive Producer':
      return { modules: { ...ALL_APPROVE }, guardrails: { budgetTotals: true, crewRates: true }, isCustom: false }
    case 'Line Producer':
      return {
        modules: { ...ALL_APPROVE, settings: 'edit' },
        guardrails: { budgetTotals: true, crewRates: true },
        isCustom: false,
      }
    case 'Production Manager':
      return {
        modules: { ...ALL_APPROVE, reports: 'none', settings: 'edit' },
        guardrails: { budgetTotals: false, crewRates: true },
        isCustom: false,
      }
    case 'Production Coordinator':
      return {
        modules: buildModuleMap({ transport: 'edit', accommodation: 'edit', 'food-beverages': 'edit' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Director':
      return {
        modules: buildModuleMap({
          screenplay: 'approve',
          dashboard: 'view',
          locations: 'view',
          actors: 'view',
          wardrobe: 'view',
          camera: 'view',
          expenses: 'view',
          crew: 'view',
          'food-beverages': 'view',
        }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Writer':
      return {
        modules: buildModuleMap({
          screenplay: 'approve',
          locations: 'view',
          actors: 'view',
          wardrobe: 'view',
          expenses: 'view',
        }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case '1st AD':
    case '1st AC': {
      const map = createEmptyModuleMap()
      for (const mod of DEPARTMENT_LEAD_MODULES) map[mod] = 'edit'
      return { modules: map, guardrails: { budgetTotals: false, crewRates: false }, isCustom: false }
    }
    case 'DOP':
      return {
        modules: buildModuleMap({ camera: 'approve', crew: 'edit', 'food-beverages': 'view', locations: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Camera Operator':
    case 'Data Wrangler':
    case 'Colorist':
      return {
        modules: buildModuleMap({ camera: 'edit', crew: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Art Director':
      return {
        modules: buildModuleMap({ expenses: 'approve', crew: 'edit', 'food-beverages': 'view', locations: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Art Assistant':
      return {
        modules: buildModuleMap({ expenses: 'edit', crew: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Transport Captain':
      return {
        modules: buildModuleMap({ transport: 'approve', 'food-beverages': 'view', locations: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Driver':
      return {
        modules: buildModuleMap({ transport: 'edit', crew: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Editor':
      return {
        modules: buildModuleMap({ camera: 'approve', crew: 'edit', 'food-beverages': 'view', locations: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Costume Supervisor':
      return {
        modules: buildModuleMap({ wardrobe: 'approve', crew: 'edit', 'food-beverages': 'view', locations: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Wardrobe Stylist':
      return {
        modules: buildModuleMap({ wardrobe: 'edit', crew: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Actor Coordinator':
      return {
        modules: buildModuleMap({ actors: 'approve', accommodation: 'edit', crew: 'edit', 'food-beverages': 'view', locations: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Junior Artist Coordinator':
      return {
        modules: buildModuleMap({ actors: 'edit', accommodation: 'view', crew: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
    case 'Crew Member':
    default:
      return {
        modules: buildModuleMap({ crew: 'view' }),
        guardrails: { budgetTotals: false, crewRates: false },
        isCustom: false,
      }
  }
}

export function clonePermissionProfile(profile: MemberPermissionProfile): MemberPermissionProfile {
  return {
    modules: { ...profile.modules },
    guardrails: { ...profile.guardrails },
    isCustom: Boolean(profile.isCustom),
  }
}

export function hasPermissionDiff(a: MemberPermissionProfile, b: MemberPermissionProfile): boolean {
  if (a.guardrails.budgetTotals !== b.guardrails.budgetTotals) return true
  if (a.guardrails.crewRates !== b.guardrails.crewRates) return true
  for (const item of MODULE_ACCESS_CATALOG) {
    if (a.modules[item.id] !== b.modules[item.id]) return true
  }
  return false
}

export function getEnabledModuleCount(profile: MemberPermissionProfile): number {
  return MODULE_ACCESS_CATALOG.filter(item => profile.modules[item.id] !== 'none').length
}

export function getEffectiveAllowedModules(profile: MemberPermissionProfile): AppRouteId[] {
  return MODULE_ACCESS_CATALOG.filter(item => profile.modules[item.id] !== 'none').map(item => item.id)
}

function getStorageKey(projectId: string) {
  return `${STORAGE_PREFIX}:${projectId}`
}

function readProjectPermissionsMap(projectId: string): Record<string, MemberPermissionProfile> {
  if (typeof window === 'undefined' || !projectId) return {}
  try {
    const raw = window.localStorage.getItem(getStorageKey(projectId))
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, MemberPermissionProfile>) : {}
  } catch {
    return {}
  }
}

function writeProjectPermissionsMap(projectId: string, map: Record<string, MemberPermissionProfile>) {
  if (typeof window === 'undefined' || !projectId) return
  try {
    window.localStorage.setItem(getStorageKey(projectId), JSON.stringify(map))
  } catch {
    // Ignore localStorage quota failures.
  }
}

export function loadMemberPermissions(
  projectId: string,
  userId: string,
  role: ProjectRequestedRole,
): MemberPermissionProfile {
  const preset = getRolePresetPermissions(role)
  const stored = readProjectPermissionsMap(projectId)[userId]
  if (!stored) return preset

  const merged: MemberPermissionProfile = {
    modules: { ...preset.modules, ...(stored.modules ?? {}) },
    guardrails: { ...preset.guardrails, ...(stored.guardrails ?? {}) },
  }
  merged.isCustom = hasPermissionDiff(merged, preset)
  return merged
}

export function saveMemberPermissions(
  projectId: string,
  userId: string,
  role: ProjectRequestedRole,
  profile: MemberPermissionProfile,
): MemberPermissionProfile {
  const preset = getRolePresetPermissions(role)
  const normalized: MemberPermissionProfile = {
    modules: { ...profile.modules },
    guardrails: { ...profile.guardrails },
    isCustom: hasPermissionDiff(profile, preset),
  }

  const map = readProjectPermissionsMap(projectId)
  if (!normalized.isCustom) {
    delete map[userId]
  } else {
    map[userId] = normalized
  }
  writeProjectPermissionsMap(projectId, map)
  return normalized
}

export function resetMemberPermissions(
  projectId: string,
  userId: string,
  role: ProjectRequestedRole,
): MemberPermissionProfile {
  const map = readProjectPermissionsMap(projectId)
  delete map[userId]
  writeProjectPermissionsMap(projectId, map)
  return getRolePresetPermissions(role)
}

export function getRoleAccessRole(role: ProjectRequestedRole): 'EP' | 'LineProducer' | 'HOD' | 'Supervisor' | 'Crew' | 'Driver' | 'DataWrangler' {
  switch (role) {
    case 'Executive Producer':
      return 'EP'
    case 'Line Producer':
      return 'LineProducer'
    case 'DOP':
    case 'Art Director':
    case 'Transport Captain':
    case 'Editor':
    case 'Costume Supervisor':
    case 'Actor Coordinator':
    case 'Director':
      return 'HOD'
    case 'Production Manager':
    case 'Production Coordinator':
    case 'Writer':
    case '1st AD':
    case '1st AC':
    case 'Colorist':
      return 'Supervisor'
    case 'Driver':
      return 'Driver'
    case 'Data Wrangler':
      return 'DataWrangler'
    default:
      return 'Crew'
  }
}
