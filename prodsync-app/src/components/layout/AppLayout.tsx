import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { motion } from 'motion/react'
import { Eye, X } from 'lucide-react'
import { pageSettleVariants } from '@/lib/motion'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { usePreviewModeStore } from '@/features/auth/previewMode.store'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { useProjectWorkflow } from '@/features/workflow/projectWorkflow'
import { AssistantWidget } from '@/components/assistant/AssistantWidget'
import { useTripBroadcast } from '@/modules/transport/hooks/useTripBroadcast'
import { OnboardingNudges } from '@/components/system/OnboardingNudges'

const SIDEBAR_EXPANDED_WIDTH = 248
const SIDEBAR_MOBILE_EXPANDED_WIDTH = 272
const SIDEBAR_COLLAPSED_WIDTH = 76

/** Its own component, so sharing a trip never redraws the page around it. */
function TripBroadcaster() {
  useTripBroadcast()
  return null
}

export function AppLayout({ children }: { children?: ReactNode }) {
  const location = useLocation()
  const { activeProjectId } = useResolvedProjectContext()
  const { previewMember, exitPreview } = usePreviewModeStore()
  const { currentNavItem, isCurrentRouteHiddenByPhase, phase } = useProjectWorkflow()
  const isPreviewBannerVisible = Boolean(previewMember && previewMember.projectId === activeProjectId)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem('prodsync.sidebar.collapsed') === 'true'
  })
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false)
  const [isMobileViewport, setIsMobileViewport] = useState(() => {
    if (typeof window === 'undefined') return false
    return window.innerWidth < 768
  })

  useEffect(() => {
    if (typeof window !== 'undefined' && location.pathname !== '/profile') {
      window.sessionStorage.setItem('prodsync.last_workspace_path', location.pathname)
    }
  }, [location.pathname])

  useEffect(() => {
    window.localStorage.setItem('prodsync.sidebar.collapsed', String(isSidebarCollapsed))
  }, [isSidebarCollapsed])

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 768
      setIsMobileViewport(mobile)

      if (!mobile) {
        setIsMobileSidebarOpen(false)
      }
    }

    handleResize()
    window.addEventListener('resize', handleResize)

    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const sidebarWidth = isMobileViewport
    ? SIDEBAR_MOBILE_EXPANDED_WIDTH
    : isSidebarCollapsed
      ? SIDEBAR_COLLAPSED_WIDTH
      : SIDEBAR_EXPANDED_WIDTH

  return (
    <div
      className="relative min-h-screen w-full max-w-[100vw] overflow-x-clip bg-[color:var(--app-bg)] text-[color:var(--app-text)]"
      // Lets fixed elements centre on the page area rather than on the whole window.
      style={{ '--page-center': `calc(50% + ${isMobileViewport ? 0 : sidebarWidth / 2}px)` } as CSSProperties}
    >
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        onToggle={() => setIsSidebarCollapsed(current => !current)}
        width={sidebarWidth}
        isMobileViewport={isMobileViewport}
        isMobileOpen={isMobileSidebarOpen}
        onMobileClose={() => setIsMobileSidebarOpen(false)}
      />

      <div
        className="relative min-h-screen transition-[margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] max-md:!ml-0"
        style={{ marginLeft: isMobileViewport ? 0 : sidebarWidth }}
      >
        <Header
          sidebarOffset={sidebarWidth}
          isMobileViewport={isMobileViewport}
          onToggleMobileSidebar={() => setIsMobileSidebarOpen(current => !current)}
        />

        <main data-scroll-container="main" className="relative pt-14 pb-24">
          {isPreviewBannerVisible && previewMember && (
            <div className="sticky top-14 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-brand-500/30 bg-brand-500/12 px-5 py-2 text-xs text-brand-200 backdrop-blur-md lg:px-7">
              <div className="flex items-center gap-2 font-medium text-brand-600 dark:text-brand-300">
                <Eye className="h-3.5 w-3.5 shrink-0 text-brand-500" />
                <span>
                  Previewing workspace as <strong className="font-semibold text-zinc-900 dark:text-white">{previewMember.name}</strong> · Read-only simulation
                </span>
              </div>
              <button
                type="button"
                onClick={exitPreview}
                className="inline-flex h-6 items-center gap-1 rounded-md border border-brand-500/40 bg-brand-500 px-2.5 text-[11px] font-semibold text-brand-fg transition-colors hover:bg-brand-600"
              >
                <X className="h-3 w-3" />
                Exit Preview
              </button>
            </div>
          )}
          {isCurrentRouteHiddenByPhase && (
            <div className="mx-5 mt-4 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-[13px] text-brand-700 dark:border-brand-500/20 dark:bg-brand-500/10 dark:text-brand-300 lg:mx-7">
              {`${currentNavItem?.label ?? 'This area'} is not part of the primary ${phase.replace(/_/g, ' ')} workflow right now.`}
            </div>
          )}
          {/* Switching project remounts the page, so forms, filters and open records never carry over to the other project.
              The /projects hub pages are left alone: they are not tied to the active project. */}
          <motion.div
            key={`${location.pathname}:${(location.pathname === '/projects' || location.pathname.startsWith('/projects/new/')) ? 'projects' : activeProjectId}`}
            variants={pageSettleVariants}
            initial="hidden"
            animate="visible"
          >
            {children ?? <Outlet key={(location.pathname === '/projects' || location.pathname.startsWith('/projects/new/')) ? 'projects' : activeProjectId} />}
          </motion.div>
        </main>
      </div>

      <TripBroadcaster />
      <OnboardingNudges />
      <AssistantWidget />
    </div>
  )
}

