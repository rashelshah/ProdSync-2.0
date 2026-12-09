import type { NextFunction, Request, Response } from 'express'
import { HttpError } from './httpError'

// The only role system in ProdSync is the role you hold on a project (project_members.role).
// There is no account-wide role. This table decides what each role can open: the API enforces it
// and sends the same list to the app, which builds its navigation from it.

export type ModuleId =
  | 'dashboard'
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
  'dashboard', 'transport', 'camera', 'crew', 'expenses', 'actors', 'wardrobe',
  'accommodation', 'food-beverages', 'locations', 'approvals', 'reports', 'settings',
]

// Every department screen. Deliberately without dashboard, approvals, reports and settings: those show the project budget.
const DEPARTMENT_MODULES: readonly ModuleId[] = [
  'transport', 'camera', 'crew', 'expenses', 'actors', 'wardrobe', 'accommodation', 'food-beverages', 'locations',
]

// These roles never receive the project budget, what has been spent against it, or the progress derived from it.
const BUDGET_HIDDEN_ROLES = new Set(['first_ad'])

function define(title: string, accessRole: AccessRole, department: Department, modules: readonly ModuleId[]): ProjectRoleDefinition {
  return { title, accessRole, department, modules }
}

// Keys are the project_member_role values stored in the database.
export const PROJECT_ROLES: Record<string, ProjectRoleDefinition> = {
  executive_producer: define('Executive Producer', 'EP', 'production', ALL_MODULES),
  line_producer: define('Line Producer', 'LINE_PRODUCER', 'production', ALL_MODULES),
  production_manager: define('Production Manager', 'SUPERVISOR', 'production', ALL_MODULES),
  production_coordinator: define('Production Coordinator', 'SUPERVISOR', 'production', ['transport', 'accommodation', 'food-beverages']),
  first_ad: define('1st AD', 'SUPERVISOR', 'production', DEPARTMENT_MODULES),
  dop: define('DOP', 'HOD', 'camera', ['camera', 'crew', 'food-beverages', 'locations', 'reports']),
  first_ac: define('1st AC', 'SUPERVISOR', 'camera', DEPARTMENT_MODULES),
  camera_operator: define('Camera Operator', 'CREW', 'camera', ['camera', 'crew']),
  data_wrangler: define('Data Wrangler', 'DATA_WRANGLER', 'camera', ['camera', 'crew']),
  art_director: define('Art Director', 'HOD', 'art', ['expenses', 'crew', 'food-beverages', 'locations', 'reports']),
  art_assistant: define('Art Assistant', 'CREW', 'art', ['expenses', 'crew']),
  transport_captain: define('Transport Captain', 'HOD', 'transport', ['transport', 'food-beverages', 'locations', 'reports']),
  driver: define('Driver', 'DRIVER', 'transport', ['transport', 'crew']),
  editor: define('Editor', 'HOD', 'post', ['camera', 'crew', 'food-beverages', 'locations', 'reports']),
  colorist: define('Colorist', 'SUPERVISOR', 'post', ['camera', 'crew']),
  costume_supervisor: define('Costume Supervisor', 'HOD', 'wardrobe', ['wardrobe', 'crew', 'food-beverages', 'locations', 'reports']),
  wardrobe_stylist: define('Wardrobe Stylist', 'CREW', 'wardrobe', ['wardrobe', 'crew']),
  // No 'reports' for actor coordinators: reports have no actors department to scope to.
  actor_coordinator: define('Actor Coordinator', 'HOD', 'actors', ['actors', 'accommodation', 'crew', 'food-beverages', 'locations']),
  junior_artist_coordinator: define('Junior Artist Coordinator', 'CREW', 'actors', ['actors', 'accommodation', 'crew']),
  crew_member: define('Crew Member', 'CREW', 'production', ['crew']),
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
  return !BUDGET_HIDDEN_ROLES.has(projectRole ?? '')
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
