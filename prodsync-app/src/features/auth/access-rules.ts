import { canViewBudget } from '@/features/auth/role-capabilities'
import { POST_MODULES, postModuleFor, type PostModuleId } from '@/modules/post/tabs'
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
  /** Anyone in Post Production. Its pages are the modules below. */
  | 'post'
  | PostModuleId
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
  ...POST_MODULES,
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
    post: member.post,
  }
}

// The server decides which modules a role gets (backend/src/utils/projectRoles.ts); the app only mirrors it.
export function canAccessRoute(user: ProjectUser | null, routeId: AppRouteId) {
  // Not a module of its own: the sheet is open to whoever may see the project budget, which the API enforces too.
  if (routeId === 'budget') return canViewBudget(user)
  if (routeId.startsWith('post-')) return Boolean(user?.modules.includes('post') && postModuleFor(user.post, routeId))
  return routeId === 'projects' || Boolean(user?.modules.includes(routeId))
}

/** Vendors, OTT executives and others who are on the project for Post Production only. The API refuses them everything else. */
export function isPostOnly(user: Pick<ProjectUser, 'modules'> | null | undefined) {
  return user?.modules.length === 1 && user.modules[0] === 'post'
}

/** The sidebar entry an address belongs to. */
export function navItemFor(pathname: string) {
  return APP_NAV_ITEMS.find(item => pathname === item.path || (!item.exact && pathname.startsWith(`${item.path}/`))) ?? null
}

/** For links between modules, such as '/wardrobe': only shown to roles that can open the page. */
export function canAccessDepartmentPath(user: ProjectUser | null, path: string) {
  return canAccessRoute(user, path.slice(1) as AppRouteId)
}

const PENDING_INVITE_KEY = 'prodsync.pending_invite'
const INVITE_PATH = /^\/(post\/)?join\/[^/]+$/

/** Keeps an invite link through sign-in or sign-up, which may leave the page (Google) or finish in another tab. */
export function rememberInvitePath(path: string, isSignedIn: boolean) {
  const isInvite = INVITE_PATH.test(path)
  if (isInvite && !isSignedIn) window.localStorage.setItem(PENDING_INVITE_KEY, path)
  // Only once they have moved on: sign-in asks for the path twice, before and after the invite has opened.
  if (!isInvite && isSignedIn) window.localStorage.removeItem(PENDING_INVITE_KEY)
}

/** Where to go after signing in: the invite that brought the person here, otherwise their projects. */
export function getDefaultAuthorizedPath() {
  const invite = window.localStorage.getItem(PENDING_INVITE_KEY)
  return invite && INVITE_PATH.test(invite) ? invite : '/projects'
}
