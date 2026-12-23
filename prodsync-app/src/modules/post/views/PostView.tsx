import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Film, Flag, Gauge, HardDrive, ListChecks, PackageCheck, ReceiptIndianRupee, ReceiptText, Scale, ScrollText, UsersRound, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { ModuleTabs } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { AccessRestricted } from '@/features/auth/access-control'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { useProjectWorkflow } from '@/features/workflow/projectWorkflow'
import { resolveErrorMessage } from '@/lib/toast'
import { AuditTab, FlagsTab } from '@/modules/post/components/AuditTabs'
import { ClaimsTab } from '@/modules/post/components/ClaimsTab'
import { DeliveryTab } from '@/modules/post/components/DeliveryTab'
import { FinanceTab } from '@/modules/post/components/FinanceTab'
import { LegalTab } from '@/modules/post/components/LegalTab'
import { MediaTab } from '@/modules/post/components/MediaTab'
import { OverviewTab } from '@/modules/post/components/OverviewTab'
import { TeamTab, VendorsTab } from '@/modules/post/components/PeopleTabs'
import { SMALL_BUTTON } from '@/modules/post/components/parts'
import { PipelineTab } from '@/modules/post/components/PipelineTab'
import { UnitsTab } from '@/modules/post/components/UnitsTab'
import { loadTabsAhead, postQueries } from '@/modules/post/queries'
import { postModuleFor, resolvePostPage, TAB_LABELS, type PostTabId } from '@/modules/post/tabs'
import { getPostFormatMeta } from '@/utils/postFormats'

const ICONS: Record<PostTabId, LucideIcon> = {
  overview: Gauge, units: Film, pipeline: ListChecks, media: HardDrive, delivery: PackageCheck, legal: Scale,
  finance: ReceiptText, claims: ReceiptIndianRupee, team: UsersRound, vendors: Building2, audit: ScrollText, flags: Flag,
}

/** Every Post Production page. The address says which one. */
export function PostView() {
  const { activeProject } = useResolvedProjectContext()
  const projectId = activeProject?.id ?? ''
  const { pathname } = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { visibleNavItems } = useProjectWorkflow()
  const overviewQ = useQuery({ ...postQueries.overview(projectId), enabled: Boolean(projectId) })
  const client = useQueryClient()
  const loadedAt = overviewQ.dataUpdatedAt
  // Again after every change: that reloads the overview, and marks what the other tabs hold as out of date.
  useEffect(() => (loadedAt ? loadTabsAhead(client, projectId) : undefined), [client, projectId, loadedAt])

  if (overviewQ.isLoading) return <LoadingState message="Loading Post Production..." />
  const overview = overviewQ.data
  if (!overview) {
    return <div className="page-shell"><ErrorState message={resolveErrorMessage(overviewQ.error, 'Could not load Post Production.')} retry={() => void overviewQ.refetch()} /></div>
  }

  const { me, productionFormat } = overview
  const formatMeta = getPostFormatMeta(productionFormat ?? activeProject?.productionFormat)
  const page = resolvePostPage(me, pathname, searchParams.get('tab'))
  if ('closed' in page) return <AccessRestricted />
  if ('goTo' in page) {
    return page.goTo
      ? <Navigate to={page.goTo} replace />
      : <div className="page-shell"><EmptyState icon="movie" title="Nothing assigned yet" description={`Work given to ${me.vendorName ?? 'you'} will appear here.`} /></div>
  }

  const { module, tab } = page
  // While the shoot is on the sidebar leaves these two out, but someone has to add the first unit and the people who log the drives.
  const setup = me.areas.setup?.some(action => action === 'manage' || action === 'team')
    ? (['units', 'team'] as const).flatMap(target => {
        const item = postModuleFor(me, target === 'units' ? 'post-overview' : 'post-team')
        return item && item.path !== module.path && !visibleNavItems.some(nav => nav.routeId === item.routeId) ? [{ ...item, target }] : []
      })
    : []

  const tabLabel = (id: PostTabId) => (id === 'units' ? formatMeta.unitPlural : TAB_LABELS[id])

  return (
    <div className="page-shell space-y-7">
      <PageHeader
        eyebrow={activeProject?.name ? `${activeProject.name} · ${formatMeta.label}` : formatMeta.label}
        title={module.label}
        subtitle={`You are ${me.title}${me.vendorName ? ` for ${me.vendorName}` : ''} on this project.`}
        actions={setup.length > 0 ? setup.map(item => <Link key={item.target} to={`${item.path}?tab=${item.target}`} className={SMALL_BUTTON}>{item.target === 'units' ? formatMeta.unitPlural : item.label}</Link>) : undefined}
      />

      {module.tabs.length > 1 ? (
        <ModuleTabs
          tabs={module.tabs.map(id => ({ id, label: tabLabel(id), icon: ICONS[id], badge: id === 'flags' ? overview.openFlags || undefined : undefined }))}
          activeTab={tab}
          onChange={next => setSearchParams({ tab: next })}
          idPrefix="post-tabs"
          ariaLabel={`${module.label} sections`}
        />
      ) : null}
      <div {...(module.tabs.length > 1 && { role: 'tabpanel', id: `post-tabs-panel-${tab}`, 'aria-labelledby': `post-tabs-${tab}` })}>
        {tab === 'overview' ? <OverviewTab projectId={projectId} me={me} productionFormat={formatMeta.key} />
          : tab === 'delivery' ? <DeliveryTab projectId={projectId} me={me} productionFormat={formatMeta.key} />
          : tab === 'legal' ? <LegalTab projectId={projectId} me={me} />
          : tab === 'finance' ? <FinanceTab projectId={projectId} me={me} />
          : tab === 'claims' ? <ClaimsTab projectId={projectId} me={me} />
          : tab === 'units' ? <UnitsTab projectId={projectId} canManage={Boolean(me.areas.setup?.includes('manage'))} productionFormat={formatMeta.key} />
          : tab === 'pipeline' ? <PipelineTab projectId={projectId} me={me} />
          : tab === 'media' ? <MediaTab projectId={projectId} me={me} />
          : tab === 'team' ? <TeamTab projectId={projectId} overview={overview} />
          : tab === 'vendors' ? <VendorsTab projectId={projectId} overview={overview} />
          : tab === 'audit' ? <AuditTab projectId={projectId} overview={overview} />
          : <FlagsTab projectId={projectId} overview={overview} />}
      </div>
    </div>
  )
}
