import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { EmptyState, PageLoader } from '@/components/system/SystemStates'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { canAccessRoute, type AppRouteId } from './access-rules'
import { useAuthStore } from './auth.store'

export function AccessRestricted() {
  return (
    <div className="page-shell">
      <EmptyState
        icon="lock"
        title="Access restricted"
        description="Your role on this project does not include this area."
      />
    </div>
  )
}

export function RouteAccessGuard({ routeId, children }: { routeId: AppRouteId; children: ReactNode }) {
  const isSignedIn = useAuthStore(state => Boolean(state.user))
  const projectUser = useProjectUser()
  const { isLoadingProjectContext } = useResolvedProjectContext()

  if (!isSignedIn) {
    return <Navigate to="/auth" replace />
  }

  if (routeId === 'projects') {
    return <>{children}</>
  }

  if (isLoadingProjectContext) {
    return <PageLoader open message="Loading your project access..." />
  }

  if (!projectUser) {
    return <Navigate to="/projects" replace />
  }

  if (!canAccessRoute(projectUser, routeId)) {
    return <AccessRestricted />
  }

  return <>{children}</>
}
