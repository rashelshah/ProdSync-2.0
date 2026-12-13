import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { cn } from '@/utils'

import { useActiveProjectRole } from '@/features/projects/useActiveProjectRole'
import { useAuthStore } from '@/features/auth/auth.store'
import { useProjectAlerts } from '@/features/alerts/useProjectAlerts'
import { useProjectWorkflow } from '@/features/workflow/projectWorkflow'

interface SidebarProps {
  isCollapsed: boolean
  onToggle: () => void
  width: number
  isMobileViewport?: boolean
  isMobileOpen?: boolean
  onMobileClose?: () => void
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
  const logout = useAuthStore(s => s.logout)
  const { alerts } = useProjectAlerts()
  const criticalAlerts = alerts.filter(a => a.severity === 'critical' && !a.acknowledged)
  const location = useLocation()
  const navigate = useNavigate()
  const { visibleNavItems } = useProjectWorkflow()
  const navItems = user ? visibleNavItems : []
  const effectiveCollapsed = isMobileViewport ? false : isCollapsed
  const showMobileBackdrop = isMobileViewport && isMobileOpen
  const handleCollapseAction = () => {
    if (isMobileViewport && onMobileClose) {
      onMobileClose()
      return
    }

    onToggle()
  }

  return (
    <>
      {/* Mobile backdrop */}
      <div 
        className={cn(
          "fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden transition-opacity duration-300 ease-in-out",
          showMobileBackdrop ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        )}
        onClick={onMobileClose}
        aria-hidden="true"
      />
      <aside
        className={cn(
          "fixed inset-y-0 left-0 border-r border-[color:var(--app-border-chrome)] bg-[color:var(--app-surface)] transition-[transform,width,background-color,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
          isMobileOpen ? "z-50 translate-x-0" : "max-md:-translate-x-full z-40 md:translate-x-0"
        )}
        style={{ width }}
      >
      <div
        className={cn(
          'flex h-full flex-col py-4 transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          effectiveCollapsed ? 'px-2.5' : 'px-3.5',
        )}
      >
        <div className={cn('flex h-10 items-center gap-2.5', effectiveCollapsed ? 'justify-center' : 'justify-between')}>
          <button
            type="button"
            onClick={() => (effectiveCollapsed ? onToggle() : navigate('/projects'))}
            aria-label={effectiveCollapsed ? 'Open sidebar' : undefined}
            className={cn('group/logo relative flex items-center gap-2.5 border-0 bg-transparent p-0 text-left', effectiveCollapsed && 'justify-center')}
          >
            {/* Collapsed: the logo is the "open sidebar" button; hovering swaps it for the open icon. */}
            <div className="relative flex h-9 w-9 items-center justify-center rounded-lg bg-[color:var(--app-accent)] text-sm font-bold text-[color:var(--app-accent-fg)]">
              <span className={cn(effectiveCollapsed && 'transition-opacity group-hover/logo:opacity-0')}>P</span>
              {effectiveCollapsed && (
                <span className="material-symbols-outlined absolute text-[18px] opacity-0 transition-opacity group-hover/logo:opacity-100">
                  right_panel_open
                </span>
              )}
            </div>
            {effectiveCollapsed && (
              <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] px-2.5 py-1 text-xs font-medium text-[color:var(--app-text)] opacity-0 shadow-lg transition-opacity group-hover/logo:opacity-100">
                Open sidebar
              </span>
            )}
            {!effectiveCollapsed && (
              <div>
                <div className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)] leading-tight">ProdSync</div>
                <div className="text-[10px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                  Production Suite
                </div>
              </div>
            )}
          </button>

          {!effectiveCollapsed && (
            <button
              onClick={handleCollapseAction}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[color:var(--app-nav-text)] transition-colors hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
              aria-label={isMobileViewport ? 'Close sidebar' : 'Collapse sidebar'}
            >
              <span className="material-symbols-outlined text-[18px]">left_panel_close</span>
            </button>
          )}
        </div>

        <div className="mt-6 flex min-h-0 flex-1 flex-col">
          {!effectiveCollapsed && (
            <p className="mb-2 px-2.5 text-[10.5px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
              Navigation
            </p>
          )}

          <nav className="no-scrollbar min-h-0 flex-1 space-y-0.5 overflow-y-auto">
            {navItems.map(item => {
              const isActive = item.exact ? location.pathname === item.path : location.pathname.startsWith(item.path)
              const hasAlert =
                (item.path === '/transport' || item.path === '/crew' || item.path === '/food-beverages' || item.path === '/locations' || item.path === '/approvals') &&
                criticalAlerts.some(a => {
                  if (item.path === '/transport' && a.source === 'transport') return true
                  if (item.path === '/crew' && a.source === 'crew') return true
                  if (item.path === '/food-beverages' && a.source === 'food_beverages') return true
                  if (item.path === '/locations' && a.source === 'locations') return true
                  if (item.path === '/approvals' && a.source === 'approvals') return true
                  return false
                })

              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={() => {
                    if (isMobileOpen && onMobileClose) {
                      onMobileClose()
                    }
                  }}
                  title={isCollapsed ? item.label : undefined}
                  className={() =>
                    cn(
                      'group relative flex items-center rounded-lg text-[13.5px] font-medium transition-colors',
                      effectiveCollapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-2.5 py-2',
                      isActive
                        ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                        : 'text-[color:var(--app-nav-text)] hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]',
                    )
                  }
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {item.icon}
                  </span>
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate transition-[opacity,max-width] duration-200',
                      effectiveCollapsed ? 'pointer-events-none max-w-0 opacity-0' : 'max-w-[200px] opacity-100',
                    )}
                  >
                    {item.label}
                  </span>
                  {hasAlert && (
                    <span className={cn('h-1.5 w-1.5 rounded-full bg-[color:var(--app-accent)]', effectiveCollapsed ? 'absolute right-2 top-2' : '')} />
                  )}
                </NavLink>
              )
            })}
          </nav>
        </div>

        <div className={cn('border-t border-[color:var(--app-border-chrome)] pt-3.5', effectiveCollapsed ? 'mt-3' : 'mt-4')}>
          <div className={cn('flex items-center gap-2.5', effectiveCollapsed ? 'flex-col' : '')}>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--app-text)] text-xs font-semibold text-[color:var(--app-bg)]">
              {user?.name.charAt(0) ?? 'U'}
            </div>
            {!effectiveCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-[color:var(--app-text)]">{user?.name}</p>
                {projectRole && <p className="truncate text-[10.5px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">{projectRole.role}</p>}
              </div>
            )}
            <button
              onClick={() => {
                logout()
                navigate('/auth')
              }}
              className="material-symbols-outlined flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[18px] text-[color:var(--app-nav-text)] transition-colors hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
              title="Logout"
              aria-label="Logout"
            >
              logout
            </button>
          </div>
        </div>
      </div>
    </aside>
    </>
  )
}

