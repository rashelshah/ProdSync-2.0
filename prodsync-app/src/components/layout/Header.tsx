import { useState } from 'react'
import { Plus, ShieldCheck, Sparkles } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAssistantWidgetStore } from '@/features/assistant/assistantWidget.store'
import { useProjectAlerts } from '@/features/alerts/useProjectAlerts'
import { useActiveProjectRole } from '@/features/projects/useActiveProjectRole'
import { useAuthStore } from '@/features/auth/auth.store'
import { useTheme } from '@/components/theme/ThemeProvider'
import { showSuccess } from '@/lib/toast'
import { ProjectSwitcher } from '@/components/project/ProjectSwitcher'
import { cn, timeAgo } from '@/utils'

interface HeaderProps {
  sidebarOffset: number
  isMobileViewport: boolean
  onToggleMobileSidebar?: () => void
}

export function Header({
  sidebarOffset,
  isMobileViewport,
  onToggleMobileSidebar,
}: HeaderProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const isProfilePage = location.pathname === '/profile'
  const { alerts, unreadCount, acknowledgeAll, isAcknowledgingAll } = useProjectAlerts()
  const user = useAuthStore(s => s.user)
  const projectRole = useActiveProjectRole()
  const { theme, toggleTheme } = useTheme()
  const logout = useAuthStore(s => s.logout)
  const mascotDocked = useAssistantWidgetStore(s => s.mascotDocked)
  const chatOpen = useAssistantWidgetStore(s => s.chatOpen)
  const assistantBusy = useAssistantWidgetStore(s => s.assistantBusy)
  const setChatOpen = useAssistantWidgetStore(s => s.setChatOpen)
  const [showAlerts, setShowAlerts] = useState(false)
  const [showProfileMenu, setShowProfileMenu] = useState(false)

  const recentAlerts = alerts.slice(0, 5)

  return (
    <header
      className="fixed right-0 top-0 z-30 flex h-14 items-center border-b border-[color:var(--app-border-chrome)] bg-[color:var(--app-surface)]/95 px-5 backdrop-blur-xl transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:px-7 max-md:border-b-0 max-md:border-transparent max-md:bg-transparent max-md:px-4 max-md:backdrop-blur-none max-md:pointer-events-none"
      style={{ left: isMobileViewport ? 0 : sidebarOffset }}
    >
      <div className="flex w-full items-center justify-between gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {/* Mobile Hamburger Menu */}
          <button
            onClick={onToggleMobileSidebar}
            className="md:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]/95 text-[color:var(--app-accent)] backdrop-blur-md transition-colors pointer-events-auto"
            aria-label="Toggle mobile menu"
          >
            <span className="material-symbols-outlined text-[20px]">menu</span>
          </button>

          {!isProfilePage ? <ProjectSwitcher /> : (
            <span className="max-md:hidden text-[13px] font-medium text-[color:var(--app-muted)]">
              Account & Security Settings
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!isProfilePage ? (
            <button
              onClick={() => navigate('/projects')}
              className="max-md:hidden flex h-9 w-9 items-center justify-center rounded-lg bg-[color:var(--app-accent)] text-[color:var(--app-accent-fg)] transition-colors hover:bg-[color:var(--app-accent-strong)] pointer-events-auto"
              aria-label="Create or join project"
              title="Projects Hub"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
            </button>
          ) : null}

          <button
            onClick={toggleTheme}
            className="max-md:hidden flex h-9 w-9 items-center justify-center rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] text-[color:var(--app-nav-text)] transition-colors hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)] pointer-events-auto"
            aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
          >
            <span className="material-symbols-outlined text-[18px]">{theme === 'light' ? 'dark_mode' : 'light_mode'}</span>
          </button>

          {mascotDocked && (
            <button
              type="button"
              onClick={() => setChatOpen(!chatOpen)}
              className={cn(
                'max-md:hidden flex h-9 w-9 items-center justify-center rounded-lg border transition-colors pointer-events-auto',
                chatOpen
                  ? 'border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)]'
                  : 'border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-muted)]',
              )}
              aria-label="Open ProdSync assistant"
              title="Open ProdSync assistant"
            >
              <Sparkles className={cn('h-4 w-4 text-[color:var(--app-accent)]', assistantBusy && 'animate-pulse')} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}

          <div className="relative pointer-events-auto">
            <button
              onClick={() => setShowAlerts(value => !value)}
              className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] text-[color:var(--app-nav-text)] transition-colors hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)] max-md:backdrop-blur-md"
              aria-label="Notifications"
            >
              <span className="material-symbols-outlined text-[18px]">notifications</span>
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[color:var(--app-accent)] px-1 text-[9px] font-bold text-[color:var(--app-accent-fg)] tabular-nums">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {showAlerts && (
              <div className="absolute right-0 top-full mt-2 w-[21rem] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] p-3 shadow-lg">
                <div className="flex items-center justify-between pb-2.5 border-b border-[color:var(--app-hairline)]">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">Alerts</p>
                    <p className="text-[13px] font-semibold text-[color:var(--app-text)]">Latest production issues</p>
                  </div>
                  <button
                    onClick={acknowledgeAll}
                    disabled={recentAlerts.length === 0 || isAcknowledgingAll}
                    className="text-xs font-medium text-[color:var(--app-accent-soft-text)] hover:opacity-80 disabled:opacity-50"
                  >
                    {isAcknowledgingAll ? 'Clearing...' : 'Clear all'}
                  </button>
                </div>

                <div className="mt-1 max-h-80 divide-y divide-[color:var(--app-hairline)] overflow-y-auto settings-scrollbar">
                  {recentAlerts.length === 0 ? (
                    <p className="py-6 text-center text-[13px] text-[color:var(--app-muted)]">No active alerts</p>
                  ) : (
                    recentAlerts.map(alert => (
                      <div
                        key={alert.id}
                        className={cn(
                          'flex items-start gap-2.5 px-1 py-2.5',
                          alert.acknowledged && 'opacity-50',
                        )}
                      >
                        <span
                          className={cn(
                            'material-symbols-outlined mt-0.5 text-[16px]',
                            alert.severity === 'critical'
                              ? 'text-red-500'
                              : alert.severity === 'warning'
                                ? 'text-warn'
                                : 'text-blue-600 dark:text-blue-400',
                          )}
                        >
                          {alert.severity === 'critical' ? 'error' : alert.severity}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium text-[color:var(--app-text)]">{alert.title}</p>
                          <p className="mt-0.5 text-[11px] text-[color:var(--app-muted)]">{timeAgo(alert.timestamp)}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="relative">
            <button
              onClick={() => setShowProfileMenu(prev => !prev)}
              className="flex h-9 items-center gap-2.5 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] pl-2.5 pr-1.5 text-left transition-colors hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-muted)] max-md:p-1 pointer-events-auto outline-none"
            >
              <div className="hidden text-right sm:block">
                <p className="text-[13px] font-medium leading-tight text-[color:var(--app-text)]">{user?.name}</p>
                {projectRole && (
                  <p className="max-w-44 truncate text-[11px] leading-tight text-[color:var(--app-muted)]">
                    {projectRole.role} · {projectRole.projectName}
                  </p>
                )}
              </div>
              <div className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-md bg-[color:var(--app-text)] text-xs font-semibold text-[color:var(--app-bg)]">
                {user?.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.name} className="h-full w-full object-cover" />
                ) : (
                  user?.name.charAt(0) ?? 'U'
                )}
              </div>
            </button>

            {showProfileMenu && (
              <div className="absolute right-0 top-full z-50 mt-2 w-48 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] p-1.5 shadow-lg pointer-events-auto flex flex-col gap-0.5">
                <button
                  onClick={() => {
                    navigate('/profile', { state: { from: location.pathname } })
                    setShowProfileMenu(false)
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-muted)] transition-colors text-left"
                >
                  <ShieldCheck className="h-4 w-4 text-[color:var(--app-accent)]" strokeWidth={1.75} aria-hidden="true" />
                  Profile & Security
                </button>
                <button
                  onClick={() => { toggleTheme(); setShowProfileMenu(false); }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-muted)] transition-colors text-left"
                >
                  <span className="material-symbols-outlined text-[16px]">{theme === 'light' ? 'dark_mode' : 'light_mode'}</span>
                  {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
                </button>
                {!isProfilePage ? (
                  <button
                    onClick={() => { navigate('/projects'); setShowProfileMenu(false); }}
                    className="hidden max-md:flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-muted)] transition-colors text-left"
                  >
                    <Plus className="h-4 w-4" />
                    Projects
                  </button>
                ) : null}
                <div className="my-1 h-px bg-[color:var(--app-hairline)]" />
                <button
                  onClick={async () => { await logout(); showSuccess('Signed out successfully.', { id: 'auth-logout' }); navigate('/auth'); setShowProfileMenu(false); }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10 transition-colors text-left"
                >
                  <span className="material-symbols-outlined text-[16px]">logout</span>
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
