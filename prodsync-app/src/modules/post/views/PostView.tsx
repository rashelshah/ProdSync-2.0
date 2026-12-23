import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Film, Flag, Gauge, HardDrive, ListChecks, PackageCheck, ReceiptIndianRupee, ReceiptText, Scale, ScrollText, UsersRound } from 'lucide-react'
import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { resolveErrorMessage } from '@/lib/toast'
import { AuditTab, FlagsTab } from '@/modules/post/components/AuditTabs'
import { ClaimsTab } from '@/modules/post/components/ClaimsTab'
import { DeliveryTab } from '@/modules/post/components/DeliveryTab'
import { FinanceTab } from '@/modules/post/components/FinanceTab'
import { LegalTab } from '@/modules/post/components/LegalTab'
import { MediaTab } from '@/modules/post/components/MediaTab'
import { OverviewTab } from '@/modules/post/components/OverviewTab'
import { TeamTab, VendorsTab } from '@/modules/post/components/PeopleTabs'
import { PipelineTab } from '@/modules/post/components/PipelineTab'
import { UnitsTab } from '@/modules/post/components/UnitsTab'
import { loadTabsAhead, postQueries } from '@/modules/post/queries'
import { postTabsFor, type PostTabId } from '@/modules/post/tabs'

const TABS: ModuleTabItem<PostTabId>[] = [
  { id: 'overview', label: 'Overview', icon: Gauge },
  { id: 'units', label: 'Episodes & Reels', icon: Film },
  { id: 'pipeline', label: 'Pipeline', icon: ListChecks },
  { id: 'media', label: 'Media & Drives', icon: HardDrive },
  { id: 'delivery', label: 'Delivery & QC', icon: PackageCheck },
  { id: 'legal', label: 'Legal & Music', icon: Scale },
  { id: 'finance', label: 'POs & Invoices', icon: ReceiptText },
  { id: 'claims', label: 'Claims & Shifts', icon: ReceiptIndianRupee },
  { id: 'team', label: 'Team', icon: UsersRound },
  { id: 'vendors', label: 'Vendors', icon: Building2 },
  { id: 'audit', label: 'Audit Trail', icon: ScrollText },
  { id: 'flags', label: 'Flags', icon: Flag },
]

export function PostView() {
  const { activeProject } = useResolvedProjectContext()
  const projectId = activeProject?.id ?? ''
  const [searchParams, setSearchParams] = useSearchParams()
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

  const { me } = overview
  const visible = postTabsFor(me)
  const tabs = TABS.filter(tab => visible.includes(tab.id)).map(tab => (tab.id === 'flags' ? { ...tab, badge: overview.openFlags || undefined } : tab))
  const active = tabs.find(tab => tab.id === searchParams.get('tab'))?.id ?? tabs[0]?.id

  return (
    <div className="page-shell space-y-7">
      <PageHeader
        eyebrow={activeProject?.name}
        title="Post Production"
        subtitle={`You are ${me.title}${me.vendorName ? ` for ${me.vendorName}` : ''} on this project.`}
      />

      {active ? (
        <>
          <ModuleTabs tabs={tabs} activeTab={active} onChange={tab => setSearchParams({ tab })} idPrefix="post-tabs" ariaLabel="Post Production sections" />
          <div role="tabpanel" id={`post-tabs-panel-${active}`} aria-labelledby={`post-tabs-${active}`}>
            {active === 'overview' ? <OverviewTab projectId={projectId} />
              : active === 'delivery' ? <DeliveryTab projectId={projectId} me={me} />
              : active === 'legal' ? <LegalTab projectId={projectId} me={me} />
              : active === 'finance' ? <FinanceTab projectId={projectId} me={me} />
              : active === 'claims' ? <ClaimsTab projectId={projectId} me={me} />
              : active === 'units' ? <UnitsTab projectId={projectId} canManage={Boolean(me.areas.setup?.includes('manage'))} />
              : active === 'pipeline' ? <PipelineTab projectId={projectId} me={me} />
              : active === 'media' ? <MediaTab projectId={projectId} me={me} />
              : active === 'team' ? <TeamTab projectId={projectId} overview={overview} />
                : active === 'vendors' ? <VendorsTab projectId={projectId} overview={overview} />
                  : active === 'audit' ? <AuditTab projectId={projectId} overview={overview} />
                    : <FlagsTab projectId={projectId} overview={overview} />}
          </div>
        </>
      ) : (
        <EmptyState icon="movie" title="Nothing assigned yet" description={`Work given to ${me.vendorName ?? 'you'} will appear here.`} />
      )}
    </div>
  )
}
