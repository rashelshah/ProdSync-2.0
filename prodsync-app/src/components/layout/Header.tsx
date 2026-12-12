import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { BotAvatar } from 'bot-avatars'
import { useAssistantWidgetStore } from '@/features/assistant/assistantWidget.store'
import { useProjectAlerts } from '@/features/alerts/useProjectAlerts'
import { useActiveProjectRole } from '@/features/projects/useActiveProjectRole'
import { useAuthStore } from '@/features/auth/auth.store'
import { useTheme } from '@/components/theme/ThemeProvider'
import { showSuccess } from '@/lib/toast'
import { ProjectGlobalSearch } from '@/components/project/ProjectGlobalSearch'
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
      className="fixed right-0 top-0 z-30 flex h-14 items-center border-b border-zinc-200/80 bg-white/90 px-5 backdrop-blur-xl transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-zinc-800/80 dark:bg-zinc-950/90 lg:px-7 max-md:border-b-0 max-md:border-transparent max-md:bg-transparent max-md:px-4 max-md:backdrop-blur-none max-md:pointer-events-none max-md:dark:bg-transparent"
      style={{ left: isMobileViewport ? 0 : sidebarOffset }}
    >
      <div className="flex w-full items-center justify-between gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {/* Mobile Hamburger Menu */}
          <button
            onClick={onToggleMobileSidebar}
            className="md:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200/80 bg-white/90 text-orange-500 backdrop-blur-md transition-colors dark:border-zinc-800 dark:bg-zinc-900/90 pointer-events-auto"
            aria-label="Toggle mobile menu"
          >
            <span className="material-symbols-outlined text-[20px]">menu</span>
          </button>

          <div className="max-md:hidden flex min-w-0 flex-1 max-w-md">
            <ProjectGlobalSearch />
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => navigate('/projects')}
            className="max-md:hidden flex h-9 w-9 items-center justify-center rounded-lg bg-orange-500 text-black transition-colors hover:bg-orange-600 pointer-events-auto"
            aria-label="Create or join project"
            title="Projects Hub"
          >
            <Plus className="h-4 w-4" strokeWidth={2} />
          </button>

          <button
            onClick={toggleTheme}
            className="max-md:hidden flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-500 transition-colors hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white pointer-events-auto"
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
                  ? 'border-orange-500/60 bg-orange-500/10'
                  : 'border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700 dark:hover:bg-zinc-800',
              )}
              aria-label="Open ProdSync assistant"
              title="Open ProdSync assistant"
            >
              <BotAvatar type="cat" state={assistantBusy ? 'working' : 'default'} size={24} paused={!chatOpen} aria-hidden="true" />
            </button>
          )}

          <div className="relative pointer-events-auto">
            <button
              onClick={() => setShowAlerts(value => !value)}
              className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-500 transition-colors hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white max-md:bg-white/90 max-md:backdrop-blur-md max-md:dark:bg-zinc-900/90"
              aria-label="Notifications"
            >
              <span className="material-symbols-outlined text-[18px]">notifications</span>
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-orange-500 px-1 text-[9px] font-bold text-black tabular-nums">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {showAlerts && (
              <div className="absolute right-0 top-full mt-2 w-[21rem] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border border-zinc-200 bg-white p-3 shadow-lg dark:border-zinc-800 dark:bg-zinc-950">
                <div className="flex items-center justify-between pb-2.5 border-b border-zinc-200/80 dark:border-zinc-800">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-zinc-500 dark:text-zinc-400">Alerts</p>
                    <p className="text-[13px] font-semibold text-zinc-900 dark:text-white">Latest production issues</p>
                  </div>
                  <button
                    onClick={acknowledgeAll}
                    disabled={recentAlerts.length === 0 || isAcknowledgingAll}
                    className="text-xs font-medium text-orange-600 hover:text-orange-500 disabled:opacity-50 dark:text-orange-400"
                  >
                    {isAcknowledgingAll ? 'Clearing...' : 'Clear all'}
                  </button>
                </div>

                <div className="mt-1 max-h-80 divide-y divide-zinc-200/70 overflow-y-auto settings-scrollbar dark:divide-zinc-800/80">
                  {recentAlerts.length === 0 ? (
                    <p className="py-6 text-center text-[13px] text-zinc-500 dark:text-zinc-400">No active alerts</p>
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
                                ? 'text-orange-500'
                                : 'text-zinc-500 dark:text-zinc-400',
                          )}
                        >
                          {alert.severity === 'critical' ? 'error' : 'warning'}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium text-zinc-900 dark:text-white">{alert.title}</p>
                          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">{timeAgo(alert.timestamp)}</p>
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
              className="flex h-9 items-center gap-2.5 rounded-lg border border-zinc-200 bg-white pl-2.5 pr-1.5 text-left transition-colors hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 max-md:p-1 pointer-events-auto outline-none"
            >
              <div className="hidden text-right sm:block">
                <p className="text-[13px] font-medium leading-tight text-zinc-900 dark:text-white">{user?.name}</p>
                {projectRole && (
                  <p className="max-w-44 truncate text-[11px] leading-tight text-zinc-500 dark:text-zinc-400">
                    {projectRole.role} · {projectRole.projectName}
                  </p>
                )}
              </div>
              <div className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-900 text-xs font-semibold text-white dark:bg-white dark:text-zinc-900">
                {user?.name.charAt(0) ?? 'U'}
              </div>
            </button>

            {showProfileMenu && (
              <div className="absolute right-0 top-full z-50 mt-2 w-44 max-w-[calc(100vw-1.5rem)] rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg dark:border-zinc-800 dark:bg-zinc-950 pointer-events-auto flex flex-col gap-0.5">
                <button
                  onClick={() => { toggleTheme(); setShowProfileMenu(false); }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900 transition-colors text-left"
                >
                  <span className="material-symbols-outlined text-[16px]">{theme === 'light' ? 'dark_mode' : 'light_mode'}</span>
                  {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
                </button>
                <button
                  onClick={() => { navigate('/projects'); setShowProfileMenu(false); }}
                  className="hidden max-md:flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900 transition-colors text-left"
                >
                  <Plus className="h-4 w-4" />
                  Projects
                </button>
                <div className="my-1 h-px bg-zinc-200 dark:bg-zinc-800" />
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
