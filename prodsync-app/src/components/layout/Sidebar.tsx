import { useState, type ComponentType } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BarChart3,
  BedDouble,
  Camera,
  Clapperboard,
  Film,
  Gauge,
  FolderKanban,
  HardDrive,
  HardHat,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MapPin,
  PackageCheck,
  Palette,
  PanelLeftClose,
  PanelRightOpen,
  ReceiptText,
  Scale,
  Settings,
  ShieldCheck,
  Shirt,
  Truck,
  UserCog,
  UsersRound,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react'
import { cn } from '@/utils'

import { useActiveProjectRole } from '@/features/projects/useActiveProjectRole'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { useAuthStore } from '@/features/auth/auth.store'
import { type AppRouteId } from '@/features/auth/access-rules'
import { useProjectAlerts } from '@/features/alerts/useProjectAlerts'
import { useProjectWorkflow } from '@/features/workflow/projectWorkflow'
import { loadPostAhead, postQueries } from '@/modules/post/queries'
import { POST_MODULES, postModuleFor } from '@/modules/post/tabs'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { approvalsService } from '@/services/approvals.service'

interface SidebarProps {
  isCollapsed: boolean
  onToggle: () => void
  width: number
  isMobileViewport?: boolean
  isMobileOpen?: boolean
  onMobileClose?: () => void
}

interface SidebarCategoryDef {
  id: 'command' | 'prep' | 'logistics' | 'post' | 'control'
  label: string
  routeIds: readonly AppRouteId[]
}

const SIDEBAR_CATEGORIES: readonly SidebarCategoryDef[] = [
  {
    id: 'command',
    label: 'Command',
    routeIds: ['projects', 'dashboard', 'budget'],
  },
  {
    id: 'prep',
    label: 'Prep & Creative',
    routeIds: ['screenplay', 'locations', 'actors', 'wardrobe', 'expenses'],
  },
  {
    id: 'logistics',
    label: 'On-Set & Logistics',
    routeIds: ['crew', 'camera', 'transport', 'accommodation', 'food-beverages'],
  },
  {
    id: 'post',
    label: 'Post Production',
    routeIds: POST_MODULES.map(item => item.routeId),
  },
  {
    id: 'control',
    label: 'Control',
    routeIds: ['approvals', 'reports', 'settings'],
  },
]

const ROUTE_ICON_MAP: Record<AppRouteId, ComponentType<{ className?: string; strokeWidth?: number }>> = {
  projects: FolderKanban,
  dashboard: LayoutDashboard,
  budget: Wallet,
  screenplay: Clapperboard,
  locations: MapPin,
  actors: UsersRound,
  wardrobe: Shirt,
  expenses: Palette,
  crew: HardHat,
  camera: Camera,
  transport: Truck,
  accommodation: BedDouble,
  'food-beverages': UtensilsCrossed,
  approvals: ShieldCheck,
  reports: BarChart3,
  post: Film,
  'post-overview': Gauge,
  'post-pipeline': ListChecks,
  'post-media': HardDrive,
  'post-delivery': PackageCheck,
  'post-legal': Scale,
  'post-finance': ReceiptText,
  'post-team': UserCog,
  settings: Settings,
}

const CANONICAL_NAV_LABELS: Partial<Record<AppRouteId, string>> = {
  projects: 'Project Workspace',
  expenses: 'Art Department',
}

interface HoverTooltipState {
  label: string
  top: number
  left: number
}

