import { canViewBudget } from '@/features/auth/role-capabilities'
import type { ProjectMember, ProjectUser, User, UserRole } from '@/types'

export type AppRouteId =
  | 'dashboard'
  | 'screenplay'
  | 'projects'
  | 'budget'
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

export const APP_NAV_ITEMS: { path: string; label: string; icon: string; routeId: AppRouteId; exact?: boolean }[] = [
  { path: '/dashboard', label: 'Dashboard', icon: 'dashboard', routeId: 'dashboard', exact: true },
  { path: '/projects', label: 'Projects', icon: 'workspaces', routeId: 'projects' },
  { path: '/screenplay', label: 'Direction & Screenplay', icon: 'movie', routeId: 'screenplay' },
  { path: '/budget', label: 'Budget', icon: 'account_balance_wallet', routeId: 'budget', exact: true },
  { path: '/transport', label: 'Transport & Logistics', icon: 'local_shipping', routeId: 'transport' },
  { path: '/camera', label: 'Camera & Assets', icon: 'photo_camera', routeId: 'camera' },
  { path: '/crew', label: 'Crew & Wages', icon: 'groups', routeId: 'crew' },
  { path: '/expenses', label: 'Art & Expenses', icon: 'palette', routeId: 'expenses' },
  { path: '/actors', label: 'Actor & Juniors', icon: 'theater_comedy', routeId: 'actors' },
  { path: '/wardrobe', label: 'Wardrobe & Makeup', icon: 'checkroom', routeId: 'wardrobe' },
  { path: '/accommodation', label: 'Accommodation & Travel', icon: 'hotel', routeId: 'accommodation' },
  { path: '/food-beverages', label: 'Food & Beverages', icon: 'restaurant', routeId: 'food-beverages' },
  { path: '/locations', label: 'Locations', icon: 'place', routeId: 'locations' },
  { path: '/approvals', label: 'Approvals', icon: 'verified_user', routeId: 'approvals' },
  { path: '/reports', label: 'Reports', icon: 'analytics', routeId: 'reports' },
  { path: '/settings', label: 'Settings', icon: 'settings', routeId: 'settings' },
]

const ACCESS_LEVELS: Record<string, UserRole> = {
  EP: 'EP',
  LINE_PRODUCER: 'LineProducer',
  HOD: 'HOD',
  SUPERVISOR: 'Supervisor',
  CREW: 'Crew',
  DRIVER: 'Driver',
  DATA_WRANGLER: 'DataWrangler',
}

export function toProjectUser(user: User | null | undefined, member: ProjectMember | null | undefined): ProjectUser | null {
  if (!user || !member) return null

  return {
    ...user,
    role: ACCESS_LEVELS[member.accessRole] ?? 'Crew',
    projectRoleTitle: member.role,
    departmentId: member.department,
    modules: member.modules,
  }
}

// The server decides which modules a role gets (backend/src/utils/projectRoles.ts); the app only mirrors it.
export function canAccessRoute(user: ProjectUser | null, routeId: AppRouteId) {
  // Not a module of its own: the sheet is open to whoever may see the project budget, which the API enforces too.
  if (routeId === 'budget') return canViewBudget(user)
  return routeId === 'projects' || Boolean(user?.modules.includes(routeId))
}

/** For links between modules, such as '/wardrobe': only shown to roles that can open the page. */
export function canAccessDepartmentPath(user: ProjectUser | null, path: string) {
  return canAccessRoute(user, path.slice(1) as AppRouteId)
}

export function getDefaultAuthorizedPath() {
  return '/projects'
}
