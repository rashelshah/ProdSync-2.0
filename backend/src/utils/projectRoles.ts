import type { NextFunction, Request, Response } from 'express'
import { HttpError } from './httpError'

// The only role system in ProdSync is the role you hold on a project (project_members.role).
// There is no account-wide role. This table decides what each role can open: the API enforces it
// and sends the same list to the app, which builds its navigation from it.

export type ModuleId =
  | 'dashboard'
  | 'screenplay'
  | 'transport'
  | 'camera'
  | 'crew'
  | 'expenses'
  | 'actors'
  | 'wardrobe'
  | 'accommodation'
  | 'food-beverages'
  | 'locations'
  | 'approvals'
  | 'reports'
  | 'settings'

type AccessRole = 'EP' | 'LINE_PRODUCER' | 'HOD' | 'SUPERVISOR' | 'CREW' | 'DRIVER' | 'DATA_WRANGLER'
type Department = 'production' | 'camera' | 'art' | 'transport' | 'wardrobe' | 'post' | 'actors'

interface ProjectRoleDefinition {
  title: string
  accessRole: AccessRole
  department: Department
  modules: readonly ModuleId[]
}

const ALL_MODULES: readonly ModuleId[] = [
  'dashboard', 'screenplay', 'transport', 'camera', 'crew', 'expenses', 'actors', 'wardrobe',
  'accommodation', 'food-beverages', 'locations', 'approvals', 'reports', 'settings',
]

// Every department screen: no dashboard, approvals, reports or settings.
const DEPARTMENT_MODULES: readonly ModuleId[] = [
  'screenplay', 'transport', 'camera', 'crew', 'expenses', 'actors', 'wardrobe', 'accommodation', 'food-beverages', 'locations',
]

// Only these roles ever receive money at project level: the budget, spend against it, allocations, planning
// estimates and the reports built on them. 'reports' must not be listed for anyone else.
const BUDGET_ROLES = new Set(['executive_producer', 'line_producer'])

function define(title: string, accessRole: AccessRole, department: Department, modules: readonly ModuleId[]): ProjectRoleDefinition {
  return { title, accessRole, department, modules }
}

// Keys are the project_member_role values stored in the database.
export const PROJECT_ROLES: Record<string, ProjectRoleDefinition> = {
  executive_producer: define('Executive Producer', 'EP', 'production', ALL_MODULES),
  line_producer: define('Line Producer', 'LINE_PRODUCER', 'production', ALL_MODULES),
  production_manager: define('Production Manager', 'SUPERVISOR', 'production', ALL_MODULES.filter(module => module !== 'reports')),
  production_coordinator: define('Production Coordinator', 'SUPERVISOR', 'production', ['screenplay', 'transport', 'accommodation', 'food-beverages']),
  director: define('Director', 'HOD', 'production', ['dashboard', 'screenplay', 'locations', 'actors', 'wardrobe', 'camera', 'expenses', 'crew', 'food-beverages']),
  writer: define('Writer', 'SUPERVISOR', 'production', ['screenplay', 'locations', 'actors', 'wardrobe', 'expenses']),
  first_ad: define('1st AD', 'SUPERVISOR', 'production', DEPARTMENT_MODULES),
  dop: define('DOP', 'HOD', 'camera', ['screenplay', 'camera', 'crew', 'food-beverages', 'locations']),
  first_ac: define('1st AC', 'SUPERVISOR', 'camera', DEPARTMENT_MODULES),
  camera_operator: define('Camera Operator', 'CREW', 'camera', ['screenplay', 'camera', 'crew']),
  data_wrangler: define('Data Wrangler', 'DATA_WRANGLER', 'camera', ['screenplay', 'camera', 'crew']),
  art_director: define('Art Director', 'HOD', 'art', ['screenplay', 'expenses', 'crew', 'food-beverages', 'locations']),
  art_assistant: define('Art Assistant', 'CREW', 'art', ['screenplay', 'expenses', 'crew']),
  transport_captain: define('Transport Captain', 'HOD', 'transport', ['screenplay', 'transport', 'food-beverages', 'locations']),
  driver: define('Driver', 'DRIVER', 'transport', ['screenplay', 'transport', 'crew']),
  editor: define('Editor', 'HOD', 'post', ['screenplay', 'camera', 'crew', 'food-beverages', 'locations']),
  colorist: define('Colorist', 'SUPERVISOR', 'post', ['screenplay', 'camera', 'crew']),
  costume_supervisor: define('Costume Supervisor', 'HOD', 'wardrobe', ['screenplay', 'wardrobe', 'crew', 'food-beverages', 'locations']),
  wardrobe_stylist: define('Wardrobe Stylist', 'CREW', 'wardrobe', ['screenplay', 'wardrobe', 'crew']),
  actor_coordinator: define('Actor Coordinator', 'HOD', 'actors', ['screenplay', 'actors', 'accommodation', 'crew', 'food-beverages', 'locations']),
  junior_artist_coordinator: define('Junior Artist Coordinator', 'CREW', 'actors', ['screenplay', 'actors', 'accommodation', 'crew']),
  crew_member: define('Crew Member', 'CREW', 'production', ['screenplay', 'crew']),
  // Only in Post Production, often from another company: projectAccessMiddleware keeps them out of everything else.
  post_member: define('Post Production', 'CREW', 'post', []),
}

export function getRoleDefinition(projectRole?: string | null): ProjectRoleDefinition | null {
  return projectRole && Object.prototype.hasOwnProperty.call(PROJECT_ROLES, projectRole) ? PROJECT_ROLES[projectRole] : null
}

/** A project owner always holds a producer role on their own project, whatever the stored row says. */
export function resolveProjectRole(storedRole: string | null | undefined, isOwner: boolean) {
  if (isOwner) {
    return storedRole === 'line_producer' ? storedRole : 'executive_producer'
  }

  return storedRole ?? null
}

export function roleSeesBudget(projectRole: string | null | undefined) {
  return BUDGET_ROLES.has(projectRole ?? '')
}

/** Must run after projectAccessMiddleware. */
export function requireBudgetAccess(req: Request, _res: Response, next: NextFunction) {
  if (!roleSeesBudget(req.projectAccess?.projectRole)) {
    return next(new HttpError(403, 'Only the Executive Producer and Line Producer can see the project budget.'))
  }

  return next()
}

export function roleHasModule(projectRole: string | null | undefined, module: ModuleId) {
  return Boolean(getRoleDefinition(projectRole)?.modules.includes(module))
}

export function hasModule(req: Pick<Request, 'projectAccess'>, module: ModuleId) {
  return roleHasModule(req.projectAccess?.projectRole, module)
}

/** Must run after projectAccessMiddleware. */
export function requireModule(module: ModuleId) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!hasModule(req, module)) {
      return next(new HttpError(403, 'Your role on this project does not include this module.'))
    }

    return next()
  }
}