export function Sidebar({
  isCollapsed,
  onToggle,
  width,
  isMobileViewport = false,
  isMobileOpen,
  onMobileClose,
}: SidebarProps) {
  const user = useAuthStore(s => s.user)
  const projectRole = useActiveProjectRole()
  const { activeProjectId } = useResolvedProjectContext()
  const logout = useAuthStore(s => s.logout)
  const queryClient = useQueryClient()
  const postAreas = useProjectUser()?.post
  const loadAhead = (routeId: AppRouteId) => {
    const tab = postModuleFor(postAreas, routeId)?.tabs[0]
    if (tab && activeProjectId) void loadPostAhead(queryClient, activeProjectId, tab)
  }
  const { alerts } = useProjectAlerts()
  const criticalAlerts = alerts.filter(a => a.severity === 'critical' && !a.acknowledged)
  const location = useLocation()
  const navigate = useNavigate()
  const { visibleNavItems } = useProjectWorkflow()
  const [tooltip, setTooltip] = useState<HoverTooltipState | null>(null)

  const navItems = user ? visibleNavItems : []
  const effectiveCollapsed = isMobileViewport ? false : isCollapsed
  const showMobileBackdrop = isMobileViewport && isMobileOpen

  const hasApprovalsRoute = navItems.some(item => item.routeId === 'approvals')
  const pendingApprovalsQuery = useQuery({
    queryKey: ['pending-approvals', activeProjectId],
    queryFn: () => approvalsService.getPendingApprovals(activeProjectId!),
    enabled: Boolean(user && activeProjectId && hasApprovalsRoute),
    staleTime: 30_000,
  })
  const showsFlags = navItems.some(item => item.routeId === 'post-team') && Boolean(postModuleFor(postAreas, 'post-team')?.tabs.includes('flags'))
  const postOverviewQuery = useQuery({ ...postQueries.overview(activeProjectId ?? ''), enabled: Boolean(user && activeProjectId && showsFlags) })
  const badges: Partial<Record<AppRouteId, number>> = {
    approvals: pendingApprovalsQuery.data?.length,
    'post-team': showsFlags ? postOverviewQuery.data?.openFlags : 0,
  }

  const handleCollapseAction = () => {
    setTooltip(null)
    if (isMobileViewport && onMobileClose) {
      onMobileClose()
      return
    }
    onToggle()
  }

  const navItemByRouteId = new Map(navItems.map(item => [item.routeId, item]))
  const groupedCategories = SIDEBAR_CATEGORIES.map(category => ({
    ...category,
    items: category.routeIds.flatMap(routeId => {
      const found = navItemByRouteId.get(routeId)
      if (!found) return []
      return [
        {
          ...found,
          label: CANONICAL_NAV_LABELS[routeId] ?? found.label,
        },
      ]
    }),
  })).filter(group => group.items.length > 0)

  const showCollapsedTooltip = (el: HTMLElement, label: string) => {
    if (!effectiveCollapsed) return
    const rect = el.getBoundingClientRect()
    setTooltip({
      label,
      top: rect.top + rect.height / 2,
      left: rect.right + 10,
    })
  }

  const hideCollapsedTooltip = () => {
    setTooltip(null)
  }

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity duration-300 ease-in-out md:hidden',
          showMobileBackdrop ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={onMobileClose}
        aria-hidden="true"
      />

      <aside
        className={cn(
          'fixed inset-y-0 left-0 border-r border-[color:var(--app-border-chrome)] bg-[color:var(--app-surface)] transition-[transform,width,background-color,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          isMobileOpen ? 'z-50 translate-x-0' : 'z-40 max-md:-translate-x-full md:translate-x-0',
        )}
        style={{ width }}
      >
        <div
          className={cn(
            'flex h-full flex-col py-3.5 transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
            effectiveCollapsed ? 'px-2' : 'px-3',
          )}
        >
          {/* Brand Header */}
          <div
            className={cn(
              'flex h-9 shrink-0 items-center gap-2',
              effectiveCollapsed ? 'justify-center' : 'justify-between',
            )}
          >
            <button
              type="button"
              onClick={() => {
                setTooltip(null)
                if (effectiveCollapsed) {
                  onToggle()
                } else {
                  navigate('/projects')
                }
              }}
              onMouseEnter={e => showCollapsedTooltip(e.currentTarget, 'Open sidebar')}
              onMouseLeave={hideCollapsedTooltip}
              onFocus={e => showCollapsedTooltip(e.currentTarget, 'Open sidebar')}
              onBlur={hideCollapsedTooltip}
              aria-label={effectiveCollapsed ? 'Open sidebar' : 'ProdSync Project Workspace'}
              className={cn(
                'group/logo relative flex items-center gap-2.5 border-0 bg-transparent p-0 text-left outline-none',
                effectiveCollapsed && 'justify-center',
              )}
            >
              <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--app-accent)] text-[13px] font-bold text-[color:var(--app-accent-fg)]">
                <span className={cn(effectiveCollapsed && 'transition-opacity group-hover/logo:opacity-0')}>P</span>
                {effectiveCollapsed ? (
                  <PanelRightOpen
                    className="absolute h-4 w-4 opacity-0 transition-opacity group-hover/logo:opacity-100"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : null}
              </div>
              {!effectiveCollapsed ? (
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-semibold leading-tight tracking-tight text-[color:var(--app-text)]">
                    ProdSync
                  </div>
                  <div className="truncate text-[9.5px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                    Production Suite
                  </div>
                </div>
              ) : null}
            </button>

            {!effectiveCollapsed ? (
              <button
                type="button"
                onClick={handleCollapseAction}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[color:var(--app-nav-text)] transition-colors hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
                aria-label={isMobileViewport ? 'Close sidebar' : 'Collapse sidebar'}
              >
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {/* Categorized Navigation */}
          <nav
            aria-label="Primary navigation"
            className="sidebar-scrollbar mt-3 min-h-0 flex-1 overflow-y-auto pr-0.5"
          >
            {groupedCategories.map((category, groupIndex) => (
              <div key={category.id}>
                {!effectiveCollapsed ? (
                  <p
                    className={cn(
                      'mb-1 px-2.5 text-[10px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]',
                      groupIndex === 0 ? 'mt-1' : 'mt-3',
                    )}
                  >
                    {category.label}
                  </p>
                ) : groupIndex > 0 ? (
                  <div
                    className="mx-auto my-2 w-5 border-t border-[color:var(--app-border-chrome)]"
                    aria-hidden="true"
                  />
                ) : null}

                <div className="space-y-0.5">
                  {category.items.map(item => {
                    const Icon = ROUTE_ICON_MAP[item.routeId] ?? LayoutDashboard
                    const resolvedTo =
                      item.routeId === 'screenplay' && activeProjectId
                        ? `/projects/${activeProjectId}/screenplay`
                        : item.path
                    const isActive =
                      item.routeId === 'screenplay'
                        ? location.pathname === '/screenplay'
                          || location.pathname.startsWith('/screenplay/')
                          || /^\/projects\/[^/]+\/screenplay(?:\/|$)/.test(location.pathname)
                        : item.exact
                          ? location.pathname === item.path
                          : location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)

                    const hasAlert =
                      (item.path === '/transport' ||
                        item.path === '/crew' ||
                        item.path === '/food-beverages' ||
                        item.path === '/locations' ||
                        item.path === '/approvals') &&
                      criticalAlerts.some(a => {
                        if (item.path === '/transport' && a.source === 'transport') return true
                        if (item.path === '/crew' && a.source === 'crew') return true
                        if (item.path === '/food-beverages' && a.source === 'food_beverages') return true
                        if (item.path === '/locations' && a.source === 'locations') return true
                        if (item.path === '/approvals' && a.source === 'approvals') return true
                        return false
                      })

                    const badge = badges[item.routeId] ?? 0

                    return (
                      <NavLink
                        key={item.path}
                        to={resolvedTo}
                        onClick={() => {
                          hideCollapsedTooltip()
                          if (isMobileOpen && onMobileClose) {
                            onMobileClose()
                          }
                        }}
                        onMouseEnter={e => {
                          loadAhead(item.routeId)
                          showCollapsedTooltip(
                            e.currentTarget,
                            badge > 0
                              ? `${item.label} (${badge})`
                              : item.label,
                          )
                        }}
                        onMouseLeave={hideCollapsedTooltip}
                        onFocus={e => {
                          loadAhead(item.routeId)
                          showCollapsedTooltip(
                            e.currentTarget,
                            badge > 0
                              ? `${item.label} (${badge})`
                              : item.label,
                          )
                        }}
                        onBlur={hideCollapsedTooltip}
                        className={() =>
                          cn(
                            'group relative flex h-8 items-center rounded-lg text-[12.5px] font-medium transition-colors',
                            effectiveCollapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                            isActive
                              ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                              : 'text-[color:var(--app-nav-text)] hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]',
                          )
                        }
                      >
                        <Icon className="h-[15px] w-[15px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        {!effectiveCollapsed ? (
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        ) : null}

                        {badge > 0 && !effectiveCollapsed ? (
                          <span className="shrink-0 rounded-full border border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] px-1.5 py-[1px] text-[10px] font-semibold tabular-nums text-[color:var(--app-accent-soft-text)]">
                            {badge}
                          </span>
                        ) : hasAlert ? (
                          <span
                            className={cn(
                              'h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--app-accent)]',
                              effectiveCollapsed ? 'absolute right-2 top-1.5' : '',
                            )}
                          />
                        ) : null}
                      </NavLink>
                    )
                  })}
                </div>
              </div>
            ))}
          </nav>

          {/* Compact Footer User Block (links to /profile & highlights active when open) */}
          <div className="mt-2 shrink-0 border-t border-[color:var(--app-border-chrome)] pt-2.5">
            <div className={cn('flex items-center gap-2', effectiveCollapsed ? 'flex-col' : '')}>
              <button
                type="button"
                onClick={() => {
                  hideCollapsedTooltip()
                  if (isMobileViewport && onMobileClose) onMobileClose()
                  navigate('/profile', { state: { from: location.pathname } })
                }}
                onMouseEnter={e => showCollapsedTooltip(e.currentTarget, 'Profile & Security')}
                onMouseLeave={hideCollapsedTooltip}
                className={cn(
                  'flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 text-left transition-colors hover:bg-[color:var(--app-surface-muted)]',
                  location.pathname === '/profile' && 'bg-[color:var(--app-accent-soft)] ring-1 ring-[color:var(--app-accent-soft-border)]',
                  effectiveCollapsed && 'flex-none justify-center',
                )}
                aria-label="Open Profile & Security"
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[color:var(--app-text)] text-[11px] font-semibold text-[color:var(--app-bg)]">
                  {user?.avatarUrl ? (
                    <img src={user.avatarUrl} alt={user.name} className="h-full w-full object-cover" />
                  ) : (
                    user?.name.charAt(0) ?? 'U'
                  )}
                </div>
                {!effectiveCollapsed ? (
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-medium leading-tight text-[color:var(--app-text)]">
                      {user?.name}
                    </p>
                    <p className="truncate text-[9.5px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                      {location.pathname === '/profile'
                        ? 'Profile & Security'
                        : projectRole?.role ?? 'Account'}
                    </p>
                  </div>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => {
                  hideCollapsedTooltip()
                  logout()
                  navigate('/auth')
                }}
                onMouseEnter={e => showCollapsedTooltip(e.currentTarget, 'Logout')}
                onMouseLeave={hideCollapsedTooltip}
                onFocus={e => showCollapsedTooltip(e.currentTarget, 'Logout')}
                onBlur={hideCollapsedTooltip}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[color:var(--app-nav-text)] transition-colors hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
                aria-label="Logout"
              >
                <LogOut className="h-[15px] w-[15px]" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {effectiveCollapsed && tooltip && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="tooltip"
              style={{
                position: 'fixed',
                top: `${tooltip.top}px`,
                left: `${tooltip.left}px`,
                transform: 'translateY(-50%)',
              }}
              className="pointer-events-none z-[115] whitespace-nowrap rounded-lg border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)] px-2.5 py-1 text-[11.5px] font-medium text-[color:var(--app-text)] shadow-xl"
            >
              {tooltip.label}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
