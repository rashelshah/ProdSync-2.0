import { lazy, Suspense } from 'react'
import { Routes, Route } from 'react-router-dom'
import { AppLayout } from '@/components/layout/AppLayout'
import { RouteAccessGuard } from '@/features/auth/access-control'
import { ProtectedRoute, PublicOnlyRoute } from '@/features/auth/AuthRouteGate'
import { LandingPage } from '@/modules/landing/views/LandingPage'
import { PricingPage } from '@/modules/landing/views/PricingPage'
import { AboutPage } from '@/modules/landing/views/AboutPage'
import { ContactPage } from '@/modules/landing/views/ContactPage'
import { PrivacyPage } from '@/modules/landing/views/PrivacyPage'
import { NotFoundPage } from '@/modules/landing/views/NotFoundPage'
import { AuthPage } from '@/modules/auth/views/AuthPage'
import { GoogleAuthCallback } from '@/modules/auth/views/GoogleAuthCallback'
import { DashboardView } from '@/modules/dashboard/views/DashboardView'
import { ProjectsView } from '@/modules/projects/views/ProjectsView'
import { TransportView } from '@/modules/transport/views/TransportView'
import { CameraView } from '@/modules/camera/views/CameraView'
import { CrewView } from '@/modules/crew/views/CrewView'
import { ExpensesView } from '@/modules/expenses/views/ExpensesView'
import { ActorsView } from '@/modules/actors/views/ActorsView'
import { WardrobeView } from '@/modules/wardrobe/views/WardrobeView'
import { AccommodationView } from '@/modules/accommodation/views/AccommodationView'
import { FoodBeveragesView } from '@/modules/food-beverages/views/FoodBeveragesView'
import { LocationsView } from '@/modules/locations/views/LocationsView'
import { ApprovalsView } from '@/modules/approvals/views/ApprovalsView'
import { ReportsView } from '@/modules/reports/views/ReportsView'
import { SettingsView } from '@/modules/settings/views/SettingsView'
import { JoinRedirect } from '@/modules/projects/views/JoinRedirect'
import { PageLoader } from '@/components/system/SystemStates'

const ProjectPlanningWizard = lazy(() => import('@/modules/projects/components/ProjectPlanningWizard').then(module => ({ default: module.ProjectPlanningWizard })))
const ProjectBudget = lazy(() => import('@/modules/projects/components/ProjectPlanningWizard').then(module => ({ default: module.ProjectBudget })))
const ProfileView = lazy(() => import('@/modules/profile/views/ProfileView').then(module => ({ default: module.ProfileView })))
const ScreenplayView = lazy(() => import('@/modules/screenplay/views/ScreenplayView').then(module => ({ default: module.ScreenplayView })))
const PostView = lazy(() => import('@/modules/post/views/PostView').then(module => ({ default: module.PostView })))
const PostInviteView = lazy(() => import('@/modules/post/views/PostInviteView').then(module => ({ default: module.PostInviteView })))

export function AppRouter() {
  return (
    <Routes>
      <Route path="/auth/callback" element={<GoogleAuthCallback />} />

      {/* Public pages — accessible without authentication */}
      <Route element={<PublicOnlyRoute />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/landing" element={<LandingPage />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/auth" element={<AuthPage />} />
      </Route>

      {/* Public informational pages — always accessible regardless of auth state.
          These are NOT wrapped in PublicOnlyRoute so logged-in users can also visit them. */}
      <Route path="/about" element={<AboutPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />

      {/* Authenticated application routes */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/dashboard" element={<RouteAccessGuard routeId="dashboard"><DashboardView /></RouteAccessGuard>} />
          <Route path="/projects" element={<RouteAccessGuard routeId="projects"><ProjectsView /></RouteAccessGuard>} />
          <Route path="/projects/:projectId/planning" element={<RouteAccessGuard routeId="projects"><Suspense fallback={<PageLoader open message="Loading project planning..." />}><ProjectPlanningWizard /></Suspense></RouteAccessGuard>} />
          <Route path="/projects/:projectId/screenplay" element={<RouteAccessGuard routeId="screenplay"><Suspense fallback={<PageLoader open message="Loading Direction & Screenplay..." />}><ScreenplayView /></Suspense></RouteAccessGuard>} />
          <Route path="/screenplay" element={<RouteAccessGuard routeId="screenplay"><Suspense fallback={<PageLoader open message="Loading Direction & Screenplay..." />}><ScreenplayView /></Suspense></RouteAccessGuard>} />
          <Route path="/budget" element={<RouteAccessGuard routeId="budget"><Suspense fallback={<PageLoader open message="Loading the budget..." />}><ProjectBudget /></Suspense></RouteAccessGuard>} />
          <Route path="/transport" element={<RouteAccessGuard routeId="transport"><TransportView /></RouteAccessGuard>} />
          <Route path="/camera" element={<RouteAccessGuard routeId="camera"><CameraView /></RouteAccessGuard>} />
          <Route path="/crew" element={<RouteAccessGuard routeId="crew"><CrewView /></RouteAccessGuard>} />
          <Route path="/expenses" element={<RouteAccessGuard routeId="expenses"><ExpensesView /></RouteAccessGuard>} />
          <Route path="/actors" element={<RouteAccessGuard routeId="actors"><ActorsView /></RouteAccessGuard>} />
          <Route path="/wardrobe" element={<RouteAccessGuard routeId="wardrobe"><WardrobeView /></RouteAccessGuard>} />
          <Route path="/accommodation" element={<RouteAccessGuard routeId="accommodation"><AccommodationView /></RouteAccessGuard>} />
          <Route path="/food-beverages" element={<RouteAccessGuard routeId="food-beverages"><FoodBeveragesView /></RouteAccessGuard>} />
          <Route path="/locations/*" element={<RouteAccessGuard routeId="locations"><LocationsView /></RouteAccessGuard>} />
          <Route path="/post/:module?" element={<RouteAccessGuard routeId="post"><Suspense fallback={<PageLoader open message="Loading Post Production..." />}><PostView /></Suspense></RouteAccessGuard>} />
          <Route path="/approvals" element={<RouteAccessGuard routeId="approvals"><ApprovalsView /></RouteAccessGuard>} />
          <Route path="/reports" element={<RouteAccessGuard routeId="reports"><ReportsView /></RouteAccessGuard>} />
          <Route path="/settings" element={<RouteAccessGuard routeId="settings"><SettingsView /></RouteAccessGuard>} />
          <Route path="/profile" element={<Suspense fallback={<PageLoader open message="Loading your profile..." />}><ProfileView /></Suspense>} />
          <Route path="/post/join/:token" element={<Suspense fallback={<PageLoader open message="Checking your invite..." />}><PostInviteView /></Suspense>} />
          <Route path="/join/:token" element={<JoinRedirect />} />
        </Route>
      </Route>

      {/* Catch-all: renders 404 page for any unknown route within the SPA.
          Real HTTP 404 for crawlers is enforced by Vercel config (vercel.json)
          and the static public/404.html file. */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
