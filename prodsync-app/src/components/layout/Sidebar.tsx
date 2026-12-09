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
          "fixed inset-y-0 left-0 border-r border-zinc-200 bg-white/90 backdrop-blur-md transition-[transform,width,background-color,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-zinc-800 dark:bg-zinc-950/90",
          isMobileOpen ? "z-50 translate-x-0" : "max-md:-translate-x-full z-40 md:translate-x-0"
        )}
        style={{ width }}
      >
      <div
        className={cn(
          'flex h-full flex-col py-6 transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          effectiveCollapsed ? 'px-3' : 'px-5',
        )}
      >
        <div className={cn('flex items-center gap-3', effectiveCollapsed ? 'justify-center' : 'justify-between')}>
          <button
            type="button"
            onClick={() => (effectiveCollapsed ? onToggle() : navigate('/projects'))}
            aria-label={effectiveCollapsed ? 'Open sidebar' : undefined}
            className={cn('group/logo relative flex items-center gap-3 border-0 bg-transparent p-0 text-left', effectiveCollapsed && 'justify-center')}
          >
            {/* Collapsed: the logo is the "open sidebar" button; hovering swaps it for the open icon. */}
            <div className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-orange-500 text-lg font-bold text-black">
              <span className={cn(effectiveCollapsed && 'transition-opacity group-hover/logo:opacity-0')}>P</span>
              {effectiveCollapsed && (
                <span className="material-symbols-outlined absolute text-[20px] opacity-0 transition-opacity group-hover/logo:opacity-100">
                  right_panel_open
                </span>
              )}
            </div>
            {effectiveCollapsed && (
              <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-xl bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg transition-opacity group-hover/logo:opacity-100 dark:bg-zinc-100 dark:text-zinc-900">
                Open sidebar
              </span>
            )}
            {!effectiveCollapsed && (
              <div>
                <div className="text-lg font-semibold tracking-[-0.03em] text-zinc-900 dark:text-white">ProdSync</div>
                <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-zinc-500 dark:text-zinc-400">
                  Production Suite
                </div>
              </div>
            )}
          </button>

          {!effectiveCollapsed && (
            <button
              onClick={handleCollapseAction}
              className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-white"
              aria-label={isMobileViewport ? 'Close sidebar' : 'Collapse sidebar'}
            >
              <span className="material-symbols-outlined text-[18px]">left_panel_close</span>
            </button>
          )}
        </div>

        <div className="mt-10 flex min-h-0 flex-1 flex-col">
          {!effectiveCollapsed && (
            <p className="mb-4 px-3 text-[10px] font-semibold uppercase tracking-[0.22em] text-zinc-500 dark:text-zinc-400">
              Navigation
            </p>
          )}

          <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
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
                      'group relative flex items-center rounded-2xl text-sm font-medium transition-all',
                      effectiveCollapsed ? 'justify-center px-0 py-3.5' : 'gap-3 px-3 py-3',
                      isActive
                        ? 'bg-orange-50 text-orange-600 dark:bg-orange-500/12 dark:text-orange-400'
                        : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-white',
                    )
                  }
                >
                  <span className="material-symbols-outlined text-[19px] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105">
                    {item.icon}
                  </span>
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate transition-[opacity,transform,max-width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
                      effectiveCollapsed ? 'pointer-events-none max-w-0 -translate-x-2 opacity-0' : 'max-w-[220px] translate-x-0 opacity-100',
                    )}
                  >
                    {item.label}
                  </span>
                  {hasAlert && (
                    <span className={cn('h-2 w-2 rounded-full bg-orange-500', effectiveCollapsed ? 'absolute right-2 top-2' : '')} />
                  )}
                </NavLink>
              )
            })}
          </nav>
        </div>

        <div className={cn('border-t border-zinc-200 pt-5 dark:border-zinc-800', effectiveCollapsed ? 'mt-4' : 'mt-6')}>
          <div className={cn('flex items-center gap-3', effectiveCollapsed ? 'flex-col' : '')}>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-900 text-sm font-bold text-white dark:bg-white dark:text-zinc-900">
              {user?.name.charAt(0) ?? 'U'}
            </div>
            {!effectiveCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-zinc-900 dark:text-white">{user?.name}</p>
                {projectRole && <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500 dark:text-zinc-400">{projectRole.role}</p>}
              </div>
            )}
            <button
              onClick={() => {
                logout()
                navigate('/auth')
              }}
              className="material-symbols-outlined rounded-full p-2 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-white"
              title={effectiveCollapsed ? 'Logout' : undefined}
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

